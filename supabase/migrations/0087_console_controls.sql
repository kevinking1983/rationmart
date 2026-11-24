-- 0087: Console controls (owner's items of 23 Nov 2026). Fixed rules the team sets in Console 1 >
-- Settings, plus one AI card (login-code advice) that only recommends. Nothing here decides on its own
-- except the fixed rules below, which the team configures (allowed automation, CLAUDE.md).
--
-- 1. Low-stock levels (future item 14). Each item's level per RATION location (dark stores and
--    godowns) is worked out from the demand forecast (0059, when it is not off): units forecast over
--    N days plus the preferred supplier's lead time (2 days without one), N a setting (cover_days, 3).
--    Without a forecast the last 28 days' sales on days in stock (as the reorder suggestions); with
--    no sales at all the old fixed number (default_level, 5). Loose sizes (0072) work from their
--    basin, in base units: the sizes' forecasts times their amount, plus the basin's leeway. An
--    admin may set an item's own level (override). Stored in stock_levels; worked out nightly by the
--    database's timetable (ration-stock-levels, 02:07 India time) and by an admin (Work out now).
--    When an item's free stock falls to its level an alert opens for the store's staff and the
--    admins (console_alerts, Dashboard > Alerts); it closes by itself when stock is back above.
--    The forecast serves (information); nothing is ordered or changed by it.
-- 2. Coupons and banners: start and end dates in the forms (they already switch on and off by
--    their dates), delete (a used coupon is archived: its redemptions stay), and targeting: stores,
--    PIN codes, sections (ten_min, two_day, b2b), new customers (first order) and customers with no
--    order for N days. A coupon can be private (not listed): customers use the code they know
--    (coupon_by_code) but cannot list it. place_order is not replaced: the targeting is checked when
--    the redemption is written (trigger coupon_redemptions_targeting), in the same transaction.
-- 3. Payment options from Console settings (payment_settings: online payment on or off, UPI, cards,
--    netbanking, cash on delivery) instead of a build flag; the edge functions read them. Payment
--    figures for HQ (Reports > Payments): success rate, method mix, failures and their reasons
--    (report_payment_figures_core with the order lists of 0049; admin_payment_figures).
-- 4. Cost prices for admins only (point 82): unit costs are no longer readable from the stock lines
--    or batches by anyone but admins (column rights; admin_stock_line_costs for admins and a shop's
--    own people), the registers leave the cost out for non-admins, and goods received from a support
--    ticket take no unit cost from an agent (the purchase order and bill set it, admin).
-- 5. Database tightening (future item 24): reviews (read your own; the public reads ratings without
--    who wrote them; a review cannot be moved to another product), rider locations (written only
--    through the rider's functions), inventory (exact stock and shelf only to that store's people,
--    support and admins; customers read store_stock: price, listed and stock up to 50), coupons
--    (private ones are not listed), admin wallet credit (admin_credit_wallet: a reason, a sanity
--    limit and a confirmation above an amount, both in Settings, logged under the admin; the direct
--    insert policy is gone), and indexes for lakhs of orders.
-- 6. Login codes (security S-M2): the overall ceiling (300 an hour) moves from SMS_PER_HOUR in the
--    settings file to Console settings (login_code_settings); codes per hour are kept
--    (login_code_hours) with how many numbers asked and how many logins were verified; admins are
--    alerted at about half the ceiling or 3 times the usual rate for that hour. The AI card
--    login_code_advice (Off) suggests raising the ceiling on real growth or warns of an attack-like
--    pattern, stored as a recommendation; accepting changes the setting through the admin's own path.
-- 7. Missing-item refunds by agents (decided 23 Nov 2026): an agent settles them alone within the
--    ticket limit (approval_above, ₹200) when the ticket has a photo; a customer with frequent
--    missing-item claims (missing_claims in missing_claims_days, 3 in 30) goes to an admin.
--
-- Replaced here (latest definitions in brackets): sms_send_check (0063), support_request_missing_items
-- (0070), support_stock_change (0052), stock_inward_register and stock_outward_register (0052),
-- search_products (0041), schedule_analytics_jobs (0059). Policies replaced: coupons public read
-- (0070), banners public read (0001), inventory public read (0001), reviews public read and reviews
-- owner write (0001), rider_locations self write (0001); wallet staff insert (0005) dropped.
-- Tables altered: coupons, banners, support_settings, wallet_transactions; column rights on
-- stock_movements, stock_batches, inventory.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 0. Alerts in the Console (Dashboard > Alerts)
-- ---------------------------------------------------------------------------------------------
create table public.console_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('low_stock', 'login_codes')),
  store_id uuid references public.stores (id) on delete cascade,
  product_id uuid references public.products (id) on delete cascade,
  details jsonb not null default '{}',
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seen_by uuid references public.profiles (id) on delete set null,
  seen_at timestamptz,
  closed_at timestamptz,
  close_reason text check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed'))
);
-- One open alert per item and store, and one open login-code alert.
create unique index console_alerts_open_stock on public.console_alerts (store_id, product_id) where kind = 'low_stock' and closed_at is null;
create unique index console_alerts_open_codes on public.console_alerts (kind) where kind = 'login_codes' and closed_at is null;
create index console_alerts_recent on public.console_alerts (opened_at desc);
alter table public.console_alerts enable row level security;
create policy "console_alerts read" on public.console_alerts for select
  using (public.is_admin() or (kind = 'low_stock' and public.is_location_staff(store_id)));
revoke all on table public.console_alerts from public, anon, authenticated;
grant select on table public.console_alerts to service_role;

-- ---------------------------------------------------------------------------------------------
-- 1. Low-stock levels
-- ---------------------------------------------------------------------------------------------
create table public.stock_level_settings (
  id boolean primary key default true check (id),
  cover_days integer not null default 3 check (cover_days between 0 and 30),       -- N days of sales, plus the lead time
  default_level integer not null default 5 check (default_level between 0 and 1000), -- items with no sales and no forecast
  alerts_on boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.stock_level_settings (id) values (true) on conflict do nothing;
alter table public.stock_level_settings enable row level security;
create policy "stock_level_settings admin read" on public.stock_level_settings for select using (public.is_admin());
revoke all on table public.stock_level_settings from public, anon, authenticated;
grant select on table public.stock_level_settings to service_role;

create table public.stock_levels (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  level integer not null check (level >= 0),            -- worked out (base units for a basin)
  basis text not null check (basis in ('forecast', 'average', 'default')),
  daily numeric,                                         -- units a day behind it
  lead_days integer not null,
  cover_days integer not null,
  leeway integer not null default 0,                     -- a basin's leeway, included in level
  override integer check (override is null or override >= 0),   -- an admin's own level
  override_by uuid references public.profiles (id) on delete set null,
  override_at timestamptz,
  computed_at timestamptz not null default now(),
  primary key (store_id, product_id)
);
alter table public.stock_levels enable row level security;
create policy "stock_levels read" on public.stock_levels for select using (public.is_location_staff(store_id));
revoke all on table public.stock_levels from public, anon, authenticated;
grant select on table public.stock_levels to service_role;

-- Opens or closes the item's alert from its free stock and level (alerts off: none open).
create or replace function public.stock_level_sync(p_store_id uuid, p_product_id uuid, p_free integer, p_level integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_level is not null and p_free <= p_level and coalesce((select alerts_on from public.stock_level_settings), true) then
    insert into public.console_alerts as a (kind, store_id, product_id, details)
    values ('low_stock', p_store_id, p_product_id, jsonb_build_object('free', p_free, 'level', p_level))
    on conflict (store_id, product_id) where kind = 'low_stock' and closed_at is null
    do update set details = excluded.details, updated_at = now();
  else
    update public.console_alerts
       set closed_at = now(), close_reason = case when p_level is null then 'level_changed' when p_free > p_level then 'back_in_stock' else 'level_changed' end,
           details = details || jsonb_build_object('free', p_free)
     where kind = 'low_stock' and store_id = p_store_id and product_id = p_product_id and closed_at is null;
  end if;
end;
$$;

-- On every change of an item's free stock: one look-up of its level.
create or replace function public.inventory_low_stock_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_level integer;
begin
  if (new.quantity - new.reserved) = (old.quantity - old.reserved) then
    return null;
  end if;
  select coalesce(l.override, l.level) into v_level from public.stock_levels l where l.store_id = new.store_id and l.product_id = new.product_id;
  if not found then
    return null;
  end if;
  perform public.stock_level_sync(new.store_id, new.product_id, new.quantity - new.reserved, v_level);
  return null;
end;
$$;
create trigger inventory_low_stock_alert after update of quantity, reserved on public.inventory
  for each row execute function public.inventory_low_stock_alert();

-- Works out the levels at one RATION location or all of them; returns the items worked out.
create or replace function public.refresh_stock_levels(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public set client_min_messages = warning as $$
declare
  v_set public.stock_level_settings%rowtype;
  v_use boolean := coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'demand_forecast'), false);
  v_from timestamptz := now() - interval '28 days';
  v_n integer;
  r record;
begin
  select * into v_set from public.stock_level_settings where id;
  create temporary table if not exists pg_temp.stock_level_calc (
    store_id uuid, product_id uuid, level integer, basis text, daily numeric, lead_days integer, leeway integer
  ) on commit drop;
  truncate pg_temp.stock_level_calc;

  insert into pg_temp.stock_level_calc
  with loc as (
    select id from public.stores where kind in ('dark_store', 'godown') and (p_store_id is null or id = p_store_id)
  ), sold as (
    -- Sales net of returns (a basin's stock lines are in base units).
    select m.store_id, m.product_id, -sum(m.quantity)::numeric as units
      from public.stock_movements m
     where m.store_id in (select id from loc) and m.kind in ('sale', 'return') and m.created_at >= v_from
     group by m.store_id, m.product_id
  ), outage as (
    select o.store_id, o.product_id,
           sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 86400.0 as days_out
      from public.stock_outages o
     where o.store_id in (select id from loc) and coalesce(o.ended_at, now()) > v_from
     group by o.store_id, o.product_id
  ), lead_time as (
    select sp.product_id, min(s.lead_time_days) as days
      from public.supplier_products sp join public.suppliers s on s.id = sp.supplier_id
     where sp.is_preferred group by sp.product_id
  ), fc as (
    select f.store_id, f.product_id, f.forecast
      from public.demand_forecasts f
     where v_use and f.store_id in (select id from loc) and f.made_at > now() - interval '3 days'
  ), items as (
    -- What is sold at each location: listed items that are not a loose size, and every basin.
    select i.store_id, i.product_id, p.is_basin, p.group_id,
           coalesce(ld.days, 2) as lead_days,
           greatest(1, 28 - least(27, coalesce(ou.days_out, 0)))::numeric as days_in,
           coalesce(sd.units, 0) as units
      from public.inventory i
      join public.products p on p.id = i.product_id
      left join public.product_groups g on g.id = p.group_id
      left join lead_time ld on ld.product_id = i.product_id
      left join sold sd on sd.store_id = i.store_id and sd.product_id = i.product_id
      left join outage ou on ou.store_id = i.store_id and ou.product_id = i.product_id
     where i.store_id in (select id from loc)
       and (p.is_basin or (i.listed and p.is_active and not (g.kind is not distinct from 'loose')))
  ), basin_fc as (
    -- A basin's forecast: each live size's forecast in base units.
    select it.store_id, it.product_id, sum(public.forecast_units(f.forecast, v_set.cover_days + it.lead_days) * coalesce(sz.size_amount, 0)) as units
      from items it
      join public.products sz on sz.group_id = it.group_id and not sz.is_basin
      join fc f on f.store_id = it.store_id and f.product_id = sz.id
     where it.is_basin
     group by it.store_id, it.product_id
  ), calc as (
    select it.*,
           case when it.is_basin then bf.units else public.forecast_units(f.forecast, v_set.cover_days + it.lead_days) end as fc_units,
           (it.is_basin and bf.units is not null) or (not it.is_basin and f.forecast is not null) as has_fc,
           case when it.is_basin then coalesce(bl.leeway, g.leeway, 0) else 0 end as leeway,
           case when it.is_basin then (select min(sz.size_amount) from public.products sz where sz.group_id = it.group_id and not sz.is_basin) end as smallest
      from items it
      left join fc f on f.store_id = it.store_id and f.product_id = it.product_id
      left join basin_fc bf on bf.store_id = it.store_id and bf.product_id = it.product_id
      left join public.product_groups g on g.id = it.group_id
      left join public.basin_store_leeway bl on bl.store_id = it.store_id and bl.group_id = it.group_id
  )
  select c.store_id, c.product_id,
         c.leeway + case when c.has_fc then greatest(1, ceil(c.fc_units))::int
                         when c.units > 0 then greatest(1, ceil(c.units / c.days_in * (v_set.cover_days + c.lead_days)))::int
                         else v_set.default_level * coalesce(c.smallest, 1) end,
         case when c.has_fc then 'forecast' when c.units > 0 then 'average' else 'default' end,
         round(case when c.has_fc then c.fc_units / greatest(v_set.cover_days + c.lead_days, 1) when c.units > 0 then c.units / c.days_in end, 2),
         c.lead_days, c.leeway
    from calc c;

  insert into public.stock_levels (store_id, product_id, level, basis, daily, lead_days, cover_days, leeway, computed_at)
  select c.store_id, c.product_id, c.level, c.basis, c.daily, c.lead_days, v_set.cover_days, c.leeway, now() from pg_temp.stock_level_calc c
  on conflict (store_id, product_id) do update
     set level = excluded.level, basis = excluded.basis, daily = excluded.daily, lead_days = excluded.lead_days,
         cover_days = excluded.cover_days, leeway = excluded.leeway, computed_at = excluded.computed_at;
  get diagnostics v_n = row_count;

  -- Items no longer sold there lose their level (an admin's own level stays) and their alert.
  update public.console_alerts a set closed_at = now(), close_reason = 'not_listed'
   where a.kind = 'low_stock' and a.closed_at is null
     and a.store_id in (select id from public.stores where kind in ('dark_store', 'godown') and (p_store_id is null or id = p_store_id))
     and not exists (select 1 from pg_temp.stock_level_calc c where c.store_id = a.store_id and c.product_id = a.product_id)
     and not exists (select 1 from public.stock_levels l where l.store_id = a.store_id and l.product_id = a.product_id and l.override is not null);
  delete from public.stock_levels l
   where l.override is null
     and l.store_id in (select id from public.stores where kind in ('dark_store', 'godown') and (p_store_id is null or id = p_store_id))
     and not exists (select 1 from pg_temp.stock_level_calc c where c.store_id = l.store_id and c.product_id = l.product_id);

  -- Alerts follow the new levels.
  for r in
    select l.store_id, l.product_id, coalesce(l.override, l.level) as lvl, i.quantity - i.reserved as free
      from public.stock_levels l join public.inventory i on i.store_id = l.store_id and i.product_id = l.product_id
     where p_store_id is null or l.store_id = p_store_id
  loop
    perform public.stock_level_sync(r.store_id, r.product_id, r.free, r.lvl);
  end loop;
  return v_n;
end;
$$;

-- Admins: the levels at one location (optionally only those at or below their level, or a search).
create or replace function public.admin_stock_levels(p_store_id uuid, p_query text default null, p_low_only boolean default false, p_limit integer default 500)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(p_query), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.stock_level_settings s),
    'forecast_on', coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'demand_forecast'), false),
    'computed_at', (select max(computed_at) from public.stock_levels where store_id = p_store_id),
    'items', coalesce((
      select jsonb_agg(x order by x.low desc, x.free - x.effective, x.name)
        from (
          select l.product_id, p.item_code, coalesce(g.name, p.name) as name, case when p.is_basin then 'loose (' || g.base_unit || ')' else p.unit_label end as unit_label,
                 p.is_basin as loose, g.base_unit, i.quantity - i.reserved as free, l.level, l.override, coalesce(l.override, l.level) as effective,
                 l.basis, l.daily, l.lead_days, l.cover_days, l.leeway, l.computed_at,
                 (i.quantity - i.reserved) <= coalesce(l.override, l.level) as low
            from public.stock_levels l
            join public.inventory i on i.store_id = l.store_id and i.product_id = l.product_id
            join public.products p on p.id = l.product_id
            left join public.product_groups g on g.id = p.group_id
           where l.store_id = p_store_id
             and (not coalesce(p_low_only, false) or (i.quantity - i.reserved) <= coalesce(l.override, l.level))
             and (v_q is null or p.name ilike '%' || v_q || '%' or g.name ilike '%' || v_q || '%' or p.item_code ilike v_q || '%')
           limit greatest(1, least(coalesce(p_limit, 500), 2000))
        ) x), '[]'::jsonb));
end;
$$;

-- Admins: an item's own level (null: back to the worked-out one).
create or replace function public.admin_set_stock_level(p_store_id uuid, p_product_id uuid, p_level integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_free integer;
  v_level integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_level is not null and (p_level < 0 or p_level > 1000000) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select i.quantity - i.reserved into v_free from public.inventory i where i.store_id = p_store_id and i.product_id = p_product_id;
  if not found or (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_level is null then
    update public.stock_levels set override = null, override_by = auth.uid(), override_at = now()
     where store_id = p_store_id and product_id = p_product_id;
  else
    insert into public.stock_levels (store_id, product_id, level, basis, daily, lead_days, cover_days, override, override_by, override_at)
    values (p_store_id, p_product_id, (select default_level from public.stock_level_settings), 'default', null, 2,
            (select cover_days from public.stock_level_settings), p_level, auth.uid(), now())
    on conflict (store_id, product_id) do update set override = excluded.override, override_by = excluded.override_by, override_at = excluded.override_at;
  end if;
  select coalesce(override, level) into v_level from public.stock_levels where store_id = p_store_id and product_id = p_product_id;
  perform public.stock_level_sync(p_store_id, p_product_id, v_free, v_level);
end;
$$;

-- Admins: the settings (patch: cover_days, default_level, alerts_on).
create or replace function public.admin_update_stock_level_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('cover_days', 'default_level', 'alerts_on')) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.stock_level_settings
       set cover_days = coalesce((p_patch->>'cover_days')::int, cover_days),
           default_level = coalesce((p_patch->>'default_level')::int, default_level),
           alerts_on = coalesce((p_patch->>'alerts_on')::boolean, alerts_on),
           updated_by = auth.uid(), updated_at = now()
     where id;
  exception when check_violation or invalid_text_representation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if (p_patch->>'alerts_on')::boolean is false then
    update public.console_alerts set closed_at = now(), close_reason = 'level_changed' where kind = 'low_stock' and closed_at is null;
  end if;
  return (select to_jsonb(s) - 'id' from public.stock_level_settings s);
end;
$$;

-- Admins: work out the levels now (one location or all).
create or replace function public.admin_refresh_stock_levels(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.refresh_stock_levels(p_store_id);
end;
$$;

-- The alerts the person may see: admins every open one; store staff their locations' low stock.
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
       and (v_admin or (a.kind = 'low_stock' and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;

-- Seen: a login-code alert closes; a low-stock alert stays until the stock is back (marked seen).
create or replace function public.console_alert_seen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.console_alerts%rowtype;
begin
  select * into v from public.console_alerts where id = p_id and closed_at is null for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or (v.kind = 'low_stock' and public.current_role() = 'store_staff' and public.is_location_staff(v.store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.console_alerts
     set seen_by = auth.uid(), seen_at = now(),
         closed_at = case when kind = 'login_codes' then now() end,
         close_reason = case when kind = 'login_codes' then 'seen' end
   where id = p_id;
end;
$$;

-- The nightly timetable also works out the levels (as 0059, plus ration-stock-levels).
create or replace function public.schedule_analytics_jobs()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-analytics-nightly', '7 20 * * *', 'select public.run_analytics_nightly()');  -- 01:37 India time
  perform cron.schedule('ration-stock-levels', '37 20 * * *', 'select public.refresh_stock_levels(null)');    -- 02:07 India time
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-stock-levels', '37 20 * * *', 'select public.refresh_stock_levels(null)');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Coupons and banners: dates, delete, targeting, private codes
-- ---------------------------------------------------------------------------------------------
alter table public.coupons
  add column listed boolean not null default true,              -- false: private (used by code only)
  add column store_ids uuid[] not null default '{}',             -- empty: every store
  add column pincodes text[] not null default '{}',              -- empty: every PIN code
  add column sections text[] not null default '{}' check (sections <@ array['ten_min', 'two_day', 'b2b']),
  add column inactive_days integer check (inactive_days is null or inactive_days between 1 and 3650),
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id) on delete set null;
alter table public.banners
  add column store_ids uuid[] not null default '{}',
  add column pincodes text[] not null default '{}',
  add column sections text[] not null default '{}' check (sections <@ array['ten_min', 'two_day', 'b2b']),
  add column new_customers boolean not null default false,
  add column inactive_days integer check (inactive_days is null or inactive_days between 1 and 3650);

-- Whether a promotion reaches this customer, location and PIN code. p_skip_order: the order being
-- placed (it does not make the customer "not new" or "active").
create or replace function public.promo_reaches(p_store_ids uuid[], p_pincodes text[], p_sections text[], p_new_only boolean, p_inactive_days integer,
                                                p_user uuid, p_store_id uuid, p_pincode text, p_skip_order uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select (coalesce(cardinality(p_store_ids), 0) = 0 or coalesce(p_store_id = any(p_store_ids), false))
     and (coalesce(cardinality(p_pincodes), 0) = 0 or trim(coalesce(p_pincode, '')) = any(p_pincodes))
     and (coalesce(cardinality(p_sections), 0) = 0 or coalesce(public.channel_of((select kind from public.stores where id = p_store_id)) = any(p_sections), false))
     and (not coalesce(p_new_only, false)
          or (p_user is not null and not exists (select 1 from public.orders o where o.user_id = p_user and o.id is distinct from p_skip_order
                                                  and o.status not in ('cancelled', 'pending_payment'))))
     and (p_inactive_days is null
          or (p_user is not null
              and exists (select 1 from public.orders o where o.user_id = p_user and o.id is distinct from p_skip_order and o.status not in ('cancelled', 'pending_payment'))
              and not exists (select 1 from public.orders o where o.user_id = p_user and o.id is distinct from p_skip_order and o.status not in ('cancelled', 'pending_payment')
                                and o.created_at > now() - make_interval(days => p_inactive_days))));
$$;

-- place_order writes every redemption; a coupon targeted elsewhere is refused there.
create or replace function public.coupon_redemptions_targeting()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.coupons%rowtype;
  v_order public.orders%rowtype;
begin
  select * into v from public.coupons where id = new.coupon_id;
  select * into v_order from public.orders where id = new.order_id;
  if v.deleted_at is not null
     or not coalesce(public.promo_reaches(v.store_ids, v.pincodes, v.sections, false, v.inactive_days, new.user_id, v_order.store_id,
                                          v_order.address_snapshot->>'pincode', new.order_id), false) then
    raise exception 'COUPON_NOT_HERE' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger coupon_redemptions_targeting before insert on public.coupon_redemptions
  for each row execute function public.coupon_redemptions_targeting();

-- What a coupon looks like to a customer.
create or replace function public.coupon_public(c public.coupons)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'description', c.description, 'discount_type', c.discount_type,
                            'discount_value', c.discount_value, 'max_discount', c.max_discount, 'min_order_amount', c.min_order_amount,
                            'first_order_only', c.first_order_only, 'starts_at', c.starts_at, 'ends_at', c.ends_at);
$$;

-- Usable now by this customer at this location (dates, uses left, their own uses, targeting).
create or replace function public.coupon_usable(c public.coupons, p_user uuid, p_store_id uuid, p_pincode text)
returns boolean language sql stable security definer set search_path = public as $$
  select c.is_active and c.deleted_at is null
     and (c.starts_at is null or c.starts_at <= now()) and (c.ends_at is null or c.ends_at >= now())
     and (c.total_limit is null or c.used_count < c.total_limit)
     and (c.user_id is null or c.user_id = p_user)
     and (p_user is null or (select count(*) from public.coupon_redemptions r where r.coupon_id = c.id and r.user_id = p_user) < c.per_user_limit)
     and public.promo_reaches(c.store_ids, c.pincodes, c.sections, c.first_order_only, c.inactive_days, p_user, p_store_id, p_pincode);
$$;

-- The checkout's coupon list: listed coupons that reach the customer here, and their own refund coupons.
create or replace function public.customer_coupons(p_store_id uuid default null, p_pincode text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.coupon_public(c) order by c.user_id nulls last, c.code), '[]'::jsonb)
    from public.coupons c
   where (c.listed or c.user_id = auth.uid())
     and (c.user_id is null or c.user_id = auth.uid())
     and public.coupon_usable(c, auth.uid(), p_store_id, p_pincode);
$$;

-- A code the customer typed (private ones too): the coupon when it is usable here, else null.
create or replace function public.coupon_by_code(p_code text, p_store_id uuid default null, p_pincode text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.coupons%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into c from public.coupons where upper(code) = upper(trim(coalesce(p_code, ''))) and length(trim(coalesce(p_code, ''))) between 3 and 40;
  if not found or not public.coupon_usable(c, auth.uid(), p_store_id, p_pincode) then
    return null;
  end if;
  return public.coupon_public(c);
end;
$$;

-- The home page's banners for this location and customer.
create or replace function public.customer_banners(p_store_id uuid default null, p_pincode text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'image_url', b.image_url, 'target_type', b.target_type, 'target_id', b.target_id)
                            order by b.sort_order, b.id), '[]'::jsonb)
    from public.banners b
   where b.is_active and (b.starts_at is null or b.starts_at <= now()) and (b.ends_at is null or b.ends_at >= now())
     and public.promo_reaches(b.store_ids, b.pincodes, b.sections, b.new_customers, b.inactive_days, auth.uid(), p_store_id, p_pincode);
$$;

-- Admins: delete a coupon. Never used: gone. Used: archived (switched off, hidden from the list),
-- so its redemptions and refunds keep pointing at it.
create or replace function public.admin_delete_coupon(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.coupons where id = p_id and deleted_at is null) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.coupon_redemptions where coupon_id = p_id) and not exists (select 1 from public.support_refunds where coupon_id = p_id) then
    delete from public.coupons where id = p_id;
    return 'deleted';
  end if;
  update public.coupons set is_active = false, deleted_at = now(), deleted_by = auth.uid() where id = p_id;
  return 'archived';
end;
$$;

-- Old apps read the tables: they still see untargeted public coupons and banners; private and
-- targeted ones only through the functions above.
drop policy "coupons public read" on public.coupons;
create policy "coupons public read" on public.coupons for select
  using ((is_active and listed and deleted_at is null and user_id is null and cardinality(store_ids) = 0 and cardinality(pincodes) = 0
          and cardinality(sections) = 0 and inactive_days is null)
         or user_id = auth.uid() or public.is_staff() or public.is_support());
drop policy "banners public read" on public.banners;
create policy "banners public read" on public.banners for select
  using ((is_active and cardinality(store_ids) = 0 and cardinality(pincodes) = 0 and cardinality(sections) = 0 and not new_customers and inactive_days is null)
         or public.is_staff());

-- ---------------------------------------------------------------------------------------------
-- 3. Payment options and payment figures
-- ---------------------------------------------------------------------------------------------
create table public.payment_settings (
  id boolean primary key default true check (id),
  online_on boolean not null default true,        -- online payment offered (when a gateway's keys are set)
  upi_on boolean not null default true,
  card_on boolean not null default true,
  netbanking_on boolean not null default true,
  cod_on boolean not null default true,           -- cash on delivery for 10-minute and 2-day orders
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (id) values (true) on conflict do nothing;
alter table public.payment_settings enable row level security;
create policy "payment_settings admin read" on public.payment_settings for select using (public.is_admin());
revoke all on table public.payment_settings from public, anon, authenticated;
grant select on table public.payment_settings to service_role;

create or replace function public.admin_payment_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.payment_settings s);
end;
$$;

create or replace function public.admin_update_payment_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('online_on', 'upi_on', 'card_on', 'netbanking_on', 'cod_on') or jsonb_typeof(p_patch->k) <> 'boolean' then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  update public.payment_settings
     set online_on = coalesce((p_patch->>'online_on')::boolean, online_on),
         upi_on = coalesce((p_patch->>'upi_on')::boolean, upi_on),
         card_on = coalesce((p_patch->>'card_on')::boolean, card_on),
         netbanking_on = coalesce((p_patch->>'netbanking_on')::boolean, netbanking_on),
         cod_on = coalesce((p_patch->>'cod_on')::boolean, cod_on),
         updated_by = auth.uid(), updated_at = now()
   where id;
  -- Online on with every method off would offer nothing: say so rather than save it.
  if exists (select 1 from public.payment_settings where id and online_on and not (upi_on or card_on or netbanking_on)) then
    raise exception 'NO_ONLINE_METHOD' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_settings where id and not online_on and not cod_on) then
    raise exception 'NO_PAYMENT_METHOD' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.payment_settings s);
end;
$$;

-- Payment figures for a period (India days, both included), with the order lists of 0049 so
-- Console 2 can leave out its own and pushed orders.
--  attempts: online payments started at a gateway; succeeded: captured (refunded later included);
--  failed: the gateway said no; abandoned: started over 30 minutes ago and never finished.
--  success rate: succeeded / (succeeded + failed + abandoned).
--  mix: orders placed (online ones only once paid) by how they were paid, count and value.
create or replace function public.report_payment_figures_core(p_from date, p_to date, p_store_id uuid default null,
                                                              p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return (
    with pay as (
      select p.id, p.order_id, p.method::text as method, p.provider, p.amount, p.status::text as status, p.created_at, p.raw,
             case when p.status in ('captured', 'refunded', 'partially_refunded') then 'succeeded'
                  when p.status = 'failed' then 'failed'
                  when p.status = 'created' and p.created_at < now() - interval '30 minutes' then 'abandoned'
                  else 'pending' end as outcome
        from public.payments p join public.orders o on o.id = p.order_id
       where public.is_gateway(p.provider) and p.created_at >= v_from and p.created_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), placed as (
      select o.id, o.payment_method::text as method, o.total
        from public.orders o
       where o.created_at >= v_from and o.created_at < v_to and o.status <> 'pending_payment'
         and (p_store_id is null or o.store_id = p_store_id)
         and (o.payment_method in ('cod', 'ration_wallet')
              or exists (select 1 from public.payments p where p.order_id = o.id and p.status in ('captured', 'refunded', 'partially_refunded')))
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), reasons as (
      select coalesce(nullif(trim(coalesce(raw->>'error_description', raw->'error'->>'description', raw->>'payment_message', raw->>'error_reason')), ''),
                      'No reason from the gateway') as reason
        from pay where outcome = 'failed'
    ), cod as (
      select count(*) as orders,
             count(*) filter (where o.status = 'delivered') as delivered,
             count(*) filter (where o.status = 'delivered' and exists (select 1 from public.payments p where p.order_id = o.id and p.provider = 'cod' and p.status = 'captured')) as collected
        from public.orders o
       where o.payment_method = 'cod' and o.created_at >= v_from and o.created_at < v_to and o.status <> 'pending_payment'
         and (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'online', jsonb_build_object(
        'attempts', (select count(*) from pay),
        'succeeded', (select count(*) from pay where outcome = 'succeeded'),
        'failed', (select count(*) from pay where outcome = 'failed'),
        'abandoned', (select count(*) from pay where outcome = 'abandoned'),
        'pending', (select count(*) from pay where outcome = 'pending'),
        'amount', (select coalesce(sum(amount), 0) from pay where outcome = 'succeeded'),
        'success_rate', (select round(count(*) filter (where outcome = 'succeeded')::numeric / nullif(count(*) filter (where outcome <> 'pending'), 0), 4) from pay)),
      'methods', coalesce((select jsonb_agg(jsonb_build_object('method', m.method, 'attempts', m.attempts, 'succeeded', m.ok, 'failed', m.failed,
                                                               'abandoned', m.abandoned, 'amount', m.amount,
                                                               'success_rate', round(m.ok::numeric / nullif(m.ok + m.failed + m.abandoned, 0), 4)) order by m.attempts desc)
                           from (select method, count(*) as attempts, count(*) filter (where outcome = 'succeeded') as ok,
                                        count(*) filter (where outcome = 'failed') as failed, count(*) filter (where outcome = 'abandoned') as abandoned,
                                        coalesce(sum(amount) filter (where outcome = 'succeeded'), 0) as amount
                                   from pay group by method) m), '[]'::jsonb),
      'mix', coalesce((select jsonb_agg(jsonb_build_object('method', x.method, 'orders', x.n, 'value', x.v,
                                                           'share', round(x.n::numeric / nullif((select count(*) from placed), 0), 4)) order by x.n desc)
                       from (select method, count(*) as n, coalesce(sum(total), 0) as v from placed group by method) x), '[]'::jsonb),
      'cod', (select jsonb_build_object('orders', orders, 'delivered', delivered, 'collected', collected) from cod),
      'reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'times', r.n) order by r.n desc, r.reason)
                           from (select reason, count(*) as n from reasons group by reason order by count(*) desc limit 15) r), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day::date, 'attempts', coalesce(x.attempts, 0), 'succeeded', coalesce(x.ok, 0),
                                                            'failed', coalesce(x.failed, 0)) order by d.day)
                        from generate_series(p_from, p_to, interval '1 day') d(day)
                        left join (select (created_at at time zone 'Asia/Kolkata')::date as day, count(*) as attempts,
                                          count(*) filter (where outcome = 'succeeded') as ok, count(*) filter (where outcome = 'failed') as failed
                                     from pay group by 1) x on x.day = d.day::date), '[]'::jsonb),
      'recent_failures', coalesce((select jsonb_agg(f) from (
                                     select jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'method', y.method, 'amount', y.amount,
                                                               'at', y.created_at,
                                                               'reason', coalesce(nullif(trim(coalesce(y.raw->>'error_description', y.raw->'error'->>'description', y.raw->>'payment_message', y.raw->>'error_reason')), ''), 'No reason from the gateway')) as f
                                       from pay y join public.orders o on o.id = y.order_id
                                      where y.outcome = 'failed' order by y.created_at desc limit 20) z), '[]'::jsonb)
    ));
end;
$$;

create or replace function public.admin_payment_figures(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_payment_figures_core(p_from, p_to, p_store_id, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Cost prices for admins only
-- ---------------------------------------------------------------------------------------------
-- The stock lines' and batches' unit cost is not readable through the tables by app users (column
-- rights): admins, and a B2B shop's own people for their shop, read it through this function.
revoke select on table public.stock_movements from anon, authenticated;
grant select (id, store_id, product_id, kind, quantity, quantity_after, reference, note, actor_id, created_at, influx_id, ticket_id,
              size_product_id, size_quantity) on table public.stock_movements to authenticated;
do $$
declare
  v_cols text;
begin
  -- Every column of the batches but the cost (whatever columns they have by now).
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
    from pg_attribute where attrelid = 'public.stock_batches'::regclass and attnum > 0 and not attisdropped and attname <> 'unit_cost';
  execute 'revoke select on table public.stock_batches from anon, authenticated';
  execute format('grant select (%s) on table public.stock_batches to authenticated', v_cols);
end $$;

create or replace function public.admin_stock_line_costs(p_ids uuid[])
returns table (id uuid, unit_cost bigint) language sql stable security definer set search_path = public as $$
  select m.id, m.unit_cost from public.stock_movements m
   where m.id = any(p_ids[1:1000]) and m.unit_cost is not null
     and (public.is_admin() or (public.current_role() = 'partner' and public.is_store_member(m.store_id)));
$$;

-- The registers: the unit cost only for admins and a shop's own people (as stock_register_check).
create or replace function public.stock_inward_register(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns setof public.stock_register_line language plpgsql stable security definer set search_path = public as $$
declare
  v_cost boolean := public.is_admin() or (p_store_id is not null and public.current_role() = 'partner' and public.is_store_member(p_store_id));
  v public.stock_register_line;
begin
  perform public.stock_register_check(p_from, p_to, p_store_id);
  for v in select * from public.report_stock_inward_core(p_from, p_to, p_store_id, p_product_id, null, null) loop
    if not v_cost then
      v.unit_cost := null;
    end if;
    return next v;
  end loop;
end;
$$;

create or replace function public.stock_outward_register(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns setof public.stock_register_line language plpgsql stable security definer set search_path = public as $$
declare
  v_cost boolean := public.is_admin() or (p_store_id is not null and public.current_role() = 'partner' and public.is_store_member(p_store_id));
  v public.stock_register_line;
begin
  perform public.stock_register_check(p_from, p_to, p_store_id);
  for v in select * from public.report_stock_outward_core(p_from, p_to, p_store_id, p_product_id, null, null) loop
    if not v_cost then
      v.unit_cost := null;
    end if;
    return next v;
  end loop;
end;
$$;

-- Stock from a ticket (0052): goods received take a unit cost from an admin only; an agent's
-- delivery is recorded without one (the purchase order and bill set it).
create or replace function public.support_stock_change(p_ticket_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null,
                                                       p_reference text default null, p_unit_cost bigint default null, p_to_store uuid default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
  v_force boolean;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'TICKET_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_ticket.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  if v_ticket.assignee_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_ASSIGNED' using errcode = 'P0001';
  end if;
  if v_ticket.store_id is null or (select kind from public.stores where id = v_ticket.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_kind = 'count' then
    raise exception 'USE_STOCK_LEFT' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'return', 'outtake', 'damage', 'transfer') or p_quantity is null or p_quantity <= 0
     or (nullif(trim(p_note), '') is null and not public.is_admin()) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label into v_product from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := coalesce(nullif(trim(p_note), ''), 'Changed by an admin');
  v_force := p_force or public.is_admin();

  perform set_config('ration.stock_ticket', p_ticket_id::text, true);
  if p_kind = 'transfer' then
    if p_to_store is null or p_to_store = v_ticket.store_id or (select kind from public.stores where id = p_to_store) not in ('dark_store', 'godown') then
      raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
    end if;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, -p_quantity, 'transfer_out', v_ref, v_note, null, v_force);
    perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref, v_note);
  else
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id,
      case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
      p_kind, v_ref, v_note, case when p_kind = 'intake' and public.is_admin() then p_unit_cost end, v_force);
  end if;
  perform set_config('ration.stock_ticket', '', true);

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''))));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          format('Stock %s: %s × %s (%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note, v_after), true);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Tightening: inventory, reviews, rider locations, wallet credit, indexes
-- ---------------------------------------------------------------------------------------------
-- Inventory: the whole row (exact stock, reserved, shelf) only to that store's people, support and
-- admins. Customers and visitors read store_stock: price, listed, and stock to sell up to 50 (an
-- order line takes at most 50), which is all the catalogue needs.
drop policy "inventory public read" on public.inventory;
create policy "inventory read" on public.inventory for select using (public.can_work_store(store_id) or public.is_support());

create view public.store_stock with (security_barrier) as
  select i.store_id, i.product_id, i.price_override, i.listed, least(public.available(i), 50) as available
    from public.inventory i;
comment on view public.store_stock is 'What customers see of a location''s inventory: price, listed, and stock to sell up to 50 (inventory itself is for the store''s people).';
revoke all on public.store_stock from public, anon, authenticated;
grant select on public.store_stock to anon, authenticated, service_role;

-- Search reads store_stock (as 0041, with the stock capped like the catalogue).
create or replace function public.search_products(p_store_id uuid, p_query text, p_limit integer default 40)
returns table (id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean,
               category_id uuid, brand_name text, available integer, orderable boolean, rank real)
language sql stable set search_path = public as $$
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(p_query) as raw)
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         i.available,
         p.orderable,
         (r.rank + case when n.hit then 0.8 else 0 end)::real as rank
  from public.products p
  join public.store_stock i on i.product_id = p.id and i.store_id = p_store_id and i.listed
  left join public.brands b on b.id = p.brand_id
  cross join q
  cross join lateral (
    select max((ts_rank(p.search_text, t.tsq) + extensions.similarity(p.name, t.raw)
                + case when b.name ilike t.raw || '%' then 0.3 else 0 end) * t.weight) as rank,
           bool_or(p.search_text @@ t.tsq or p.name operator(extensions.%) t.raw or p.name ilike '%' || t.raw || '%'
                   or b.name ilike '%' || t.raw || '%') as hit
      from terms t
  ) r
  cross join lateral (
    select coalesce(bool_or(pn.name ilike '%' || q.raw || '%'), false) as hit from public.product_names pn where pn.product_id = p.id
  ) n
  where p.is_active and length(q.raw) > 0 and (r.hit or n.hit)
  order by i.available > 0 desc, 14 desc, p.name
  limit p_limit;
$$;

-- Reviews: each customer reads and writes their own; admins read all. The public reads ratings and
-- words without who wrote them or for which order (product_reviews_public). A review stays on its
-- product, order and customer.
drop policy "reviews public read" on public.product_reviews;
drop policy "reviews owner write" on public.product_reviews;
create policy "reviews own read" on public.product_reviews for select using (user_id = auth.uid() or public.is_admin());
create policy "reviews own insert" on public.product_reviews for insert with check (user_id = auth.uid());
create policy "reviews own update" on public.product_reviews for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reviews own delete" on public.product_reviews for delete using (user_id = auth.uid());

create or replace function public.product_reviews_keep()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.product_id is distinct from old.product_id or new.user_id is distinct from old.user_id or new.order_id is distinct from old.order_id then
    raise exception 'REVIEW_FIXED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger product_reviews_keep before update on public.product_reviews
  for each row execute function public.product_reviews_keep();

create or replace function public.product_reviews_public(p_product_id uuid, p_limit integer default 20)
returns table (rating smallint, body text, created_at timestamptz) language sql stable security definer set search_path = public as $$
  select r.rating, r.body, r.created_at from public.product_reviews r
   where r.product_id = p_product_id
   order by (r.body is not null and length(trim(r.body)) > 0) desc, r.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

-- Rider locations: written only through the rider's own functions (rider_update_location checks
-- the rider role); read as before by the rider, admins, and the customer and store people of an
-- order that rider is carrying.
drop policy "rider_locations self write" on public.rider_locations;
revoke insert, update, delete on table public.rider_locations from anon, authenticated;

-- Wallet credit by an admin: through admin_credit_wallet only, never a bare ledger row.
drop policy if exists "wallet staff insert" on public.wallet_transactions;
alter table public.wallet_transactions add column created_by uuid references public.profiles (id) on delete set null;

create table public.wallet_credit_settings (
  id boolean primary key default true check (id),
  max_credit bigint not null default 200000 check (max_credit between 100 and 100000000),       -- paise: never more in one credit
  confirm_above bigint not null default 50000 check (confirm_above between 0 and 100000000),    -- paise: above this, a second "Yes"
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.wallet_credit_settings (id) values (true) on conflict do nothing;
alter table public.wallet_credit_settings enable row level security;
create policy "wallet_credit_settings admin read" on public.wallet_credit_settings for select using (public.is_admin());
revoke all on table public.wallet_credit_settings from public, anon, authenticated;
grant select on table public.wallet_credit_settings to service_role;

create or replace function public.admin_update_wallet_credit_settings(p_max_credit bigint, p_confirm_above bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_max_credit is null or p_confirm_above is null or p_confirm_above > p_max_credit then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.wallet_credit_settings set max_credit = p_max_credit, confirm_above = p_confirm_above, updated_by = auth.uid(), updated_at = now() where id;
  exception when check_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return (select to_jsonb(s) - 'id' from public.wallet_credit_settings s);
end;
$$;

-- A customer's wallet by phone number, for the credit form (admins).
create or replace function public.admin_wallet_lookup(p_phone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select * into v from public.profiles where phone = v_digits;
  if not found then
    return null;
  end if;
  return jsonb_build_object('id', v.id, 'full_name', v.full_name, 'phone', v.phone, 'role', v.role, 'wallet_balance', v.wallet_balance,
    'settings', (select to_jsonb(s) - 'id' from public.wallet_credit_settings s),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'amount', t.amount, 'kind', t.kind, 'note', t.note, 'created_at', t.created_at,
                                                            'by', (select full_name from public.profiles where id = t.created_by)) order by t.created_at desc)
                          from (select * from public.wallet_transactions where user_id = v.id order by created_at desc limit 10) t), '[]'::jsonb));
end;
$$;

-- An admin's wallet credit (goodwill, a correction): a reason, at most max_credit, and above
-- confirm_above only with p_confirmed. The ledger row and the balance change together, logged
-- under the admin (created_by). Returns the new balance.
create or replace function public.admin_credit_wallet(p_user_id uuid, p_amount bigint, p_reason text, p_confirmed boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_set public.wallet_credit_settings%rowtype;
  v_balance bigint;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_set from public.wallet_credit_settings where id;
  if p_amount is null or p_amount <= 0 or length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_amount > v_set.max_credit then
    raise exception 'CREDIT_TOO_BIG:%', v_set.max_credit using errcode = 'P0001';
  end if;
  if p_amount > v_set.confirm_above and not coalesce(p_confirmed, false) then
    raise exception 'CONFIRM_NEEDED:%', v_set.confirm_above using errcode = 'P0001';
  end if;
  if (select role from public.profiles where id = p_user_id) is distinct from 'customer' then
    raise exception 'NOT_A_CUSTOMER' using errcode = 'P0001';
  end if;
  update public.profiles set wallet_balance = wallet_balance + p_amount where id = p_user_id returning wallet_balance into v_balance;
  insert into public.wallet_transactions (user_id, amount, kind, note, created_by)
  values (p_user_id, p_amount, 'admin_credit', left(trim(p_reason), 300), auth.uid());
  return v_balance;
end;
$$;

-- Indexes for lakhs of orders: the newest orders across stores, a store's orders by date, the
-- referral check on delivery, a customer's redemptions, reviews per product, payments by status.
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_store_created_idx on public.orders (store_id, created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at) where status in ('pending_payment', 'placed', 'awaiting_confirmation');
create index if not exists wallet_tx_order_idx on public.wallet_transactions (order_id) where order_id is not null;
create index if not exists coupon_redemptions_user_only_idx on public.coupon_redemptions (user_id);
create index if not exists product_reviews_product_idx on public.product_reviews (product_id, created_at desc);
create index if not exists product_reviews_user_idx on public.product_reviews (user_id);
create index if not exists payments_created_idx on public.payments (created_at desc);
create index if not exists order_items_product_idx on public.order_items (product_id);
create index if not exists support_refunds_ticket_idx on public.support_refunds (ticket_id);

-- ---------------------------------------------------------------------------------------------
-- 6. Login codes: the ceiling in the Console, the hourly graph, alerts, and the AI card
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, notes) values
  ('login_code_advice', 'Login-code advice',
   'Reads the login codes sent per hour against the Console''s ceiling: when real growth (new customers verifying their codes) comes near the ceiling it suggests a higher one; when many numbers ask but few codes are verified it warns that the pattern looks like an attack instead. A suggestion only: an admin accepts, edits or rejects it, and the ceiling changes only through Settings, under the admin.',
   'Suggestions an admin accepted; no login code refused to real customers; no SMS bill run up by an attack.',
   'Admins read the hourly graph and the alerts, and set the ceiling themselves.', 0, '{local}',
   'Runs in RATION''s database (fixed reading of the hourly counts): no outside AI provider, no cost. No phone numbers are read: only counts.')
on conflict (key) do nothing;

create table public.login_code_settings (
  id boolean primary key default true check (id),
  per_hour integer not null default 300 check (per_hour between 10 and 3000),     -- all customers together, in the last hour
  alert_share numeric(3, 2) not null default 0.5 check (alert_share between 0.1 and 1),   -- alert at this share of the ceiling
  alert_times_usual numeric(4, 1) not null default 3 check (alert_times_usual between 1.5 and 50),  -- or this many times the usual rate
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.login_code_settings (id) values (true) on conflict do nothing;
alter table public.login_code_settings enable row level security;
create policy "login_code_settings admin read" on public.login_code_settings for select using (public.is_admin());
revoke all on table public.login_code_settings from public, anon, authenticated;
grant select on table public.login_code_settings to service_role;

-- An hour of the India clock (the database runs on UTC; India is 5:30 ahead, so UTC hours would
-- start at half past).
create or replace function public.ist_hour(p_at timestamptz)
returns timestamptz language sql immutable set search_path = public as $$
  select date_trunc('hour', p_at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
$$;

-- Codes per hour (kept a year; counts only, no numbers).
create table public.login_code_hours (
  hour timestamptz primary key,
  codes integer not null default 0,         -- codes sent
  refused integer not null default 0,       -- asked for but refused (a limit)
  numbers integer not null default 0,       -- different numbers that asked
  verified integer,                         -- logins verified in the hour (filled once the hour is over)
  new_customers integer                     -- of those, new customers (a first verified login)
);
alter table public.login_code_hours enable row level security;
create policy "login_code_hours admin read" on public.login_code_hours for select using (public.is_admin());
revoke all on table public.login_code_hours from public, anon, authenticated;
grant select on table public.login_code_hours to service_role;

-- Logins verified in an hour: a first verification (new customer), or the latest sign-in where the
-- auth table keeps one (it keeps only the latest, so each hour is counted once, when it is over).
create or replace function public.login_codes_verified(p_hour timestamptz, out verified integer, out new_customers integer)
language plpgsql stable security definer set search_path = public as $$
begin
  select count(*) filter (where u.phone_confirmed_at >= p_hour and u.phone_confirmed_at < p_hour + interval '1 hour'
                             or (to_jsonb(u)->>'last_sign_in_at')::timestamptz >= p_hour and (to_jsonb(u)->>'last_sign_in_at')::timestamptz < p_hour + interval '1 hour'),
         count(*) filter (where u.phone_confirmed_at >= p_hour and u.phone_confirmed_at < p_hour + interval '1 hour')
    into verified, new_customers
    from auth.users u
   where u.phone is not null;
end;
$$;

-- The usual number of codes for this hour of the day: the last 14 days' average (null with less
-- than 3 days of history).
create or replace function public.login_codes_usual(p_at timestamptz default now())
returns numeric language sql stable security definer set search_path = public as $$
  select case when (select min(hour) from public.login_code_hours) < p_at - interval '3 days'
              then round(coalesce((select sum(codes) from public.login_code_hours
                                    where hour >= public.ist_hour(p_at) - interval '14 days' and hour < date_trunc('day', p_at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
                                      and extract(hour from hour at time zone 'Asia/Kolkata') = extract(hour from p_at at time zone 'Asia/Kolkata')), 0)
                         / least(14, greatest(1, extract(day from p_at - (select min(hour) from public.login_code_hours))::int)), 1) end;
$$;

-- After each code asked for: the hour's counts, the closed hours' verified logins, and the alert at
-- about half the ceiling, 3 times the usual rate, or the ceiling itself.
create or replace function public.login_codes_note(p_sent boolean, p_refused text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_set public.login_code_settings%rowtype;
  v_hour timestamptz := public.ist_hour(now());
  v_last integer;
  v_usual numeric;
  v_why text;
  h record;
begin
  select * into v_set from public.login_code_settings where id;
  insert into public.login_code_hours as x (hour, codes, refused, numbers)
  values (v_hour, case when p_sent then 1 else 0 end, case when p_sent then 0 else 1 end,
          (select count(distinct phone_hash) from public.sms_sends where sent_at >= v_hour))
  on conflict (hour) do update
     set codes = x.codes + excluded.codes, refused = x.refused + excluded.refused, numbers = excluded.numbers;
  for h in select hour from public.login_code_hours where hour < v_hour and hour > now() - interval '2 days' and verified is null order by hour loop
    update public.login_code_hours x set verified = v.verified, new_customers = v.new_customers
      from public.login_codes_verified(h.hour) v where x.hour = h.hour;
  end loop;
  delete from public.login_code_hours where hour < now() - interval '400 days';

  v_last := (select count(*) from public.sms_sends where sent_at > now() - interval '1 hour');
  v_usual := public.login_codes_usual(now());
  v_why := case when p_refused = 'ALL_HOUR' then 'ceiling'
                when v_last >= ceil(v_set.per_hour * v_set.alert_share) then 'half'
                when v_usual is not null and v_usual >= 1 and v_last >= 20 and v_last >= v_set.alert_times_usual * v_usual then 'unusual' end;
  if v_why is null then
    return;
  end if;
  -- One open alert; once an admin has seen one, the next waits an hour.
  if exists (select 1 from public.console_alerts where kind = 'login_codes' and closed_at > now() - interval '1 hour') then
    return;
  end if;
  insert into public.console_alerts as a (kind, details)
  values ('login_codes', jsonb_build_object('why', v_why, 'last_hour', v_last, 'ceiling', v_set.per_hour, 'usual', v_usual))
  on conflict (kind) where kind = 'login_codes' and closed_at is null
  do update set details = case when a.details->>'why' = 'ceiling' and excluded.details->>'why' <> 'ceiling'
                               then a.details || jsonb_build_object('last_hour', v_last)
                               else excluded.details end,
                updated_at = now();
end;
$$;

-- As 0063, but the overall ceiling is the Console's (login_code_settings.per_hour); p_all_per_hour
-- is kept for the hook's older callers and no longer used. Every answer is counted per hour.
create or replace function public.sms_send_check(p_phone_hash text, p_phone_tail text, p_per_10min integer default 3, p_per_day integer default 10, p_all_per_hour integer default 300)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_ceiling integer := coalesce((select per_hour from public.login_code_settings where id), 300);
  v_verdict text := 'ok';
begin
  if p_phone_hash is null or length(p_phone_hash) < 32 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- One check at a time, so two codes asked together cannot both slip under a limit.
  perform pg_advisory_xact_lock(hashtext('sms_send_check'));
  delete from public.sms_sends where sent_at < now() - interval '2 days';
  if (select count(*) from public.sms_sends where phone_hash = p_phone_hash and sent_at > now() - interval '10 minutes') >= p_per_10min then
    v_verdict := 'NUMBER_10MIN';
  elsif (select count(*) from public.sms_sends where phone_hash = p_phone_hash and sent_at > now() - interval '1 day') >= p_per_day then
    v_verdict := 'NUMBER_DAY';
  elsif (select count(*) from public.sms_sends where sent_at > now() - interval '1 hour') >= v_ceiling then
    v_verdict := 'ALL_HOUR';
  else
    insert into public.sms_sends (phone_hash, phone_tail) values (p_phone_hash, right(coalesce(p_phone_tail, ''), 4));
  end if;
  perform public.login_codes_note(v_verdict = 'ok', nullif(v_verdict, 'ok'));
  return v_verdict;
end;
$$;

-- The AI card (login_code_advice): a fixed reading of the last 7 days' hours.
--  warning: an hour in the last day with many codes (20 or more, and a third of the ceiling), nearly
--           every code to a different number, and under 20 % of them verified.
--  raise:   the busiest hour reached 70 % of the ceiling and at least half of the busiest hours'
--           codes were verified, with new customers among them: the ceiling to 1.5 times that
--           hour, in 50s, at most 3000.
create or replace function public.login_codes_advice()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ceiling integer := (select per_hour from public.login_code_settings where id);
  v_peak integer;
  v_peak_hour timestamptz;
  v_codes bigint;
  v_verified bigint;
  v_new bigint;
  a record;
begin
  select x.hour, x.codes, x.numbers, x.verified into a
    from public.login_code_hours x
   where x.hour > now() - interval '1 day' and x.codes >= greatest(20, ceil(v_ceiling / 3.0)) and x.numbers >= 0.8 * x.codes
     and coalesce(x.verified, 0) < 0.2 * x.codes and x.verified is not null
   order by x.codes desc limit 1;
  if found then
    return jsonb_build_object('kind', 'warning', 'current', v_ceiling, 'hour', a.hour, 'codes', a.codes, 'numbers', a.numbers, 'verified', a.verified,
      'reason', format('At %s, %s codes went to %s different numbers but only %s logins were verified. That looks like someone trying many numbers, not new customers: keep the ceiling as it is and check the alerts.',
                       to_char(a.hour at time zone 'Asia/Kolkata', 'DD Mon HH24:00'), a.codes, a.numbers, a.verified));
  end if;
  select max(codes) into v_peak from public.login_code_hours where hour > now() - interval '7 days';
  if v_peak is null or v_peak < 0.7 * v_ceiling then
    return jsonb_build_object('kind', 'none', 'current', v_ceiling, 'peak', coalesce(v_peak, 0));
  end if;
  select hour into v_peak_hour from public.login_code_hours where hour > now() - interval '7 days' order by codes desc, hour desc limit 1;
  select sum(codes), sum(coalesce(verified, 0)), sum(coalesce(new_customers, 0)) into v_codes, v_verified, v_new
    from (select * from public.login_code_hours where hour > now() - interval '7 days' and verified is not null order by codes desc limit 3) t;
  if coalesce(v_codes, 0) = 0 or v_verified < 0.5 * v_codes or coalesce(v_new, 0) = 0 then
    return jsonb_build_object('kind', 'none', 'current', v_ceiling, 'peak', v_peak);
  end if;
  return jsonb_build_object('kind', 'raise', 'current', v_ceiling, 'suggested', least(3000, greatest(v_ceiling + 50, (ceil(v_peak * 1.5 / 50.0) * 50)::int)),
    'peak', v_peak, 'peak_hour', v_peak_hour, 'codes', v_codes, 'verified', v_verified, 'new_customers', v_new,
    'reason', format('The busiest hour this week had %s codes, %s%% of the ceiling of %s. In the busiest hours %s%% of codes were verified and %s new customers joined: real growth. A ceiling of about 1.5 times the busiest hour leaves room.',
                     v_peak, round(100.0 * v_peak / v_ceiling), v_ceiling, round(100.0 * v_verified / v_codes), v_new));
end;
$$;

-- Admins: the page. Hours of the last p_days (gaps as zero), the settings, open alerts, and with the
-- AI card open, its suggestion (stored as a recommendation, one waiting at a time).
create or replace function public.admin_login_codes(p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 7), 60));
  v_advice jsonb;
  v_rec public.ai_recommendations%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.ai_feature_open('login_code_advice') then
    select * into v_rec from public.ai_recommendations
     where feature = 'login_code_advice' and status = 'pending' and created_at > now() - interval '1 day'
     order by created_at desc limit 1;
    if not found then
      v_advice := public.login_codes_advice();
      if v_advice->>'kind' in ('raise', 'warning') then
        insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status)
        values ('login_code_advice', 'login_code_ceiling', (v_advice->>'current'), auth.uid(),
                jsonb_build_object('days', 7, 'ceiling', v_advice->'current'), v_advice, null, 'login_codes_v1', 'pending')
        returning * into v_rec;
      end if;
    end if;
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.login_code_settings s),
    'last_hour', (select count(*) from public.sms_sends where sent_at > now() - interval '1 hour'),
    'usual_now', public.login_codes_usual(now()),
    'advice_open', public.ai_feature_open('login_code_advice'),
    'suggestion', case when v_rec.id is not null then jsonb_build_object('id', v_rec.id, 'output', v_rec.output, 'created_at', v_rec.created_at) end,
    'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', g.h, 'codes', coalesce(x.codes, 0), 'refused', coalesce(x.refused, 0),
                                                           'numbers', coalesce(x.numbers, 0), 'verified', x.verified, 'new_customers', x.new_customers) order by g.h)
                         from generate_series(public.ist_hour(now()) - make_interval(hours => v_days * 24 - 1), public.ist_hour(now()), interval '1 hour') g(h)
                         left join public.login_code_hours x on x.hour = g.h), '[]'::jsonb));
end;
$$;

-- Admins: the settings (the human path; accepting the AI card's suggestion comes through here too).
create or replace function public.admin_update_login_code_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('per_hour', 'alert_share', 'alert_times_usual')) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.login_code_settings
       set per_hour = coalesce((p_patch->>'per_hour')::int, per_hour),
           alert_share = coalesce((p_patch->>'alert_share')::numeric, alert_share),
           alert_times_usual = coalesce((p_patch->>'alert_times_usual')::numeric, alert_times_usual),
           updated_by = auth.uid(), updated_at = now()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return (select to_jsonb(s) - 'id' from public.login_code_settings s);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Missing-item refunds by agents
-- ---------------------------------------------------------------------------------------------
alter table public.support_settings
  add column missing_claims integer not null default 3 check (missing_claims between 1 and 100),          -- this many missing-item claims ...
  add column missing_claims_days integer not null default 30 check (missing_claims_days between 1 and 365); -- ... in these days: an admin decides

create or replace function public.admin_update_missing_item_rules(p_claims integer, p_days integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.support_settings set missing_claims = p_claims, missing_claims_days = p_days, updated_at = now();
  exception when check_violation or not_null_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
end;
$$;

-- As 0070, and an agent settles it alone (refunded and back in the stock register at once, recorded
-- as decided by the agent) when: the ticket has a photo, everything on the ticket stays within
-- approval_above, it is not the whole order (approve_full_order), and the customer has fewer than
-- missing_claims missing-item claims in missing_claims_days with this one. Otherwise an admin
-- approves, with the rules that applied.
create or replace function public.support_request_missing_items(p_ticket_id uuid, p_items jsonb, p_destination text, p_note text default null, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'missing_items');
  v_set public.support_settings%rowtype := (select s from public.support_settings s);
  v_order public.orders%rowtype;
  v_bad integer;
  v_over integer;
  v_amount bigint;
  v_lines jsonb;
  v_items jsonb;
  v_details jsonb;
  v_so_far bigint;
  v_claims integer;
  v_photo boolean;
  v_rules text[] := '{}';
  v_id uuid;
  v_res jsonb;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'NOT_DELIVERED' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or p_destination is null
     or p_destination not in ('wallet', 'original', 'manual', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_destination = 'manual' and nullif(trim(p_reference), '') is null then
    raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
  end if;
  if p_destination = 'original' and not exists (select 1 from public.payments where order_id = v_order.id and public.is_gateway(provider) and status in ('captured', 'partially_refunded')) then
    raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  -- Items of this order, each at most what was ordered less what was refunded or asked for already.
  select count(*) filter (where i.id is null or coalesce((e->>'quantity')::int, 0) <= 0),
         count(*) filter (where i.id is not null and (e->>'quantity')::int
                            + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                         where r.order_id = v_order.id and (x->>'order_item_id')::uuid = i.id), 0)
                            + coalesce((select sum((x->>'quantity')::int) from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id,
                                               jsonb_array_elements(a.items) x
                                         where t.order_id = v_order.id and a.status = 'pending' and (x->>'order_item_id')::uuid = i.id), 0)
                            > i.quantity),
         coalesce(sum(i.unit_price * (e->>'quantity')::int), 0),
         coalesce(jsonb_agg(jsonb_build_object('order_item_id', i.id, 'product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label,
                                               'quantity', (e->>'quantity')::int, 'amount', i.unit_price * (e->>'quantity')::int) order by i.name)
                  filter (where i.id is not null), '[]'::jsonb)
    into v_bad, v_over, v_amount, v_lines
    from jsonb_array_elements(p_items) e
    left join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = v_order.id;
  if v_bad > 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_over > 0 then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  if v_amount <= 0 or coalesce((select sum(amount) from public.support_refunds where order_id = v_order.id), 0) + v_amount > v_order.total then
    raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
  end if;
  v_items := (select jsonb_agg(jsonb_build_object('order_item_id', l->>'order_item_id', 'quantity', (l->>'quantity')::int)) from jsonb_array_elements(v_lines) l);

  -- The agent's limits (an admin's own request is made at once, as before).
  v_so_far := coalesce((select sum(amount) from public.support_refunds where ticket_id = p_ticket_id), 0)
            + coalesce((select sum(amount) from public.support_approvals where ticket_id = p_ticket_id and status = 'pending' and kind in ('refund', 'missing_items')), 0);
  select count(distinct t.id) into v_claims
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
   where t.user_id = v.user_id and t.id <> p_ticket_id and a.kind = 'missing_items' and a.status in ('approved', 'pending')
     and a.created_at > now() - make_interval(days => v_set.missing_claims_days);
  v_photo := exists (select 1 from public.support_messages m where m.ticket_id = p_ticket_id and cardinality(m.attachments) > 0);
  if v_so_far + v_amount > v_set.approval_above then v_rules := array_append(v_rules, 'above_amount'); end if;
  if v_set.approve_full_order and v_amount >= v_order.total then v_rules := array_append(v_rules, 'full_order'); end if;
  if v_claims + 1 >= v_set.missing_claims then v_rules := array_append(v_rules, 'frequent_missing'); end if;
  if not v_photo then v_rules := array_append(v_rules, 'no_photo'); end if;

  v_details := jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'lines', v_lines,
                                  'destination', p_destination, 'ticket_so_far', v_so_far, 'ticket_limit', v_set.approval_above,
                                  'missing_claims', v_claims, 'missing_claims_limit', v_set.missing_claims, 'window_days', v_set.missing_claims_days,
                                  'photo', v_photo);
  if public.is_admin() or cardinality(v_rules) > 0 then
    if cardinality(v_rules) > 0 and not public.is_admin() then
      v_details := v_details || jsonb_build_object('rules', v_rules);
    end if;
    v_res := public.support_file_request(p_ticket_id, 'missing_items', v_amount, p_destination, v_items, p_reference, v_details, p_note);
    if v_res->>'status' = 'approval_required' then
      update public.support_approvals set rules = v_rules where id = (v_res->>'approval_id')::uuid;
      v_res := v_res || jsonb_build_object('rules', v_rules);
    end if;
    return v_res;
  end if;

  -- Within the agent's limits: made at once, decided by the agent.
  insert into public.support_approvals (ticket_id, kind, amount, destination, items, reference, rules, facts, details, note, requested_by)
  values (p_ticket_id, 'missing_items', v_amount, p_destination, coalesce(v_items, '[]'), nullif(trim(p_reference), ''), '{}',
          v_details || jsonb_build_object('settled_by_agent', true), v_details, nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'approval_requested', v_details || jsonb_build_object('kind', 'missing_items', 'approval_id', v_id, 'amount', v_amount, 'settled_by_agent', true));
  v_res := public.support_apply_approval(v_id, null, coalesce(nullif(trim(p_note), ''), 'Within the agent''s limit'));
  return jsonb_build_object('status', 'done', 'approval_id', v_id, 'settled_by_agent', true) || coalesce(v_res, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Grants: nothing through PUBLIC; the jobs and helpers for no app role
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  public.stock_level_sync(uuid, uuid, integer, integer),
  public.inventory_low_stock_alert(),
  public.refresh_stock_levels(uuid),
  public.coupon_redemptions_targeting(),
  public.report_payment_figures_core(date, date, uuid, uuid[], uuid[]),
  public.login_codes_verified(timestamptz),
  public.login_codes_usual(timestamptz),
  public.login_codes_note(boolean, text),
  public.login_codes_advice(),
  public.product_reviews_keep(),
  public.ist_hour(timestamptz)
  from public, anon, authenticated, service_role;

revoke execute on function
  public.promo_reaches(uuid[], text[], text[], boolean, integer, uuid, uuid, text, uuid),
  public.coupon_public(public.coupons),
  public.coupon_usable(public.coupons, uuid, uuid, text)
  from public, anon, authenticated;

revoke execute on function
  public.admin_stock_levels(uuid, text, boolean, integer),
  public.admin_set_stock_level(uuid, uuid, integer),
  public.admin_update_stock_level_settings(jsonb),
  public.admin_refresh_stock_levels(uuid),
  public.console_alerts_open(uuid),
  public.console_alert_seen(uuid),
  public.customer_coupons(uuid, text),
  public.coupon_by_code(text, uuid, text),
  public.admin_delete_coupon(uuid),
  public.admin_payment_settings(),
  public.admin_update_payment_settings(jsonb),
  public.admin_payment_figures(date, date, uuid),
  public.admin_stock_line_costs(uuid[]),
  public.admin_update_wallet_credit_settings(bigint, bigint),
  public.admin_wallet_lookup(text),
  public.admin_credit_wallet(uuid, bigint, text, boolean),
  public.admin_login_codes(integer),
  public.admin_update_login_code_settings(jsonb),
  public.admin_update_missing_item_rules(integer, integer)
  from public, anon, service_role;
grant execute on function
  public.admin_stock_levels(uuid, text, boolean, integer),
  public.admin_set_stock_level(uuid, uuid, integer),
  public.admin_update_stock_level_settings(jsonb),
  public.admin_refresh_stock_levels(uuid),
  public.console_alerts_open(uuid),
  public.console_alert_seen(uuid),
  public.customer_coupons(uuid, text),
  public.coupon_by_code(text, uuid, text),
  public.admin_delete_coupon(uuid),
  public.admin_payment_settings(),
  public.admin_update_payment_settings(jsonb),
  public.admin_payment_figures(date, date, uuid),
  public.admin_stock_line_costs(uuid[]),
  public.admin_update_wallet_credit_settings(bigint, bigint),
  public.admin_wallet_lookup(text),
  public.admin_credit_wallet(uuid, bigint, text, boolean),
  public.admin_login_codes(integer),
  public.admin_update_login_code_settings(jsonb),
  public.admin_update_missing_item_rules(integer, integer)
  to authenticated;

-- Open without a login (reviewed in no-login.sql): the home page's banners and the public reviews.
revoke execute on function public.customer_banners(uuid, text), public.product_reviews_public(uuid, integer) from public;
grant execute on function public.customer_banners(uuid, text), public.product_reviews_public(uuid, integer) to anon, authenticated;

-- Work out the levels once now (the nightly job keeps them fresh).
select public.refresh_stock_levels(null);
