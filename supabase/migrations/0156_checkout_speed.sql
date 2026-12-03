-- 0156: the rider is picked just after the order, with a retry every minute and an alert after 5
-- minutes without one (build "checkout", 3 Dec 2026; next-level review point 26 A). A fixed rule the
-- team sets in Console > Riders > Delivery rules > Riders; nothing here is AI.
--
-- How it worked before: place_order never picked a rider (the busy rule's check, 0081, only counts
-- the store's riders, as the final gate before the order is saved). The specific rider was picked by
-- the trigger orders_auto_assign (0007, latest 0144) inside whatever moved the order to packing or
-- ready (the store's "Start packing", a rider claim, a simulation), so that press waited for the
-- whole search (the heavy rule's auto-or-van search, trips, the nearest rider; 0150), and a finished
-- delivery waited for every waiting order to be offered again. Nothing retried on a clock, and nobody
-- was told when an order sat without a rider.
--
-- Now:
-- 1. The order (or the status change) is saved and answered first. An order that needs a rider
--    (packing or ready, no rider, not a morning round, at a store whose riders are given automatically)
--    goes into public.rider_waits, and the database starts the assign-riders function right after the
--    commit (pg_net sends only after commit), which picks the rider with auto_assign_rider exactly as
--    before (the heavy build's auto-or-van rule, trips, the nearest free rider, the accept timer).
--    Where the database cannot start that function (no pg_net, or the functions' address and key are
--    not in the vault: CI, a test database, a stack still being set up) it picks the rider inline as
--    before, so an order never waits on a missing piece. A finished delivery starts the function too,
--    instead of offering every waiting order inside the rider's "Delivered" press.
-- 2. Retry: a job every minute (ration-rider-assign, run_rider_assign) tries every waiting order again,
--    and also takes in orders that lost their rider some other way (a decline, an offer not accepted, a
--    rider removed by staff, orders from before this migration).
-- 3. Alert: an order waiting longer than rider_rules.no_rider_alert_min (5 to start; Console > Riders >
--    Delivery rules > Riders) opens a Console alert (console_alerts 'no_rider': Dashboard > Alerts, and
--    it rings in the Console for admins and the store's staff) and shows in the control room's red card
--    "Orders without a rider" (admin_riderless_orders). The alert closes by itself once a rider has it
--    or the order moves on.
-- The busy rule's check stays inside place_order as the final gate (orders_store_riders, 0081):
-- unchanged.
--
-- New: table rider_waits; column rider_rules.no_rider_alert_min; functions core.rider_wanted,
-- core.rider_assign_kickable, core.kick_rider_assign, core.rider_wait_queue, core.rider_wait_done,
-- run_rider_assign, schedule_rider_assign_job, admin_riderless_orders; scheduled job
-- ration-rider-assign (every minute).
-- Replaced (latest definitions in brackets): orders_auto_assign_trigger (0144), admin_set_rider_rules
-- (0085), console_alerts_open (0088), console_alert_seen (0088), console_alerts_to_ring (0095).
-- Trigger orders_auto_assign (0007) dropped and made again on status and rider_id (was status only).
-- Tables altered: rider_rules (no_rider_alert_min), console_alerts (kind and close_reason checks, one
-- index, the read policy "console_alerts read" (0088) made again with 'no_rider').
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. The setting and the waiting list
-- ---------------------------------------------------------------------------------------------
alter table public.rider_rules
  add column no_rider_alert_min integer not null default 5 check (no_rider_alert_min between 1 and 120);

-- Orders waiting for the rule to find them a rider (one row per order, gone once a rider has it).
create table public.rider_waits (
  order_id uuid primary key references public.orders (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  waiting_since timestamptz not null default now(),
  tries integer not null default 0,
  last_try_at timestamptz,
  alerted_at timestamptz
);
create index rider_waits_since on public.rider_waits (waiting_since);
alter table public.rider_waits enable row level security;  -- read through the functions below
revoke all on table public.rider_waits from public, anon, authenticated, service_role;

alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned'));
-- One open no-rider alert per order.
create unique index console_alerts_open_no_rider on public.console_alerts ((details->>'order_id')) where kind = 'no_rider' and closed_at is null;
drop policy "console_alerts read" on public.console_alerts;
create policy "console_alerts read" on public.console_alerts for select
  using (public.is_admin() or (kind in ('low_stock', 'cold_wait', 'no_rider') and public.is_location_staff(store_id)));

-- As 0085, with the minutes an order may wait without a rider before the Console is alerted.
create or replace function public.admin_set_rider_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.rider_rules%rowtype := core.rider_rules();
begin
  perform core.require_admin();
  begin
    v.pool_radius_m := coalesce((p_rules->>'pool_radius_m')::integer, v.pool_radius_m);
    v.offer_accept_s := coalesce((p_rules->>'offer_accept_s')::integer, v.offer_accept_s);
    v.retrip_margin_pct := coalesce((p_rules->>'retrip_margin_pct')::integer, v.retrip_margin_pct);
    v.rating_days := coalesce((p_rules->>'rating_days')::integer, v.rating_days);
    v.no_rider_alert_min := coalesce((p_rules->>'no_rider_alert_min')::integer, v.no_rider_alert_min);
    update public.rider_rules set pool_radius_m = v.pool_radius_m, offer_accept_s = v.offer_accept_s, retrip_margin_pct = v.retrip_margin_pct,
                                  rating_days = v.rating_days, no_rider_alert_min = v.no_rider_alert_min,
                                  updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_rider_rules();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Which orders wait, and starting the assignment just after the commit
-- ---------------------------------------------------------------------------------------------
-- An order the rule gives a rider: packing or ready with nobody, not a morning round (its round's
-- rider takes it, 0144), at a store whose riders are given automatically (auto_assign_rider's own
-- conditions, 0007).
create or replace function core.rider_wanted(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select o.rider_id is null and o.status in ('packing', 'ready') and o.channel is distinct from 'morning'
     and coalesce((select s.auto_assign_riders from public.stores s where s.id = o.store_id), false);
$$;

-- Whether the database can start the assign-riders function after the commit (as core.notify_post
-- and core.kick_catalog_purge): pg_net, and the functions' address and key in the vault.
create or replace function core.rider_assign_kickable()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return false;
  end if;
  return exists (select 1 from vault.decrypted_secrets where name = 'ration_functions_url' and decrypted_secret is not null)
     and exists (select 1 from vault.decrypted_secrets where name = 'ration_service_role_key' and decrypted_secret is not null);
end;
$$;

-- Starts assign-riders (once per transaction: one call takes every waiting order). pg_net sends it
-- after the commit, so the caller's answer never waits for it; a rolled-back transaction sends nothing.
create or replace function core.kick_rider_assign()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if not core.rider_assign_kickable() then
    return false;
  end if;
  if current_setting('ration.rider_kicked', true) = txid_current()::text then
    return true;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_url using 'ration_functions_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_key using 'ration_service_role_key';
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 30000)'
    using v_url || '/assign-riders', '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key);
  perform set_config('ration.rider_kicked', txid_current()::text, true);
  return true;
end;
$$;

-- Puts an order on the waiting list (keeping the time it started waiting).
create or replace function core.rider_wait_queue(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.rider_waits (order_id, store_id)
  select o.id, o.store_id from public.orders o where o.id = p_order_id
  on conflict (order_id) do nothing;
end;
$$;

-- An order that no longer waits (a rider has it, or it moved on): off the list, its alert closed.
create or replace function core.rider_wait_done(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.rider_waits where order_id = p_order_id;
  update public.console_alerts set closed_at = now(), close_reason = p_reason, updated_at = now()
   where kind = 'no_rider' and closed_at is null and details->>'order_id' = p_order_id::text;
end;
$$;

-- orders_auto_assign_trigger (latest 0144), with the rider picked just after the commit:
--   packing or ready with nobody: on the waiting list and assign-riders started (inline as before
--     where it cannot be started; still nobody: on the list, for the retry and the alert);
--   the rider taken away while packing or ready (a decline, an offer not accepted in time, staff):
--     on the list (whoever took the rider away still offers it again at once, as before);
--   a rider set, or the order moved on: off the list, its alert closed;
--   a finished delivery: assign-riders started for the waiting orders (inline as before where it
--     cannot be started).
create or replace function public.orders_auto_assign_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if core.rider_wanted(new) then
    if new.status is distinct from old.status then
      perform core.rider_wait_queue(new.id);
      if not core.kick_rider_assign() then
        perform public.auto_assign_rider(new.id);
      end if;
    elsif old.rider_id is not null then
      perform core.rider_wait_queue(new.id);
      perform core.kick_rider_assign();
    end if;
  elsif exists (select 1 from public.rider_waits w where w.order_id = new.id) then
    perform core.rider_wait_done(new.id, case when new.rider_id is not null then 'rider_assigned' else 'order_moved' end);
  end if;
  -- A finished delivery frees its rider for the next waiting order.
  if old.rider_id is not null and new.status in ('delivered', 'cancelled') and new.status is distinct from old.status then
    if not core.rider_assign_kickable() then
      perform public.assign_waiting_orders();
    elsif exists (select 1 from public.rider_waits) then
      perform core.kick_rider_assign();
    end if;
  end if;
  return null;
end;
$$;
drop trigger orders_auto_assign on public.orders;
create trigger orders_auto_assign after update of status, rider_id on public.orders
  for each row execute function public.orders_auto_assign_trigger();

-- ---------------------------------------------------------------------------------------------
-- 3. The run: just after an order (assign-riders) and every minute (the retry and the alert)
-- ---------------------------------------------------------------------------------------------
-- Takes in orders that wait without being on the list, tries every waiting order (oldest first),
-- and alerts once for each order waiting longer than the setting. Two runs at the same moment never
-- try the same order (skip locked). Answers what it did.
create or replace function public.run_rider_assign()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.rider_waits%rowtype;
  o public.orders%rowtype;
  v_alert_min integer := (core.rider_rules()).no_rider_alert_min;
  v_assigned integer := 0;
  v_waiting integer := 0;
  v_alerted integer := 0;
begin
  -- Orders that lost their rider some other way, or waited from before the list.
  insert into public.rider_waits (order_id, store_id)
  select x.id, x.store_id from public.orders x
   where x.rider_id is null and x.status in ('packing', 'ready') and core.rider_wanted(x)
  on conflict (order_id) do nothing;
  -- Orders that no longer wait.
  for w in select r.* from public.rider_waits r join public.orders x on x.id = r.order_id where not core.rider_wanted(x) for update of r skip locked loop
    perform core.rider_wait_done(w.order_id, case when (select rider_id from public.orders where id = w.order_id) is not null then 'rider_assigned' else 'order_moved' end);
  end loop;

  for w in select * from public.rider_waits order by waiting_since, order_id limit 100 for update skip locked loop
    update public.rider_waits set tries = tries + 1, last_try_at = now() where order_id = w.order_id;
    if public.auto_assign_rider(w.order_id) is not null then
      perform core.rider_wait_done(w.order_id, 'rider_assigned');
      v_assigned := v_assigned + 1;
      continue;
    end if;
    v_waiting := v_waiting + 1;
    if w.alerted_at is null and w.waiting_since <= now() - make_interval(mins => v_alert_min) then
      select * into o from public.orders where id = w.order_id;
      insert into public.console_alerts (kind, store_id, details)
      values ('no_rider', o.store_id, jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'channel', o.channel,
                                                        'since', w.waiting_since, 'minutes', v_alert_min))
      on conflict do nothing;
      update public.rider_waits set alerted_at = now() where order_id = w.order_id;
      v_alerted := v_alerted + 1;
    end if;
  end loop;
  return jsonb_build_object('assigned', v_assigned, 'waiting', v_waiting, 'alerted', v_alerted);
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_rider_assign_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-rider-assign', '* * * * *', 'select public.run_rider_assign()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-rider-assign', '* * * * *', 'select public.run_rider_assign()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. The Console: the control room's red card, and the alerts
-- ---------------------------------------------------------------------------------------------
-- Orders without a rider past the setting, longest first (worked out from the times, so the card never
-- waits for the job). Admins (the control room is theirs).
create or replace function public.admin_riderless_orders()
returns table (id uuid, order_number text, channel text, status text, store_name text, store_code text, waiting_since timestamptz,
               minutes integer, tries integer, last_try_at timestamptz, alert_after integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_alert_min integer := (core.rider_rules()).no_rider_alert_min;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select o.id, o.order_number, o.channel, o.status::text, s.name, s.code, w.waiting_since,
           floor(extract(epoch from now() - w.waiting_since) / 60)::integer, w.tries, w.last_try_at, v_alert_min
      from public.rider_waits w
      join public.orders o on o.id = w.order_id
      join public.stores s on s.id = o.store_id
     where core.rider_wanted(o) and w.waiting_since <= now() - make_interval(mins => v_alert_min)
     order by w.waiting_since, o.id;
end;
$$;

-- As 0088, with the orders without a rider (the store's staff and admins).
create or replace function public.console_alerts_open(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id, 'kind', a.kind, 'store_id', a.store_id, 'store_code', s.code, 'store_name', s.name,
             'product_id', a.product_id, 'item_code', p.item_code,
             'name', case when p.is_basin then coalesce(g.name, p.name) else p.name end,
             'unit_label', case when p.is_basin then g.base_unit else p.unit_label end,
             'free', case when a.kind = 'low_stock' then (select i.quantity - i.reserved from public.inventory i where i.store_id = a.store_id and i.product_id = a.product_id) end,
             'level', case when a.kind = 'low_stock' then (select coalesce(l.override, l.level) from public.stock_levels l where l.store_id = a.store_id and l.product_id = a.product_id) end,
             'details', a.details, 'opened_at', a.opened_at, 'updated_at', a.updated_at, 'seen_at', a.seen_at)
           order by a.kind, a.seen_at nulls first, a.opened_at desc)
      from public.console_alerts a
      left join public.stores s on s.id = a.store_id
      left join public.products p on p.id = a.product_id
      left join public.product_groups g on g.id = p.group_id
     where a.closed_at is null
       and (p_store_id is null or a.store_id = p_store_id or a.kind = 'login_codes')
       and (v_admin or (a.kind in ('low_stock', 'cold_wait', 'no_rider') and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;

-- As 0088: seen closes a login-code or road-map alert; low stock, cold waits and orders without a
-- rider stay until the stock is back or the order has a rider or moves on (marked seen).
create or replace function public.console_alert_seen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.console_alerts%rowtype;
begin
  select * into v from public.console_alerts where id = p_id and closed_at is null for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or (v.kind in ('low_stock', 'cold_wait', 'no_rider') and public.current_role() = 'store_staff' and public.is_location_staff(v.store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.console_alerts
     set seen_by = auth.uid(), seen_at = now(),
         closed_at = case when kind in ('login_codes', 'road_map') then now() end,
         close_reason = case when kind in ('login_codes', 'road_map') then 'seen' end
   where id = p_id;
end;
$$;

-- As 0095, with the orders without a rider (admins, and the store's staff for their locations).
create or replace function public.console_alerts_to_ring()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'store_id', a.store_id, 'store_code', s.code, 'store_name', s.name,
                                        'details', a.details, 'opened_at', a.opened_at) order by a.opened_at)
      from public.console_alerts a
      left join public.stores s on s.id = a.store_id
     where a.closed_at is null and a.seen_at is null and a.kind in ('cold_wait', 'road_map', 'no_rider')
       and (v_admin or (a.kind in ('cold_wait', 'no_rider') and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.rider_wanted(public.orders), core.rider_assign_kickable(), core.kick_rider_assign(),
  core.rider_wait_queue(uuid), core.rider_wait_done(uuid, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.orders_auto_assign_trigger() from public, anon, authenticated;
-- The database's own job, and the assign-riders function (service key).
revoke execute on function public.run_rider_assign(), public.schedule_rider_assign_job() from public, anon, authenticated;
grant execute on function public.run_rider_assign() to service_role;
revoke execute on function public.schedule_rider_assign_job() from service_role;
revoke execute on function public.admin_riderless_orders(), public.admin_set_rider_rules(jsonb),
  public.console_alerts_open(uuid), public.console_alert_seen(uuid), public.console_alerts_to_ring()
  from public, anon, service_role;
grant execute on function public.admin_riderless_orders(), public.admin_set_rider_rules(jsonb),
  public.console_alerts_open(uuid), public.console_alert_seen(uuid), public.console_alerts_to_ring()
  to authenticated;

comment on table public.rider_waits is 'Orders waiting for a rider from the fixed rule (0156): picked just after the order, tried again every minute, the Console alerted after rider_rules.no_rider_alert_min.';
