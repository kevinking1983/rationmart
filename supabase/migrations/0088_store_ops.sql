-- 0088: store operations (owner's items of 23 Nov 2026, point 82 and the B2B shop items). Fixed rules
-- the team sets in the Console (allowed automation, CLAUDE.md); nothing here is AI.
--
-- 1. Check items before "Out for delivery" (point 82). After picking, the store's people check every
--    line of an order: branded items by their printed barcode (products.barcode, 0036; each size is
--    its own product, so its own barcode), loose, unbranded and no-barcode items by their item code
--    (products.item_code, 0031) or from a list of the order's items without a barcode. One scan per
--    unit, or one scan and the count typed. A code that matches no line is a wrong item (the screen
--    beeps); a line short of its count goes to the short-pick step (staff_short_pick, 0070, or for a
--    shop partner_item_unavailable below). Every scan is in order_check_log; codes typed by hand
--    (a damaged barcode) are listed for admins (admin_check_log). Cold lines also ask "packed in the
--    insulated bag?". The order cannot be picked up or go out for delivery until every line matches:
--    the three ways an order moves on (staff_advance_order, partner_advance_order,
--    rider_advance_order) refuse with ITEMS_NOT_CHECKED. Always for 10-minute and 2-day orders; a
--    B2B shop chooses it in its settings (stores.item_check, off to start). advance_order itself is
--    internal (no login can call it) and is not changed, so the owner's simulations and the database
--    tests that move orders directly are not held to the check.
-- 2. Cold chain (point 82). products.cold_chain: chilled (2 to 8 °C) or frozen (−18 °C), set in the
--    product form and the CSV import. Cold lines are picked last (packer_pick_list) and checked into
--    the insulated bag; order_cold() tells the rider ("cold items: insulated bag, deliver first"),
--    the customer ("contains frozen items: into the freezer soon") and the store. A packed (ready)
--    order with cold items waiting longer than store_ops_settings.cold_wait_min (15) opens an alert
--    (console_alerts 'cold_wait', for the store's staff and admins) that closes once it leaves. At
--    intake (staff_record_stock and receiving a purchase order) a cold item asks "arrived cold?";
--    refused stock does not enter (cold_intake_checks keeps every answer). The shelf guide (0079)
--    takes the item's field as the source of truth where it is set, over its guesses.
-- 3. 2-day orders at any hour (decided 23 Nov 2026). A godown closed by its hours still takes 2-day
--    orders (require_store_open, store_open_states, find_serving_location); each slot's cut-off and
--    capacity still apply (available_slots, orders_slot_fits), and the busy rule never applied to
--    godowns (0081). A godown closed now (by an admin) still refuses. Dark stores keep their hours.
-- 4. No silent straight-line backup for 2-day plans (decided 23 Nov 2026). A plan made without the
--    road-map engine (travel 'straight_line') is never released: core.two_day_release refuses it
--    (ROAD_MAP_OFF), the timed release skips it, and the planner (plan-two-day) no longer saves one;
--    it reports two_day_road_map_down instead, which opens an alert for the admins (console_alerts
--    'road_map': "Road map engine is off: plan not released"). The next plan made with the engine
--    closes it.
-- 5. 2-day slot view: admin_two_day_calendar, the coming days' slots per godown with their orders,
--    capacity used and riders rostered.
-- 6. Shops: opening hours edited by the shop (partner_update_shop), pause for 30 or 60 minutes or the
--    rest of the day (partner_pause_shop; reopens by itself), holidays (store_holidays: the shop is
--    closed for the day), and the "alert check" step (stores.alert_checked_at).
-- 7. B2B: an item marked unavailable after confirming (partner_item_unavailable), with the partial
--    refund of 0070; a refund paid on a ticket for named items of a B2B order (a proven complaint:
--    item problems need a photo, 0070) is charged back to the shop (shop_clawbacks), which an admin
--    can waive or mark settled.
--
-- Replaced here (latest definitions in brackets): staff_advance_order (0020), partner_advance_order
-- (0024), rider_advance_order (0073), packer_pick_list (0072), shelf_guide_core (0079),
-- staff_record_stock (0036, dropped and made again with p_arrived_cold), admin_receive_purchase_order
-- (0052), staff_import_products (0072), require_store_open (0066), store_open_states (0066),
-- find_serving_location (0066), stores_open_guard (0066), console_alerts_open (0087),
-- console_alert_seen (0087), core.two_day_release (0068), run_two_day_jobs (0068),
-- two_day_plan_save (0068), partner_update_shop (0028).
-- Tables altered: products (cold_chain), stores (item_check, paused_until, alert_checked_at,
-- alert_checked_by), console_alerts (kind and close_reason checks, two indexes).
-- New: order_item_checks, order_check_log, cold_intake_checks, store_ops_settings, store_holidays,
-- shop_clawbacks; trigger support_refunds_clawback; timed job ration-store-ops (every minute).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 0. Columns, settings and alerts
-- ---------------------------------------------------------------------------------------------
alter table public.products add column cold_chain text check (cold_chain in ('chilled', 'frozen'));

alter table public.stores
  add column item_check boolean not null default false,          -- B2B shops: check items before delivery
  add column paused_until timestamptz,                             -- a shop's pause or holiday: reopens then
  add column alert_checked_at timestamptz,
  add column alert_checked_by uuid references public.profiles (id) on delete set null;

create table public.store_ops_settings (
  id boolean primary key default true check (id),
  cold_wait_min integer not null default 15 check (cold_wait_min between 1 and 240),  -- a packed cold order waiting longer: alert
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.store_ops_settings (id) values (true);
alter table public.store_ops_settings enable row level security;  -- read through the functions below
revoke all on table public.store_ops_settings from public, anon, authenticated, service_role;

alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back'));
-- One open cold alert per order, one open road-map alert per godown.
create unique index console_alerts_open_cold on public.console_alerts ((details->>'order_id')) where kind = 'cold_wait' and closed_at is null;
create unique index console_alerts_open_road on public.console_alerts (store_id) where kind = 'road_map' and closed_at is null;
drop policy "console_alerts read" on public.console_alerts;
create policy "console_alerts read" on public.console_alerts for select
  using (public.is_admin() or (kind in ('low_stock', 'cold_wait') and public.is_location_staff(store_id)));

-- ---------------------------------------------------------------------------------------------
-- 1. Check items
-- ---------------------------------------------------------------------------------------------
create table public.order_item_checks (
  order_item_id uuid primary key references public.order_items (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  checked integer not null default 0 check (checked >= 0),
  cold_bag boolean,                       -- a cold line: packed in the insulated bag
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index order_item_checks_order_idx on public.order_item_checks (order_id);
alter table public.order_item_checks enable row level security;
revoke insert, update, delete on table public.order_item_checks from anon, authenticated;
create policy "order_item_checks read" on public.order_item_checks for select
  using (exists (select 1 from public.orders o where o.id = order_id and (public.is_location_staff(o.store_id) or public.is_store_member(o.store_id))));

create table public.order_check_log (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  order_item_id uuid references public.order_items (id) on delete set null,
  store_id uuid not null references public.stores (id) on delete cascade,
  how text not null check (how in ('scan', 'camera', 'typed', 'list', 'cold_bag', 'reset')),
  code text check (char_length(code) <= 64),
  quantity integer,
  outcome text not null check (outcome in ('matched', 'wrong_item', 'too_many', 'scan_barcode', 'set', 'cleared')),
  checked_by uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now()
);
create index order_check_log_order_idx on public.order_check_log (order_id, at);
create index order_check_log_typed_idx on public.order_check_log (at desc) where how = 'typed';
alter table public.order_check_log enable row level security;
revoke all on table public.order_check_log from anon, authenticated;
create policy "order_check_log admin read" on public.order_check_log for select using (public.is_admin());
grant select on table public.order_check_log to authenticated;

-- Must this order's items be checked? 10-minute and 2-day always; a B2B shop when it chose to.
create or replace function core.order_check_required(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when o.channel in ('ten_min', 'two_day') then true
              when o.channel = 'b2b' then coalesce(s.item_check, false)
              else false end
    from public.orders o join public.stores s on s.id = o.store_id
   where o.id = p_order_id;
$$;

-- Who checks: the location's staff (or an admin), or a shop's own people at a shop.
create or replace function core.can_check_items(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_location_staff(p_store_id)
      or (public.is_store_member(p_store_id) and exists (select 1 from public.stores where id = p_store_id and kind = 'retailer'));
$$;

-- The order's lines with what has been checked (lines taken out of the order are not checked).
create or replace function core.order_check_lines(p_order_id uuid)
returns table (order_item_id uuid, product_id uuid, name text, unit_label text, quantity integer, barcode text, item_code text,
               cold text, checked integer, cold_bag boolean, matched boolean)
language sql stable security definer set search_path = public as $$
  select i.id, i.product_id, i.name, i.unit_label, i.quantity, p.barcode, p.item_code, p.cold_chain,
         coalesce(c.checked, 0), c.cold_bag,
         coalesce(c.checked, 0) = i.quantity and (p.cold_chain is null or coalesce(c.cold_bag, false))
    from public.order_items i
    join public.products p on p.id = i.product_id
    left join public.order_item_checks c on c.order_item_id = i.id
   where i.order_id = p_order_id and i.quantity > 0
   order by p.cold_chain is not null, p.cold_chain, i.name, i.id;
$$;

create or replace function core.order_check_complete(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from core.order_check_lines(p_order_id) l where not l.matched);
$$;

-- Picking up or sending out an order whose items must be checked and are not: refused.
create or replace function core.require_items_checked(p_order_id uuid, p_status public.order_status)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_current public.order_status := (select status from public.orders where id = p_order_id);
begin
  if p_status in ('picked_up', 'out_for_delivery') or (p_status = 'delivered' and v_current not in ('picked_up', 'out_for_delivery')) then
    if core.order_check_required(p_order_id) and not core.order_check_complete(p_order_id) then
      raise exception 'ITEMS_NOT_CHECKED' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

-- What the Check items step shows: whether it is needed and done, and each line.
create or replace function public.order_check(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not core.can_check_items(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel,
    'required', core.order_check_required(o.id), 'complete', core.order_check_complete(o.id),
    'can_check', o.status in ('placed', 'accepted', 'packing', 'ready'),
    'lines', coalesce((select jsonb_agg(to_jsonb(l)) from core.order_check_lines(o.id) l), '[]'::jsonb));
end;
$$;

create or replace function core.check_log(p_order public.orders, p_item uuid, p_how text, p_code text, p_quantity integer, p_outcome text)
returns void language sql security definer set search_path = public as $$
  insert into public.order_check_log (order_id, order_item_id, store_id, how, code, quantity, outcome, checked_by)
  values (p_order.id, p_item, p_order.store_id, p_how, left(p_code, 64), p_quantity, p_outcome, auth.uid());
$$;

-- Counts units on a line: p_count null adds one unit (one scan per unit); a number sets the count
-- (one scan and the count typed). Returns the outcome; nothing is raised, so the log stays.
create or replace function core.check_count(p_order public.orders, p_line record, p_how text, p_code text, p_count integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_new integer;
begin
  v_new := case when p_count is null then p_line.checked + 1 else p_count end;
  if v_new > p_line.quantity or v_new < 0 then
    perform core.check_log(p_order, p_line.order_item_id, p_how, p_code, coalesce(p_count, 1), 'too_many');
    return jsonb_build_object('result', 'too_many', 'order_item_id', p_line.order_item_id, 'name', p_line.name, 'quantity', p_line.quantity, 'checked', p_line.checked);
  end if;
  insert into public.order_item_checks (order_item_id, order_id, checked, updated_by)
  values (p_line.order_item_id, p_order.id, v_new, auth.uid())
  on conflict (order_item_id) do update set checked = excluded.checked, updated_by = excluded.updated_by, updated_at = now();
  perform core.check_log(p_order, p_line.order_item_id, p_how, p_code, coalesce(p_count, 1), case when p_count is null then 'matched' else 'set' end);
  return jsonb_build_object('result', 'matched', 'order_item_id', p_line.order_item_id, 'name', p_line.name, 'quantity', p_line.quantity,
                            'checked', v_new, 'cold', p_line.cold);
end;
$$;

-- Loads the order for a check (locked), or refuses.
create or replace function core.check_order(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not core.can_check_items(o.store_id) or auth.uid() is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing', 'ready') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  return o;
end;
$$;

-- A scanned (scanner or camera) or typed code. Branded items answer to their barcode; items without
-- a barcode to their item code. p_how: scan | camera | typed.
create or replace function public.check_item_code(p_order_id uuid, p_code text, p_how text default 'scan', p_count integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order(p_order_id);
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  l record;
  v_other text;
  v_out jsonb;
begin
  if p_how not in ('scan', 'camera', 'typed') or v_code = '' or char_length(v_code) > 64 or (p_count is not null and p_count < 0) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- The first line this code belongs to that still needs units (else the first one at all).
  select * into l from core.order_check_lines(o.id) x
   where x.barcode = v_code or (x.barcode is null and upper(x.item_code) = v_code)
   order by x.checked >= x.quantity, x.name
   limit 1;
  if not found then
    if exists (select 1 from core.order_check_lines(o.id) x where x.barcode is not null and upper(x.item_code) = v_code) then
      perform core.check_log(o, null, p_how, v_code, p_count, 'scan_barcode');
      return jsonb_build_object('result', 'scan_barcode',
        'name', (select x.name from core.order_check_lines(o.id) x where upper(x.item_code) = v_code limit 1));
    end if;
    v_other := (select name || ' · ' || unit_label from public.products where barcode = v_code or upper(item_code) = v_code limit 1);
    perform core.check_log(o, null, p_how, v_code, p_count, 'wrong_item');
    return jsonb_build_object('result', 'wrong_item', 'name', v_other);
  end if;
  v_out := core.check_count(o, l, p_how, v_code, p_count);
  return v_out || jsonb_build_object('complete', core.order_check_complete(o.id));
end;
$$;

-- From the list of the order's items without a barcode (loose and unbranded items).
create or replace function public.check_item_pick(p_order_item_id uuid, p_count integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order((select order_id from public.order_items where id = p_order_item_id));
  l record;
begin
  select * into l from core.order_check_lines(o.id) x where x.order_item_id = p_order_item_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if l.barcode is not null then
    raise exception 'HAS_BARCODE' using errcode = 'P0001';
  end if;
  return core.check_count(o, l, 'list', l.item_code, p_count) || jsonb_build_object('complete', core.order_check_complete(o.id));
end;
$$;

-- A cold line: packed in the insulated bag (or not yet).
create or replace function public.check_item_cold_bag(p_order_item_id uuid, p_packed boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order((select order_id from public.order_items where id = p_order_item_id));
  l record;
begin
  select * into l from core.order_check_lines(o.id) x where x.order_item_id = p_order_item_id;
  if not found or l.cold is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into public.order_item_checks (order_item_id, order_id, cold_bag, updated_by)
  values (p_order_item_id, o.id, coalesce(p_packed, false), auth.uid())
  on conflict (order_item_id) do update set cold_bag = excluded.cold_bag, updated_by = excluded.updated_by, updated_at = now();
  perform core.check_log(o, p_order_item_id, 'cold_bag', null, null, case when coalesce(p_packed, false) then 'set' else 'cleared' end);
  return jsonb_build_object('result', 'matched', 'complete', core.order_check_complete(o.id));
end;
$$;

-- Start the check again (a line, or the whole order).
create or replace function public.check_items_reset(p_order_id uuid, p_order_item_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order(p_order_id);
begin
  delete from public.order_item_checks where order_id = o.id and (p_order_item_id is null or order_item_id = p_order_item_id);
  perform core.check_log(o, p_order_item_id, 'reset', null, null, 'cleared');
end;
$$;

-- Admins: the check log, hand-typed codes by default (a damaged barcode, or a code typed in).
create or replace function public.admin_check_log(p_days integer default 7, p_store_id uuid default null, p_typed_only boolean default true)
returns table (at timestamptz, order_id uuid, order_number text, store_code text, store_name text, item text, how text, code text,
               quantity integer, outcome text, checked_by_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select g.at, g.order_id, o.order_number, s.code, s.name, i.name, g.how, g.code, g.quantity, g.outcome, p.full_name
      from public.order_check_log g
      join public.orders o on o.id = g.order_id
      join public.stores s on s.id = g.store_id
      left join public.order_items i on i.id = g.order_item_id
      left join public.profiles p on p.id = g.checked_by
     where g.at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 366)))
       and (p_store_id is null or g.store_id = p_store_id)
       and (not coalesce(p_typed_only, true) or g.how = 'typed' or g.outcome = 'wrong_item')
     order by g.at desc
     limit 2000;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1b. The three ways an order moves on keep the check
-- ---------------------------------------------------------------------------------------------
-- As 0020, plus the check before picked up / out for delivery.
create or replace function public.staff_advance_order(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_admin() and public.order_status_step(p_status) is distinct from public.order_status_step(v_order.status) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform core.require_items_checked(p_order_id, p_status);
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

-- As 0024, plus the check (shops that chose it).
create or replace function public.partner_advance_order(p_order_id uuid, p_status public.order_status, p_collected_via text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not public.can_work_store(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  -- With RATION delivery, a RATION rider takes over once the order is ready.
  if v_store.delivery_mode = 'ration' and public.order_status_step(p_status) > public.order_status_step('ready') then
    raise exception 'RATION_DELIVERS' using errcode = 'P0001';
  end if;
  if public.order_status_step(p_status) is distinct from public.order_status_step(v_order.status) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform core.require_items_checked(p_order_id, p_status);
  if p_status = 'delivered' then
    perform public.record_collection(p_order_id, p_collected_via);
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), null);
end;
$$;

-- As 0073, plus the check: the rider cannot take an order the store has not checked.
create or replace function public.rider_advance_order(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current public.order_status;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select status into v_current from public.orders where id = p_order_id and rider_id = auth.uid() for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not ((v_current = 'ready' and p_status = 'picked_up')
       or (v_current = 'picked_up' and p_status = 'out_for_delivery')
       or (v_current = 'out_for_delivery' and p_status = 'delivered')) then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    -- The door rules (radius, code) apply to every delivery.
    perform public.rider_complete_delivery(p_order_id, null, p_note);
    return;
  end if;
  perform core.require_items_checked(p_order_id, p_status);
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Cold chain
-- ---------------------------------------------------------------------------------------------
-- The packer's list (as 0072): cold lines last, each with its cold kind.
create or replace function public.packer_pick_list(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_kind text;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_kind := (select kind from public.stores where id = o.store_id);
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'store_id', o.store_id, 'store_kind', v_kind,
    'substitution_pref', coalesce(o.substitution_pref, '{"mode": "call_me", "max_price_increase_pct": 10, "same_brand_only": false}'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_item_id', l.id, 'product_id', l.product_id, 'name', l.name, 'unit_label', l.unit_label, 'quantity', l.quantity,
               'item_code', l.item_code, 'barcode', l.barcode, 'bin', l.bin, 'in_stock', l.in_stock, 'reserved', l.reserved,
               'substitute_for', l.substitute_for, 'batches', l.batches,
               'weigh', case when l.basin_id is not null then 'Weigh ' || l.unit_label || ' from the basin' end,
               'cold', l.cold_chain)
             order by l.cold_chain is not null, l.cold_chain, l.bin is null, l.bin, l.name)
        from (select i.id, i.product_id, i.name, i.unit_label, i.quantity, i.substitute_for, p.item_code, p.barcode, p.cold_chain,
                     coalesce(inv.bin, binv.bin) as bin, ls.basin_product_id as basin_id,
                     coalesce(inv.quantity, 0) as in_stock, coalesce(inv.reserved, 0) as reserved,
                     coalesce((select jsonb_agg(jsonb_build_object('batch_id', b.id, 'batch_code', b.batch_code, 'expiry_date', b.expiry_date,
                                                                   'quantity_left', b.quantity_left, 'breaks_freshness', b.breaks)
                                                order by b.breaks, b.expiry_date nulls last, b.received_at, b.id)
                                 from (select sb.*, (f.days is not null and sb.expiry_date is not null and sb.expiry_date < current_date + f.days) as breaks
                                         from public.stock_batches sb
                                         left join lateral (select case when v_kind in ('dark_store', 'godown') then public.product_freshness_days(i.product_id) end as days) f on true
                                        where sb.store_id = o.store_id and sb.product_id = coalesce(ls.basin_product_id, i.product_id) and sb.status = 'active' and sb.quantity_left > 0
                                        order by breaks, sb.expiry_date nulls last, sb.received_at, sb.id
                                        limit 3) b), '[]'::jsonb) as batches
                from public.order_items i
                join public.products p on p.id = i.product_id
                left join lateral public.loose_size_of(i.product_id) ls on true
                left join public.inventory inv on inv.store_id = o.store_id and inv.product_id = i.product_id
                left join public.inventory binv on binv.store_id = o.store_id and binv.product_id = ls.basin_product_id
               where i.order_id = o.id and i.quantity > 0) l), '[]'::jsonb));
end;
$$;

-- The order's cold items, for the people of the order: its customer, its rider, the store's people,
-- support and admins. frozen / chilled: how many lines of each.
create or replace function public.order_cold(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not (o.user_id = auth.uid() or o.rider_id = auth.uid() or public.is_location_staff(o.store_id)
                       or public.is_store_member(o.store_id) or public.is_support()) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object(
             'frozen', count(*) filter (where p.cold_chain = 'frozen'),
             'chilled', count(*) filter (where p.cold_chain = 'chilled'),
             'items', coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'unit_label', i.unit_label, 'quantity', i.quantity, 'cold', p.cold_chain)
                                         order by p.cold_chain desc, i.name) filter (where p.cold_chain is not null), '[]'::jsonb))
      from public.order_items i join public.products p on p.id = i.product_id
     where i.order_id = o.id and i.quantity > 0);
end;
$$;

-- Every answer at intake for a cold item: arrived cold (entered) or not (refused, not entered).
create table public.cold_intake_checks (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity > 0),
  arrived_cold boolean not null,
  source text not null check (source in ('stock', 'purchase_order')),
  reference text,
  checked_by uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now()
);
create index cold_intake_checks_store_idx on public.cold_intake_checks (store_id, at desc);
alter table public.cold_intake_checks enable row level security;
revoke all on table public.cold_intake_checks from anon, authenticated;
create policy "cold_intake_checks read" on public.cold_intake_checks for select using (public.is_admin() or public.is_store_member(store_id));
grant select on table public.cold_intake_checks to authenticated;

-- Goods in and out (as 0036), and at intake a cold item asks "arrived cold?" (p_arrived_cold):
-- not answered, ARRIVED_COLD_ASK; no, the stock is refused (not entered) and the stock is returned
-- as it was.
drop function public.staff_record_stock(uuid, uuid, text, integer, text, text, bigint, boolean, text, date);
create function public.staff_record_stock(
  p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null, p_reference text default null,
  p_unit_cost bigint default null, p_force boolean default false, p_batch_code text default null, p_expiry date default null,
  p_arrived_cold boolean default null
) returns integer language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_after integer;
  v_cold text := (select cold_chain from public.products where id = p_product_id);
begin
  if not (public.is_admin() or (v_kind = 'retailer' and public.is_store_member(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_kind is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select owner_store_id from public.products where id = p_product_id) is distinct from null
     and (select owner_store_id from public.products where id = p_product_id) <> p_store_id then
    raise exception 'SHOP_ITEM' using errcode = 'P0001';
  end if;
  if p_kind = 'intake' and v_cold is not null then
    if p_arrived_cold is null then
      raise exception 'ARRIVED_COLD_ASK' using errcode = 'P0001';
    end if;
    insert into public.cold_intake_checks (store_id, product_id, quantity, arrived_cold, source, reference, checked_by)
    values (p_store_id, p_product_id, p_quantity, p_arrived_cold, 'stock', nullif(trim(p_reference), ''), auth.uid());
    if not p_arrived_cold then
      return coalesce((select quantity from public.inventory where store_id = p_store_id and product_id = p_product_id), 0);
    end if;
  end if;
  if p_kind = 'intake' then
    perform set_config('ration.batch_code', coalesce(nullif(trim(p_batch_code), ''), ''), true);
    perform set_config('ration.batch_expiry', coalesce(p_expiry::text, ''), true);
  end if;
  v_after := public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end, true);
  perform set_config('ration.batch_code', '', true);
  perform set_config('ration.batch_expiry', '', true);
  return v_after;
end;
$$;

-- Receiving a purchase order (as 0052): a cold line says whether it arrived cold (arrived_cold in
-- the line); refused units are rejected with a claim on the supplier.
create or replace function public.admin_receive_purchase_order(p_id uuid, p_lines jsonb, p_bill_reference text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.purchase_orders%rowtype;
  l record;
  v_line public.purchase_order_lines%rowtype;
  v_price bigint;
  v_last bigint;
  v_alerts jsonb := '[]'::jsonb;
  v_claimed integer := 0;
  v_ref text;
  v_lines jsonb := '[]'::jsonb;
  v_movement uuid;
  v_influx jsonb := '[]'::jsonb;
  v_cold text;
  v_warm boolean;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.purchase_orders where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status not in ('sent', 'partly_received') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  v_ref := v.po_number || coalesce(' · bill ' || nullif(trim(p_bill_reference), ''), '');
  for l in
    select e as raw, (e->>'line_id')::uuid as line_id, coalesce((e->>'received')::int, 0) as received, coalesce((e->>'rejected')::int, 0) as rejected,
           nullif(e->>'unit_price', '')::bigint as unit_price, nullif(trim(e->>'batch_code'), '') as batch_code, nullif(e->>'expiry', '')::date as expiry,
           (e->>'arrived_cold')::boolean as arrived_cold
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
  loop
    select * into v_line from public.purchase_order_lines where id = l.line_id and purchase_order_id = p_id for update;
    if not found or l.received < 0 or l.rejected < 0 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    -- Cold chain (0088): a cold item's delivery says whether it arrived cold; refused stock does not
    -- enter (it is rejected, with a claim on the supplier).
    v_warm := false;
    v_cold := (select cold_chain from public.products where id = v_line.product_id);
    if v_cold is not null and l.received > 0 then
      if l.arrived_cold is null then
        raise exception 'ARRIVED_COLD_ASK:%', (select name from public.products where id = v_line.product_id) using errcode = 'P0001';
      end if;
      insert into public.cold_intake_checks (store_id, product_id, quantity, arrived_cold, source, reference, checked_by)
      values (v.store_id, v_line.product_id, l.received, l.arrived_cold, 'purchase_order', v.po_number, auth.uid());
      if not l.arrived_cold then
        v_warm := true;
        l.rejected := l.rejected + l.received;
        l.received := 0;
        l.raw := l.raw || jsonb_build_object('received', 0, 'rejected', l.rejected, 'refused_warm', true);
      end if;
    end if;
    v_movement := null;
    if l.received = 0 and l.rejected = 0 then
      v_lines := v_lines || l.raw;
      continue;
    end if;
    v_price := coalesce(l.unit_price, v_line.unit_price);
    if l.received > 0 then
      perform set_config('ration.batch_code', coalesce(l.batch_code, ''), true);
      perform set_config('ration.batch_expiry', coalesce(l.expiry::text, ''), true);
      perform public.apply_stock_change(v.store_id, v_line.product_id, l.received, 'intake', v_ref, 'Purchase order received', v_price, true);
      perform set_config('ration.batch_code', '', true);
      perform set_config('ration.batch_expiry', '', true);
      select id into v_movement from public.stock_movements
       where store_id = v.store_id and product_id = v_line.product_id and kind = 'intake' and reference = v_ref
       order by created_at desc limit 1;
      v_influx := v_influx || jsonb_build_object('product_id', v_line.product_id, 'influx_id', (select influx_id from public.stock_movements where id = v_movement));
    end if;
    v_lines := v_lines || (l.raw || jsonb_strip_nulls(jsonb_build_object('movement_id', v_movement)));
    update public.purchase_order_lines
       set quantity_received = quantity_received + l.received, quantity_rejected = quantity_rejected + l.rejected, unit_price = coalesce(v_price, unit_price)
     where id = v_line.id;
    -- The supplier's price: remember it, and flag a move of more than 5 %.
    if v_price is not null then
      select last_price into v_last from public.supplier_products where supplier_id = v.supplier_id and product_id = v_line.product_id;
      insert into public.supplier_products (supplier_id, product_id, last_price, price_updated_at)
      values (v.supplier_id, v_line.product_id, v_price, now())
      on conflict (supplier_id, product_id) do update set last_price = excluded.last_price, price_updated_at = excluded.price_updated_at;
      if v_last is distinct from v_price then
        insert into public.supplier_price_history (supplier_id, product_id, unit_price, previous_price, purchase_order_id)
        values (v.supplier_id, v_line.product_id, v_price, v_last, p_id);
        if v_last is not null and abs(v_price - v_last) * 100 > v_last * 5 then
          v_alerts := v_alerts || jsonb_build_object('product_id', v_line.product_id, 'from', v_last, 'to', v_price);
        end if;
      end if;
    end if;
    if l.rejected > 0 then
      insert into public.supplier_claims (supplier_id, store_id, purchase_order_id, product_id, reason, quantity, amount, notes, created_by)
      values (v.supplier_id, v.store_id, p_id, v_line.product_id, 'rejected_delivery', l.rejected, coalesce(v_price, 0) * l.rejected,
              'Rejected at delivery of ' || v.po_number || case when v_warm then ' (arrived warm: cold chain)' else '' end, auth.uid());
      v_claimed := v_claimed + 1;
    end if;
  end loop;

  insert into public.purchase_receipts (purchase_order_id, received_by, bill_reference, days_late, lines, note)
  values (p_id, auth.uid(), nullif(trim(p_bill_reference), ''), case when v.expected_at is not null then current_date - v.expected_at end,
          v_lines, nullif(trim(p_note), ''));
  update public.purchase_orders
     set status = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                       then 'received' else 'partly_received' end,
         closed_at = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                          then now() end
   where id = p_id;
  return jsonb_build_object('status', (select status from public.purchase_orders where id = p_id), 'price_alerts', v_alerts, 'claims', v_claimed, 'influx', v_influx);
end;
$$;

-- The CSV import (as 0072) takes the barcode and the cold chain.
create or replace function public.staff_import_products(p_rows jsonb, p_store_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_row integer;
  v_cat_ids uuid[];
  v_missing text;
  v_brand_id uuid;
  v_brand text;
  v_product_id uuid;
  v_inserted boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_brands integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_slug text;
  v_base text;
  v_barcode text;
  v_cold text;
  i integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'BATCH_TOO_LARGE' using errcode = 'P0001';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce((r->>'row')::integer, 0);
    begin
      if coalesce(trim(r->>'name'), '') = '' or coalesce(trim(r->>'unit_label'), '') = '' or coalesce(trim(r->>'slug'), '') = '' then
        raise exception 'name, unit_label and slug are required';
      end if;
      if (r->>'price')::bigint <= 0 or (r->>'price')::bigint > (r->>'mrp')::bigint then
        raise exception 'price must be positive and not above MRP';
      end if;
      if nullif(trim(r->>'packed_by'), '') is not null and trim(r->>'packed_by') not in ('brand', 'supplier', 'we_pack') then
        raise exception 'packed_by must be brand, supplier or we_pack';
      end if;
      -- Barcode and cold chain (0088): an empty barcode keeps the one there; cold_chain left out keeps
      -- it, "none" clears it.
      v_barcode := nullif(regexp_replace(coalesce(r->>'barcode', ''), '\s', '', 'g'), '');
      if v_barcode is not null and v_barcode !~ '^[0-9]{8,14}$' then
        raise exception 'barcode must be 8 to 14 digits';
      end if;
      if v_barcode is not null and exists (select 1 from public.products where barcode = v_barcode and slug <> trim(r->>'slug')) then
        raise exception 'barcode % is already on another product', v_barcode;
      end if;
      v_cold := lower(nullif(trim(coalesce(r->>'cold_chain', '')), ''));
      if v_cold is not null and v_cold not in ('chilled', 'frozen', 'none') then
        raise exception 'cold_chain takes chilled, frozen or none';
      end if;

      select array_agg(c.id order by s.ord), string_agg(case when c.id is null then s.slug end, ', ')
        into v_cat_ids, v_missing
      from jsonb_array_elements_text(coalesce(r->'subcategories', '[]'::jsonb)) with ordinality as s(slug, ord)
      left join public.categories c on c.slug = s.slug;
      if v_missing is not null then
        raise exception 'unknown subcategory: %', v_missing;
      end if;
      if v_cat_ids is null or array_length(v_cat_ids, 1) is null then
        raise exception 'at least one subcategory is required';
      end if;

      v_brand := nullif(trim(r->>'brand'), '');
      v_brand_id := null;
      if v_brand is not null then
        select id into v_brand_id from public.brands where lower(name) = lower(v_brand);
        if v_brand_id is null then
          v_base := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
          v_slug := coalesce(nullif(v_base, ''), 'brand');
          i := 2;
          while exists (select 1 from public.brands where slug = v_slug) loop
            v_slug := v_base || '-' || i;
            i := i + 1;
          end loop;
          insert into public.brands (name, slug) values (v_brand, v_slug) returning id into v_brand_id;
          v_brands := v_brands + 1;
        end if;
      end if;

      insert into public.products as p (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, orderable, image_credit, hsn_code,
                                        packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care, barcode, cold_chain)
      values (
        v_cat_ids[1], v_brand_id, trim(r->>'name'), trim(r->>'slug'), nullif(trim(r->>'description'), ''), trim(r->>'unit_label'),
        (r->>'mrp')::bigint, (r->>'price')::bigint, coalesce((r->>'tax_rate')::numeric, 0),
        case when nullif(trim(r->>'image_url'), '') is null then '{}'::text[] else array[trim(r->>'image_url')] end,
        coalesce(array(select jsonb_array_elements_text(r->'tags')), '{}'::text[]),
        (r->>'is_veg')::boolean, coalesce((r->>'is_active')::boolean, true), coalesce((r->>'orderable')::boolean, true),
        nullif(trim(r->>'image_credit'), ''), nullif(trim(r->>'hsn_code'), ''),
        nullif(trim(r->>'packed_by'), ''), nullif(trim(r->>'manufacturer'), ''), nullif(trim(r->>'manufacturer_address'), ''),
        nullif(trim(r->>'country_of_origin'), ''), nullif(trim(r->>'best_before'), ''), nullif(trim(r->>'customer_care'), ''),
        v_barcode, nullif(v_cold, 'none')
      )
      on conflict (slug) do update set
        category_id = excluded.category_id, brand_id = excluded.brand_id, name = excluded.name, description = excluded.description,
        unit_label = excluded.unit_label, mrp = excluded.mrp, price = excluded.price, tax_rate = excluded.tax_rate,
        images = case when excluded.images = '{}'::text[] then p.images else excluded.images end,
        image_credit = case when excluded.images = '{}'::text[] then p.image_credit else excluded.image_credit end,
        hsn_code = coalesce(excluded.hsn_code, p.hsn_code), tags = excluded.tags, is_veg = excluded.is_veg, is_active = excluded.is_active, orderable = excluded.orderable,
        packed_by = coalesce(excluded.packed_by, p.packed_by), manufacturer = coalesce(excluded.manufacturer, p.manufacturer),
        manufacturer_address = coalesce(excluded.manufacturer_address, p.manufacturer_address),
        country_of_origin = coalesce(excluded.country_of_origin, p.country_of_origin), best_before = coalesce(excluded.best_before, p.best_before),
        customer_care = coalesce(excluded.customer_care, p.customer_care),
        barcode = coalesce(excluded.barcode, p.barcode),
        cold_chain = case when v_cold is null then p.cold_chain else excluded.cold_chain end, updated_at = now()
      returning id, (xmax = 0) into v_product_id, v_inserted;

      delete from public.product_categories where product_id = v_product_id and not (category_id = any (v_cat_ids));
      insert into public.product_categories (product_id, category_id, sort_order)
      select v_product_id, c, coalesce((select max(sort_order) from public.product_categories where category_id = c), 0) + 1
      from unnest(v_cat_ids) as c
      on conflict do nothing;

      if p_store_id is not null and r ? 'stock' and jsonb_typeof(r->'stock') = 'number' then
        if (r->>'stock')::integer < 0 then raise exception 'stock cannot be negative'; end if;
        insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_product_id, (r->>'stock')::integer)
        on conflict (store_id, product_id) do update set quantity = excluded.quantity, updated_at = now();
      end if;

      if v_inserted then v_created := v_created + 1; else v_updated := v_updated + 1; end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', v_row, 'message', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'brands_created', v_brands, 'errors', v_errors);
end;
$$;

-- The shelf guide's method (as 0079): the item's Cold chain field, where set, over the guesses and
-- the admin's word.
create or replace function public.shelf_guide_core(p_store_id uuid, p_at timestamptz default now())
returns table (item_key uuid, group_id uuid, product_ids uuid[], name text, sizes text[], category text, list text,
               cold text, heavy boolean, rank integer, score numeric, reasons jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  s public.shelf_guide_settings%rowtype;
  b record;
  v_since timestamptz;
  v_src uuid[];
  v_nsrc integer;
begin
  select * into s from public.shelf_guide_settings;
  select * into b from public.shelf_guide_basis(p_store_id, p_at);
  v_since := p_at - make_interval(days => 7 * s.weeks);
  v_src := case when b.basis = 'average' then b.average_from else array[p_store_id] end;
  v_nsrc := greatest(cardinality(v_src), 1);
  return query
  with listed as (
    select p.id as product_id, p.name as pname, p.cold_chain, p.unit_label, p.size_sort, p.size_amount, p.size_unit, c.slug as cat_slug, c.name as cat_name,
           case when g.status = 'ok' then g.id end as gid, case when g.status = 'ok' then g.name end as gname,
           coalesce(case when g.status = 'ok' then g.id end, p.id) as k
      from public.inventory i
      join public.products p on p.id = i.product_id
      join public.categories c on c.id = p.category_id
      left join public.product_groups g on g.id = p.group_id
     where i.store_id = p_store_id and i.listed and p.is_active and not p.is_basin
  ), items as (
    select l.k, case when bool_or(l.gid is not null) then l.k end as gid,
           coalesce(min(l.gname), min(l.pname)) as iname,
           array_agg(l.product_id order by l.size_sort, l.unit_label, l.product_id) as pids,
           array_agg(l.unit_label order by l.size_sort, l.unit_label, l.product_id) as isizes,
           min(l.cat_name) as icat,
           max(public.shelf_weight_grams(l.unit_label, l.size_amount, l.size_unit)) as weight_g,
           max(public.shelf_cold_guess(l.pname, l.cat_slug)) as cold_guess,  -- 'frozen' sorts after 'chilled'
           max(l.cold_chain) as cold_product                                 -- the item's Cold chain field (0088), where set
      from listed l group by l.k
  ), olines as (
    select o.id as order_id, oi.product_id, oi.quantity, coalesce(case when g.status = 'ok' then g.id end, p.id) as k
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      left join public.product_groups g on g.id = p.group_id
     where o.store_id = any(v_src) and o.created_at >= v_since and o.created_at < p_at and public.shelf_order_counts(o.status)
  ), trips as (
    select distinct ol.order_id, ol.k from olines ol
  ), picks as (
    select t.k, count(*) as n from trips t group by t.k
  ), by_size as (
    select l.k, jsonb_agg(jsonb_build_object('size', l.unit_label, 'picks', x.n) order by l.size_sort, l.unit_label) as j
      from listed l
      join (select ol.product_id, count(distinct ol.order_id) as n from olines ol group by ol.product_id) x on x.product_id = l.product_id
     group by l.k
  ), units as (
    select ol.k, sum(ol.quantity) as u from olines ol group by ol.k
  ), fc as (
    select l.k, sum(f.next_7) as next_7
      from listed l join public.demand_forecasts f on f.store_id = p_store_id and f.product_id = l.product_id
     where f.made_at > p_at - interval '8 days'
     group by l.k
  ), pairs as (
    select a.k, bb.k as other, count(*) as n
      from trips a join trips bb on bb.order_id = a.order_id and bb.k <> a.k
     where a.k in (select it.k from items it) and bb.k in (select it.k from items it)
     group by a.k, bb.k
  ), top_pairs as (
    select pr.k, pr.other, pr.n, row_number() over (partition by pr.k order by pr.n desc, pr.other) as rn from pairs pr
  ), scored as (
    select it.*, coalesce(pk.n, 0) as picks,
           round(coalesce(pk.n, 0)::numeric / s.weeks / v_nsrc, 2) as per_week,
           ov.cold as cold_set,
           case when it.cold_product is not null then it.cold_product
                when ov.cold = 'none' then null when ov.cold is not null then ov.cold else it.cold_guess end as icold,
           coalesce(it.weight_g, 0) >= s.heavy_grams as iheavy,
           fc.next_7,
           case when b.basis = 'own' and fc.next_7 is not null and coalesce(un.u, 0) > 0
                then greatest(0.5, least(2.0, fc.next_7 / (un.u::numeric / s.weeks))) end as factor
      from items it
      left join picks pk on pk.k = it.k
      left join units un on un.k = it.k
      left join fc on fc.k = it.k
      left join public.shelf_cold_items ov on ov.item_key = it.k
  ), ranked as (
    select sc.*, round(sc.per_week * coalesce(sc.factor, 1), 3) as iscore from scored sc
  ), pooled as (
    select r.*,
           row_number() over w_pool as irank,
           count(*) over (partition by r.icold is not null) as pool_n,
           coalesce(sum(r.iscore) over (w_pool rows between unbounded preceding and 1 preceding), 0) as before,
           sum(r.iscore) over (partition by r.icold is not null) as total
      from ranked r
    window w_pool as (partition by r.icold is not null order by r.iscore desc, r.iname, r.k)
  ), based as (
    select po.*,
           case when po.icold is not null then 'fridge'
                when po.iscore <= 0 or po.total <= 0 then 'far'
                when po.before / po.total < s.easy_share then 'easy'
                when po.before / po.total < s.easy_share + s.middle_share then 'middle'
                else 'far' end as base_list
      from pooled po
  ), finished as (
    select bs.*, tp.other as partner, tp.n as partner_n, pb.iname as partner_name,
           case when bs.base_list in ('middle', 'far') and bs.picks >= 3 and pb.base_list in ('easy', 'middle')
                     and array_position(array['easy', 'middle', 'far'], pb.base_list) < array_position(array['easy', 'middle', 'far'], bs.base_list)
                     and tp.n::numeric / bs.picks >= s.together_share
                then case bs.base_list when 'far' then 'middle' else 'easy' end
                else bs.base_list end as ilist
      from based bs
      left join top_pairs tp on tp.k = bs.k and tp.rn = 1
      left join based pb on pb.k = tp.other
  )
  select f.k, f.gid, f.pids, f.iname, f.isizes, f.icat, f.ilist, f.icold, f.iheavy, f.irank::integer, f.iscore,
         jsonb_strip_nulls(jsonb_build_object(
           'basis', b.basis,
           'weeks', s.weeks,
           'picks', case when b.basis = 'average' then round(f.picks::numeric / v_nsrc, 1) else f.picks end,
           'per_week', f.per_week,
           'rank', f.irank, 'of', f.pool_n,
           'share_before', case when f.total > 0 then round(f.before / f.total, 3) end,
           'by_size', case when b.basis = 'own' and cardinality(f.pids) > 1 then (select bz.j from by_size bz where bz.k = f.k) end,
           'bought_with', (select jsonb_agg(jsonb_build_object('name', pi.iname, 'orders', tp2.n) order by tp2.rn)
                             from top_pairs tp2 join items pi on pi.k = tp2.other where tp2.k = f.k and tp2.rn <= 3),
           'forecast_next_7', round(f.next_7, 1),
           'forecast_change', case when f.factor is not null then round(f.factor - 1, 2) end,
           'peak', case when f.factor is not null and f.factor - 1 >= s.peak_rise then true end,
           'weight_g', f.weight_g,
           'heavy', f.iheavy,
           'cold', f.icold,
           'cold_set', case when f.cold_product is not null then 'product' when f.cold_set is not null then 'admin' when f.icold is not null then 'guess' end,
           'list_by_picks', f.base_list,
           'together', case when f.ilist <> f.base_list then jsonb_build_object('name', f.partner_name, 'orders', f.partner_n, 'of', f.picks) end))
    from finished f
   order by f.icold is not null, f.irank;
end;
$$;

-- Settings > Cold chain.
create or replace function public.admin_store_ops_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.store_ops_settings s where s.id);
end;
$$;

create or replace function public.admin_update_store_ops_settings(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.store_ops_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    select * into v from jsonb_populate_record((select s from public.store_ops_settings s where s.id), p_settings);
    update public.store_ops_settings set cold_wait_min = v.cold_wait_min, updated_at = now(), updated_by = auth.uid() where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return public.admin_store_ops_settings();
end;
$$;

-- Packed (ready) orders with cold items waiting longer than the setting: one alert each, closed once
-- the order moves on.
create or replace function core.run_cold_waits()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_min integer := coalesce((select cold_wait_min from public.store_ops_settings where id), 15);
  v_n integer;
begin
  update public.console_alerts a set closed_at = now(), close_reason = 'order_moved'
   where a.kind = 'cold_wait' and a.closed_at is null
     and not exists (select 1 from public.orders o where o.id = (a.details->>'order_id')::uuid and o.status = 'ready');
  insert into public.console_alerts (kind, store_id, details)
  select 'cold_wait', o.store_id,
         jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'since', x.since, 'minutes', v_min,
                            'cold', (select max(p.cold_chain) from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and i.quantity > 0))
    from public.orders o
    cross join lateral (select coalesce((select max(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'ready'), o.updated_at) as since) x
   where o.status = 'ready' and x.since < now() - make_interval(mins => v_min)
     and exists (select 1 from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and i.quantity > 0 and p.cold_chain is not null)
  on conflict ((details->>'order_id')) where kind = 'cold_wait' and closed_at is null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. 2-day orders at any hour
-- ---------------------------------------------------------------------------------------------
-- As 0066; a godown closed by its hours still takes orders (2-day orders are for a later slot), and a
-- shop's pause that has run out counts as over (the timed job reopens it within a minute).
create or replace function public.require_store_open(p_store_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_state text;
begin
  if coalesce(public.current_role()::text, '') = 'admin' or coalesce(current_setting('ration.any_hours', true), '') = 'on' then
    return;
  end if;
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    return;
  end if;
  v_state := public.store_state(v_store.is_open or (v_store.closed_by = 'shop' and coalesce(v_store.paused_until <= now(), false)),
                                v_store.closed_by, v_store.opens_at, v_store.closes_at);
  if v_state = 'closed_hours' and v_store.kind = 'godown' then
    return;
  end if;
  if v_state = 'closed_hours' then
    raise exception 'STORE_CLOSED_HOURS:%', to_char(v_store.opens_at, 'HH24:MI') using errcode = 'P0001';
  elsif v_state <> 'open' then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.require_store_open(uuid) from public, anon, authenticated, service_role;

-- As 0066; godowns are open whatever their hours (closed now still shows closed).
create or replace function public.store_open_states(p_ids uuid[])
returns table (id uuid, state text, opens_at time, closes_at time)
language sql stable as $$
  select s.id,
         case public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at)
           when 'open' then 'open' when 'closed_hours' then case when s.kind = 'godown' then 'open' else 'closed_hours' end else 'closed_now' end,
         s.opens_at, s.closes_at
    from public.stores s
   where s.id = any(p_ids);
$$;

-- As 0066; a godown closed by its hours counts as open.
create or replace function public.find_serving_location(p_kind text, p_lat double precision, p_lng double precision)
returns public.stores
language sql
stable
as $$
  select jsonb_populate_record(s, jsonb_build_object('is_open', x.state = 'open' and public.ordering_open()))
    from public.stores s
    cross join lateral (select case when s.kind = 'godown' and public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'closed_hours' then 'open'
                                    else public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) end as state) x
   where s.kind = p_kind and public.location_serves(s, p_lat, p_lng)
   order by x.state = 'open' desc,
            extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. No silent straight-line backup for 2-day plans
-- ---------------------------------------------------------------------------------------------
-- As 0068; a plan made without the road-map engine is never released.
create or replace function core.two_day_release(p_plan_id uuid, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s record;
  v_n integer := 0;
begin
  if (select travel from public.two_day_plans where id = p_plan_id) = 'straight_line' then
    raise exception 'ROAD_MAP_OFF' using errcode = 'P0001';
  end if;
  update public.two_day_plans set status = 'released', released_at = coalesce(released_at, now()), released_by = coalesce(released_by, p_actor)
   where id = p_plan_id and status in ('draft', 'released');
  if not found then
    raise exception 'PLAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  for s in
    select st.order_id, r.rider_id, o.status
      from public.two_day_stops st join public.two_day_routes r on r.id = st.route_id
      join public.orders o on o.id = st.order_id
     where st.plan_id = p_plan_id and o.status = any (core.two_day_open_statuses()) and o.status not in ('picked_up', 'out_for_delivery')
       and o.rider_id is distinct from r.rider_id
     order by r.rider_id, st.seq
  loop
    update public.orders set rider_id = s.rider_id where id = s.order_id;
    perform public.append_order_event(s.order_id, s.status,
      case when p_actor is null then 'Rider assigned from the 2-day plan (released automatically)' else 'Rider assigned from the 2-day plan' end, p_actor);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The planner could not reach the road-map engine (off, or down): the admins are alerted, once per
-- godown while it lasts. p_why: off | down.
create or replace function core.road_map_down(p_store_id uuid, p_slot_start timestamptz, p_why text)
returns void language sql security definer set search_path = public as $$
  insert into public.console_alerts as a (kind, store_id, details)
  values ('road_map', p_store_id, jsonb_build_object('why', case when p_why = 'down' then 'down' else 'off' end, 'slot_start', p_slot_start))
  on conflict (store_id) where kind = 'road_map' and closed_at is null
  do update set details = a.details || jsonb_build_object('why', excluded.details->>'why', 'slot_start', p_slot_start), updated_at = now();
$$;

create or replace function public.two_day_road_map_down(p_store_id uuid, p_slot_start timestamptz, p_why text default 'off')
returns void language sql security definer set search_path = public as $$
  select core.road_map_down(p_store_id, p_slot_start, p_why);
$$;

-- As 0068 (the planner's save); a plan made with the engine closes the godown's road-map alert.
create or replace function public.two_day_plan_save(p_store_id uuid, p_slot_start timestamptz, p_plan jsonb, p_actor uuid default null, p_moving boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := core.two_day_plan_save(p_store_id, p_slot_start, p_plan, p_actor, p_moving);
begin
  if p_plan->>'travel' = 'osrm' then
    update public.console_alerts set closed_at = now(), close_reason = 'road_map_back'
     where kind = 'road_map' and store_id = p_store_id and closed_at is null;
  end if;
  return v_id;
end;
$$;

-- As 0068: every 10 minutes the plans past their release time go to the riders, except a plan made
-- without the road map (it stays a draft and the admins are alerted); slots past their cut-off get
-- their plan made.
create or replace function public.run_two_day_jobs()
returns integer language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_n integer := 0;
begin
  for p in select id, travel, store_id, slot_start from public.two_day_plans where status = 'draft' and release_at <= now() and slot_end > now() order by release_at loop
    if p.travel = 'straight_line' then
      perform core.road_map_down(p.store_id, p.slot_start, 'off');
      continue;
    end if;
    perform core.two_day_release(p.id, null);
    v_n := v_n + 1;
  end loop;
  if exists (select 1 from public.two_day_due_slots()) then
    perform public.kick_two_day_planner();
  end if;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. 2-day slot view
-- ---------------------------------------------------------------------------------------------
-- The coming days' slots at a godown (from p_from, p_days days): capacity and use (drops, or
-- orders on the old rule), its orders, the riders rostered and the plan's state.
create or replace function public.admin_two_day_calendar(p_store_id uuid, p_from date default null, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date);
begin
  if not exists (select 1 from public.stores where id = p_store_id and kind = 'godown') then
    raise exception 'NOT_A_GODOWN' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_days is null or p_days < 1 or p_days > 31 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'store_id', p_store_id, 'from', v_from, 'days', p_days,
    'slots_from_roster', (select slots_from_roster from public.stores where id = p_store_id),
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', c.day, 'slot_start', c.slot_start, 'slot_end', c.slot_end, 'cutoff_at', c.cutoff_at,
               'capacity', c.capacity, 'used', c.used, 'booked', c.booked, 'offered', c.offered, 'reason', c.reason,
               'riders', c.riders, 'packers', c.packers,
               'rostered', coalesce((select jsonb_agg(jsonb_build_object('rider_id', sh.rider_id, 'name', p.full_name, 'vehicle_type', (core.rider_work(sh.rider_id)).vehicle_type) order by p.full_name)
                                       from public.rider_shifts sh join public.profiles p on p.id = sh.rider_id
                                      where sh.window_id = c.window_id and sh.day = c.day), '[]'::jsonb),
               'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'rider_id', o.rider_id) order by o.order_number)
                                     from public.orders o
                                    where o.store_id = p_store_id and o.slot_start = c.slot_start and o.status not in ('cancelled', 'refunded')), '[]'::jsonb),
               'plan', (select jsonb_build_object('id', pl.id, 'status', pl.status, 'travel', pl.travel, 'release_at', pl.release_at)
                          from public.two_day_plans pl where pl.store_id = p_store_id and pl.slot_start = c.slot_start and pl.status <> 'superseded'))
             order by c.slot_start)
        from core.slot_capacity(p_store_id, v_from, p_days) c), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Shops: hours, pauses, holidays, the alert check
-- ---------------------------------------------------------------------------------------------
create table public.store_holidays (
  store_id uuid not null references public.stores (id) on delete cascade,
  day date not null,
  note text check (char_length(note) <= 120),
  applied_at timestamptz,          -- when the shop was closed for it (once)
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (store_id, day)
);
alter table public.store_holidays enable row level security;
revoke insert, update, delete on table public.store_holidays from anon, authenticated;
create policy "store_holidays read" on public.store_holidays for select using (public.can_work_store(store_id));

-- As 0066; a shop's own pause or holiday closes it as the shop (ration.store_close = 'shop'), even
-- when an admin does it for the shop or the timed job closes it, so the shop can open it again.
create or replace function public.stores_open_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.current_role()::text;
  v_ration boolean := v_role is null or v_role = 'admin';
  v_admin_close boolean := coalesce(current_setting('ration.store_close', true), '') = 'admin';
  v_shop_close boolean := coalesce(current_setting('ration.store_close', true), '') = 'shop';
begin
  if tg_op = 'INSERT' then
    new.closed_by := case when new.is_open then null when v_ration then 'admin' else 'shop' end;
    new.closed_reason := case when new.is_open then null else nullif(current_setting('ration.store_reason', true), '') end;
    new.closed_note := case when new.is_open then null else nullif(current_setting('ration.store_note', true), '') end;
    new.closed_at := case when new.is_open then null else now() end;
    return new;
  end if;
  new.closed_by := old.closed_by;
  new.closed_reason := old.closed_reason;
  new.closed_note := old.closed_note;
  new.closed_at := old.closed_at;
  if new.is_open and not old.is_open then
    if old.closed_by is distinct from 'shop' and not v_ration then
      raise exception 'CLOSED_BY_RATION' using errcode = 'P0001';
    end if;
    new.closed_by := null;
    new.closed_reason := null;
    new.closed_note := null;
    new.closed_at := null;
    new.paused_until := null;
  elsif not new.is_open and (old.is_open or (v_admin_close and v_ration)) then
    new.closed_by := case when v_shop_close then 'shop' when v_ration then 'admin' else 'shop' end;
    new.closed_reason := nullif(current_setting('ration.store_reason', true), '');
    new.closed_note := nullif(current_setting('ration.store_note', true), '');
    new.closed_at := now();
  end if;
  -- A pause belongs to the shop's own closing only.
  if new.is_open or new.closed_by is distinct from 'shop' then
    new.paused_until := null;
  end if;
  return new;
end;
$$;

-- A shop's own location, for its owner and staff (or an admin in the Partner area).
create or replace function core.shop_for_partner(p_store_id uuid)
returns public.stores language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype;
begin
  select * into v from public.stores where id = p_store_id for update;
  if not found or v.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- As 0028; the shop also edits its opening hours (opens_at, closes_at, "HH:MM"; the same time twice
-- is open all day) and chooses the barcode check (item_check). Opening or closing by hand ends a pause.
create or replace function public.partner_update_shop(p_store_id uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_phone text;
  v_opens time;
  v_closes time;
begin
  select * into v_store from public.stores where id = p_store_id for update;
  if not found or v_store.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p_settings ?| array['order_mode', 'confirm_minutes', 'delivery_mode']) and not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = 'P0001';
  end if;
  if p_settings ? 'contact_phone' then
    v_phone := nullif(regexp_replace(coalesce(p_settings->>'contact_phone', ''), '\D', '', 'g'), '');
    if v_phone is not null and length(v_phone) = 10 then
      v_phone := '91' || v_phone;
    end if;
    if v_phone is not null and v_phone !~ '^91[6-9][0-9]{9}$' then
      raise exception 'INVALID_PHONE' using errcode = 'P0001';
    end if;
  end if;
  if (p_settings ? 'min_order_amount') and coalesce((p_settings->>'min_order_amount')::bigint, -1) < 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_settings ?| array['opens_at', 'closes_at'] then
    begin
      v_opens := coalesce(nullif(p_settings->>'opens_at', '')::time, v_store.opens_at);
      v_closes := coalesce(nullif(p_settings->>'closes_at', '')::time, v_store.closes_at);
    exception when others then
      raise exception 'BAD_HOURS' using errcode = 'P0001';
    end;
  end if;
  update public.stores set
    is_open = case when p_settings ? 'is_open' then coalesce((p_settings->>'is_open')::boolean, is_open) else is_open end,
    min_order_amount = case when p_settings ? 'min_order_amount' then (p_settings->>'min_order_amount')::bigint else min_order_amount end,
    contact_phone = case when p_settings ? 'contact_phone' then v_phone else contact_phone end,
    gstin = case when p_settings ? 'gstin' then nullif(upper(trim(p_settings->>'gstin')), '') else gstin end,
    order_mode = case when p_settings ? 'order_mode' then p_settings->>'order_mode' else order_mode end,
    confirm_minutes = case when p_settings ? 'confirm_minutes' then (p_settings->>'confirm_minutes')::integer else confirm_minutes end,
    delivery_mode = case when p_settings ? 'delivery_mode' then p_settings->>'delivery_mode' else delivery_mode end,
    opens_at = coalesce(v_opens, opens_at),
    closes_at = coalesce(v_closes, closes_at),
    item_check = case when p_settings ? 'item_check' then coalesce((p_settings->>'item_check')::boolean, item_check) else item_check end,
    paused_until = case when p_settings ? 'is_open' then null else paused_until end
  where id = p_store_id;
end;
$$;

-- Pause: 30 or 60 minutes, or the rest of the day (p_minutes null: until midnight, India time).
-- The shop reopens by itself then (the timed job), or earlier with partner_resume_shop.
create or replace function public.partner_pause_shop(p_store_id uuid, p_minutes integer default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype := core.shop_for_partner(p_store_id);
  v_until timestamptz;
begin
  if p_minutes is not null and p_minutes not in (30, 60) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not v.is_open and v.closed_by is distinct from 'shop' then
    raise exception 'CLOSED_BY_RATION' using errcode = 'P0001';
  end if;
  if not v.is_open and v.paused_until is null then
    raise exception 'ALREADY_CLOSED' using errcode = 'P0001';   -- closed by hand: open it, or keep it closed
  end if;
  v_until := case when p_minutes is null then (((now() at time zone 'Asia/Kolkata')::date + 1)::timestamp at time zone 'Asia/Kolkata')
                  else now() + make_interval(mins => p_minutes) end;
  perform set_config('ration.store_close', 'shop', true);
  perform set_config('ration.store_note', case when p_minutes is null then 'Paused for the rest of the day' else format('Paused for %s minutes', p_minutes) end, true);
  update public.stores set is_open = false where id = p_store_id and is_open;
  update public.stores set paused_until = v_until where id = p_store_id;
  perform set_config('ration.store_close', '', true);
  perform set_config('ration.store_note', '', true);
  return v_until;
end;
$$;

create or replace function public.partner_resume_shop(p_store_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype := core.shop_for_partner(p_store_id);
begin
  if v.is_open then
    return;
  end if;
  if v.closed_by is distinct from 'shop' then
    raise exception 'CLOSED_BY_RATION' using errcode = 'P0001';
  end if;
  update public.stores set is_open = true where id = p_store_id;
end;
$$;

-- Holidays: days the shop is closed (from the start of the day, India time; it opens again the next
-- day). Only days to come can be added or removed.
create or replace function public.partner_set_holiday(p_store_id uuid, p_day date, p_on boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype := core.shop_for_partner(p_store_id);
begin
  if p_day is null or p_day < (now() at time zone 'Asia/Kolkata')::date or p_day > (now() at time zone 'Asia/Kolkata')::date + 400 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(p_on, false) then
    insert into public.store_holidays (store_id, day, note, created_by) values (v.id, p_day, nullif(trim(p_note), ''), auth.uid())
    on conflict (store_id, day) do update set note = excluded.note;
  else
    delete from public.store_holidays where store_id = v.id and day = p_day;
  end if;
  -- A holiday today closes the shop now.
  perform core.run_shop_pauses();
end;
$$;

-- The alert check is done (a test sound played and the phone's battery settings looked at).
create or replace function public.partner_alert_check_done(p_store_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype := core.shop_for_partner(p_store_id);
begin
  update public.stores set alert_checked_at = now(), alert_checked_by = auth.uid() where id = v.id;
end;
$$;

-- The shop's pause, holidays to come, the check and the alert check.
create or replace function public.partner_shop_extras(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.stores%rowtype;
begin
  select * into v from public.stores where id = p_store_id;
  if not found or v.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'paused_until', v.paused_until, 'item_check', v.item_check, 'opens_at', v.opens_at, 'closes_at', v.closes_at,
    'alert_checked_at', v.alert_checked_at, 'alert_checked_by_name', (select full_name from public.profiles where id = v.alert_checked_by),
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'note', h.note) order by h.day)
                            from public.store_holidays h where h.store_id = v.id and h.day >= (now() at time zone 'Asia/Kolkata')::date), '[]'::jsonb));
end;
$$;

-- Every minute: pauses that ran out reopen their shop; a holiday that starts today closes it (once).
create or replace function core.run_shop_pauses()
returns integer language plpgsql security definer set search_path = public as $$
declare
  h record;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_n integer := 0;
begin
  for h in select s.id from public.stores s where s.kind = 'retailer' and not s.is_open and s.closed_by = 'shop' and s.paused_until <= now() loop
    update public.stores set is_open = true where id = h.id;
    v_n := v_n + 1;
  end loop;
  for h in
    select x.store_id, x.day, s.is_open from public.store_holidays x join public.stores s on s.id = x.store_id
     where x.day = v_today and x.applied_at is null
     for update of x
  loop
    update public.store_holidays set applied_at = now() where store_id = h.store_id and day = h.day;
    if h.is_open then
      perform set_config('ration.store_close', 'shop', true);
      perform set_config('ration.store_reason', 'other', true);
      perform set_config('ration.store_note', 'Holiday', true);
      update public.stores set is_open = false where id = h.store_id;
      update public.stores set paused_until = ((v_today + 1)::timestamp at time zone 'Asia/Kolkata') where id = h.store_id;
      perform set_config('ration.store_close', '', true);
      perform set_config('ration.store_reason', '', true);
      perform set_config('ration.store_note', '', true);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- The timed job (pg_cron, every minute): cold waits and shop pauses.
create or replace function public.run_store_ops_jobs()
returns integer language plpgsql security definer set search_path = public as $$
begin
  return core.run_cold_waits() + core.run_shop_pauses();
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_store_ops_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-store-ops', '* * * * *', 'select public.run_store_ops_jobs()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-store-ops', '* * * * *', 'select public.run_store_ops_jobs()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7. B2B: an item unavailable after confirming, and clawbacks
-- ---------------------------------------------------------------------------------------------
-- A shop finds fewer units of a confirmed order's line than ordered (p_found 0: none). As
-- staff_short_pick (0070): the line comes down, the hold on the rest is released, and a prepaid
-- order gets the difference back at once.
create or replace function public.partner_item_unavailable(p_order_item_id uuid, p_found integer default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_refunded bigint;
begin
  select * into i from public.order_items where id = p_order_item_id for update;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.channel <> 'b2b' or not public.can_work_store(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing') or i.quantity = 0 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_found is null or p_found < 0 or p_found >= i.quantity then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.order_items where order_id = o.id and id <> i.id and quantity > 0) and p_found = 0 then
    raise exception 'LAST_ITEM' using errcode = 'P0001';   -- nothing left: cancel the order instead
  end if;

  update public.inventory set reserved = greatest(0, reserved - (i.quantity - p_found)) where store_id = o.store_id and product_id = i.product_id;
  update public.order_items
     set original_quantity = coalesce(original_quantity, quantity),
         change = case when change = 'substitute' then change when p_found = 0 then 'removed' else 'reduced' end
   where id = i.id;
  perform public.set_line_amounts(i.id, p_found);
  perform public.order_totals_follow_lines(o.id);
  delete from public.order_item_checks where order_item_id = i.id;
  perform public.append_order_event(o.id, o.status,
    case when p_found = 0 then format('%s was not available at the shop: removed', i.name) else format('%s: only %s of %s available at the shop', i.name, p_found, i.quantity) end, auth.uid());
  v_refunded := public.refund_order_difference(o.id, 'short_pick', i.name);
  return jsonb_build_object('item_id', i.id, 'quantity', p_found, 'total', (select total from public.orders where id = o.id), 'refunded', v_refunded);
end;
$$;

-- A refund paid on a ticket for named items of a B2B order: the complaint is proven (item problems
-- need a photo, 0070), so the shop's goods are charged back to it, up to the items' value.
create table public.shop_clawbacks (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  order_number text not null,
  ticket_id uuid references public.support_tickets (id) on delete set null,
  support_refund_id uuid unique references public.support_refunds (id) on delete set null,
  amount bigint not null check (amount > 0),
  items jsonb not null default '[]',       -- [{name, unit_label, quantity}]
  status text not null default 'open' check (status in ('open', 'waived', 'settled')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index shop_clawbacks_store_idx on public.shop_clawbacks (store_id, created_at desc);
alter table public.shop_clawbacks enable row level security;
revoke insert, update, delete on table public.shop_clawbacks from anon, authenticated;
create policy "shop_clawbacks read" on public.shop_clawbacks for select using (public.can_work_store(store_id));

create or replace function public.support_refunds_clawback()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_value bigint;
  v_items jsonb;
begin
  if new.order_id is null or jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    return null;
  end if;
  select * into o from public.orders where id = new.order_id;
  if o.channel is distinct from 'b2b' or not exists (select 1 from public.stores where id = o.store_id and kind = 'retailer') then
    return null;
  end if;
  select coalesce(sum(i.unit_price * least((e->>'quantity')::int, greatest(i.quantity, coalesce(i.original_quantity, 0)))), 0),
         coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'unit_label', i.unit_label, 'quantity', (e->>'quantity')::int)), '[]'::jsonb)
    into v_value, v_items
    from jsonb_array_elements(new.items) e
    join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = o.id;
  if least(v_value, new.amount) <= 0 then
    return null;
  end if;
  insert into public.shop_clawbacks (store_id, order_id, order_number, ticket_id, support_refund_id, amount, items)
  values (o.store_id, o.id, o.order_number, new.ticket_id, new.id, least(v_value, new.amount), v_items);
  return null;
end;
$$;
create trigger support_refunds_clawback after insert on public.support_refunds for each row execute function public.support_refunds_clawback();

-- The shop's clawbacks (its own people), newest first.
create or replace function public.partner_clawbacks(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'order_id', c.order_id, 'order_number', c.order_number, 'amount', c.amount, 'items', c.items,
                                                        'status', c.status, 'note', c.note, 'created_at', c.created_at, 'decided_at', c.decided_at)
                                     order by c.created_at desc)
                     from public.shop_clawbacks c where c.store_id = p_store_id), '[]'::jsonb);
end;
$$;

-- Admins: every shop's clawbacks (or one status), and their decision.
create or replace function public.admin_clawbacks(p_status text default 'open')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'store_id', c.store_id, 'store_name', s.name, 'store_code', s.code,
                                                        'order_id', c.order_id, 'order_number', c.order_number, 'ticket_id', c.ticket_id,
                                                        'ticket_number', (select t.ticket_number from public.support_tickets t where t.id = c.ticket_id),
                                                        'amount', c.amount, 'items', c.items, 'status', c.status, 'note', c.note, 'created_at', c.created_at,
                                                        'decided_at', c.decided_at, 'decided_by_name', (select full_name from public.profiles where id = c.decided_by))
                                     order by c.created_at desc)
                     from public.shop_clawbacks c join public.stores s on s.id = c.store_id
                    where p_status is null or c.status = p_status), '[]'::jsonb);
end;
$$;

create or replace function public.admin_decide_clawback(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_status not in ('waived', 'settled', 'open') or (p_status = 'waived' and nullif(trim(p_note), '') is null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.shop_clawbacks
     set status = p_status, note = coalesce(nullif(trim(p_note), ''), note),
         decided_by = case when p_status = 'open' then null else auth.uid() end,
         decided_at = case when p_status = 'open' then null else now() end
   where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Console alerts (as 0087) with the cold waits (the store's staff and admins) and the road map
-- ---------------------------------------------------------------------------------------------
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
       and (v_admin or (a.kind in ('low_stock', 'cold_wait') and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;

-- Seen: a login-code or road-map alert closes; low stock and cold waits stay until the stock is back
-- or the order has left (marked seen).
create or replace function public.console_alert_seen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.console_alerts%rowtype;
begin
  select * into v from public.console_alerts where id = p_id and closed_at is null for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or (v.kind in ('low_stock', 'cold_wait') and public.current_role() = 'store_staff' and public.is_location_staff(v.store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.console_alerts
     set seen_by = auth.uid(), seen_at = now(),
         closed_at = case when kind in ('login_codes', 'road_map') then now() end,
         close_reason = case when kind in ('login_codes', 'road_map') then 'seen' end
   where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  core.order_check_required(uuid), core.can_check_items(uuid), core.order_check_lines(uuid), core.order_check_complete(uuid),
  core.require_items_checked(uuid, public.order_status), core.check_log(public.orders, uuid, text, text, integer, text),
  core.check_count(public.orders, record, text, text, integer), core.check_order(uuid), core.run_cold_waits(),
  core.road_map_down(uuid, timestamptz, text), core.shop_for_partner(uuid), core.run_shop_pauses()
  from public, anon, authenticated, service_role;
revoke execute on function public.support_refunds_clawback(), public.stores_open_guard() from public, anon, authenticated;
revoke execute on function public.run_store_ops_jobs(), public.schedule_store_ops_job() from public, anon, authenticated;
revoke execute on function public.two_day_road_map_down(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.two_day_road_map_down(uuid, timestamptz, text) to service_role;

revoke execute on function
  public.order_check(uuid), public.check_item_code(uuid, text, text, integer), public.check_item_pick(uuid, integer),
  public.check_item_cold_bag(uuid, boolean), public.check_items_reset(uuid, uuid), public.admin_check_log(integer, uuid, boolean),
  public.staff_advance_order(uuid, public.order_status, text), public.partner_advance_order(uuid, public.order_status, text),
  public.rider_advance_order(uuid, public.order_status, text), public.packer_pick_list(uuid), public.order_cold(uuid),
  public.staff_record_stock(uuid, uuid, text, integer, text, text, bigint, boolean, text, date, boolean),
  public.admin_receive_purchase_order(uuid, jsonb, text, text), public.staff_import_products(jsonb, uuid),
  public.admin_store_ops_settings(), public.admin_update_store_ops_settings(jsonb), public.admin_two_day_calendar(uuid, date, integer),
  public.partner_update_shop(uuid, jsonb), public.partner_pause_shop(uuid, integer), public.partner_resume_shop(uuid),
  public.partner_set_holiday(uuid, date, boolean, text), public.partner_alert_check_done(uuid), public.partner_shop_extras(uuid),
  public.partner_item_unavailable(uuid, integer), public.partner_clawbacks(uuid), public.admin_clawbacks(text),
  public.admin_decide_clawback(uuid, text, text), public.console_alerts_open(uuid), public.console_alert_seen(uuid)
  from public, anon, service_role;
grant execute on function
  public.order_check(uuid), public.check_item_code(uuid, text, text, integer), public.check_item_pick(uuid, integer),
  public.check_item_cold_bag(uuid, boolean), public.check_items_reset(uuid, uuid), public.admin_check_log(integer, uuid, boolean),
  public.staff_advance_order(uuid, public.order_status, text), public.partner_advance_order(uuid, public.order_status, text),
  public.rider_advance_order(uuid, public.order_status, text), public.packer_pick_list(uuid), public.order_cold(uuid),
  public.staff_record_stock(uuid, uuid, text, integer, text, text, bigint, boolean, text, date, boolean),
  public.admin_receive_purchase_order(uuid, jsonb, text, text), public.staff_import_products(jsonb, uuid),
  public.admin_store_ops_settings(), public.admin_update_store_ops_settings(jsonb), public.admin_two_day_calendar(uuid, date, integer),
  public.partner_update_shop(uuid, jsonb), public.partner_pause_shop(uuid, integer), public.partner_resume_shop(uuid),
  public.partner_set_holiday(uuid, date, boolean, text), public.partner_alert_check_done(uuid), public.partner_shop_extras(uuid),
  public.partner_item_unavailable(uuid, integer), public.partner_clawbacks(uuid), public.admin_clawbacks(text),
  public.admin_decide_clawback(uuid, text, text), public.console_alerts_open(uuid), public.console_alert_seen(uuid)
  to authenticated;
