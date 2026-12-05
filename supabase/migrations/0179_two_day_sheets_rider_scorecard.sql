-- 0179: two printed sheets for the 2-day plan and a rider scorecard with an online log (opsreports build;
-- next-level review points 142 and 143, scheduled 5 Dec 2026). Fixed rules and plain figures; nothing here is AI.
--
-- 1. Settings (ops_report_rules; Console > Settings > Orders and delivery > "2-day bags and the rider report", also
--    on Riders > Delivery rules; settings log 'ops_report_rules'): how many kilograms a bag holds (the bag count
--    on the 2-day bag labels) and how near a rider must come to the store for "reached the store" (100 m to start).
--
-- 2. Point 142, Ops > 2-day plan, once a slot's plan is made: public.staff_two_day_sheets gives the three print
--    sheets from the live plan: one pick list per slot (every item added up across the plan's orders, sorted by
--    shelf), one bag label per bag of each order (order number, route and rider, stop number, "bag 1 of 2"; never a
--    phone number or an address) and a load sheet per route in reverse stop order (last stop loaded first), with
--    the checks a person needs before loading: the slot's orders on no route (no bag label), orders on the plan
--    that are cancelled or moved to another slot (left off every sheet), and routes whose arrival times do not
--    follow the stop order. Store staff of the godown and admins, as the plan itself. Nothing changes for
--    customers, riders or money.
--
-- 3. Point 143, a rider scorecard and an online log (admins only; plain figures; never blocks, fines or ranks a
--    rider; riders do not see it):
--    - rider_online_log: each online/offline switch (today only the current state is kept in rider_locations),
--      written by a trigger on rider_locations only when is_online changes. It starts with the riders online now.
--    - rider_store_arrivals: "reached the store", noted by the server when the location the rider app already sends
--      (rider_update_location) comes within the set distance of the store of an order the rider holds and has not
--      picked up yet. Leaving again (beyond twice the distance) before the pickup clears it, so a later return
--      counts afresh. One cheap indexed look-up per location update, only for riders holding such an order
--      (orders_rider_to_pickup_idx). It never changes an order: the "Picked up from store" tap stays and stays
--      required; the mark is only for the report.
--    - public.report_rider_scorecard_core / admin_rider_scorecard: per rider for a chosen India week: offers sent
--      and missed (rider_offers; an offer past its time still waiting for the sweep counts as missed), minutes
--      waiting at the store ("Picked up" tap minus "reached the store", for the week's deliveries), deliveries, on
--      time, average rating, and the deliveries picked up without the rider's tap (a check). Riders by name.
--    - public.report_online_log_core / admin_online_log: per dark store, one India day hour by hour: riders online
--      (any time in the hour, and on average) against the orders that came in.
--    Both cores take Console 2's lists (p_exclude, p_only): rows that follow an order pass them. Riders online
--    belong to no order, so the online counts show with or without lists.
--
-- New: tables ops_report_rules, rider_online_log, rider_store_arrivals; index orders_rider_to_pickup_idx;
-- functions core.ops_report_rules, core.note_store_reached, core.rider_online_log_switch (trigger),
-- public.admin_ops_report_rules, public.admin_set_ops_report_rules, public.staff_two_day_sheets,
-- public.report_rider_scorecard_core, public.admin_rider_scorecard, public.report_online_log_core,
-- public.admin_online_log; triggers rider_online_log_insert and rider_online_log_update on rider_locations,
-- log_setting_change on ops_report_rules.
-- Replaced here (latest definition in brackets): public.rider_update_location (0085), with the "reached the
-- store" check added after the position is written.
-- As in 0062: nothing here is callable without a login; the cores only by the database owner (Console 2).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.ops_report_rules (
  id boolean primary key default true check (id),
  -- Kilograms one carry bag holds: an order's bags = its weight / this, rounded up, at least 1 (2-day bag labels).
  bag_kg numeric(4, 1) not null default 8 check (bag_kg between 1 and 30),
  -- Metres from the store at which the server notes that a rider reached it (rider scorecard only).
  store_reach_m integer not null default 100 check (store_reach_m between 20 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.ops_report_rules (id) values (true);
alter table public.ops_report_rules enable row level security;  -- read through the functions below
revoke all on table public.ops_report_rules from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.ops_report_rules
  for each row execute function core.log_setting_change('ops_report_rules');
comment on table public.ops_report_rules is 'The 2-day bag labels'' kilograms per bag and the rider report''s "reached the store" distance (0179; Console > Settings > Orders and delivery).';

create or replace function core.ops_report_rules()
returns public.ops_report_rules language sql stable security definer set search_path = public as $$
  select r from public.ops_report_rules r where r.id;
$$;

create or replace function public.admin_ops_report_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(r) - 'id' - 'updated_by' || jsonb_build_object('updated_by_name', coalesce(p.full_name, p.phone))
            from public.ops_report_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- Only the values sent change; a value outside its range is refused (BAD_RULES).
create or replace function public.admin_set_ops_report_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.ops_report_rules%rowtype := core.ops_report_rules();
begin
  perform core.require_admin();
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end if;
  begin
    v.bag_kg := coalesce((p_rules->>'bag_kg')::numeric, v.bag_kg);
    v.store_reach_m := coalesce((p_rules->>'store_reach_m')::integer, v.store_reach_m);
    update public.ops_report_rules set bag_kg = v.bag_kg, store_reach_m = v.store_reach_m, updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_ops_report_rules();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Point 142: the 2-day plan's print sheets
-- ---------------------------------------------------------------------------------------------
-- The live plan of a slot as three sheets and their checks. The orders on the sheets are the plan's stops that are
-- still this slot's and not cancelled; the pick list adds up exactly their lines. Bag labels carry the order number,
-- the route and the rider's first name, the stop and the bag count: no phone number, no address.
create or replace function public.staff_two_day_sheets(p_store_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pl public.two_day_plans%rowtype;
  v_bag numeric := (core.ops_report_rules()).bag_kg;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into pl from public.two_day_plans where store_id = p_store_id and slot_start = p_slot_start and status <> 'superseded';
  if pl.id is null then
    raise exception 'PLAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (
    with rt as (
      -- Routes numbered as the plan page lists them (by the rider's name).
      select r.id, r.rider_id, r.vehicle_type, row_number() over (order by p.full_name, r.rider_id) as route_no,
             coalesce(nullif(split_part(trim(coalesce(p.full_name, '')), ' ', 1), ''), 'Rider') as rider
        from public.two_day_routes r join public.profiles p on p.id = r.rider_id
       where r.plan_id = pl.id
    ), st as (
      select s.order_id, s.seq, s.eta, s.kg, rt.route_no, rt.rider, rt.vehicle_type, rt.id as route_id, o.order_number, o.status,
             (o.store_id = pl.store_id and o.slot_start = pl.slot_start and o.status not in ('cancelled', 'refunded', 'pending_payment')) as live,
             case when o.status in ('cancelled', 'refunded', 'pending_payment') then 'cancelled'
                  when o.store_id <> pl.store_id or o.slot_start is distinct from pl.slot_start then 'other_slot' end as off_why
        from public.two_day_stops s join rt on rt.id = s.route_id join public.orders o on o.id = s.order_id
       where s.plan_id = pl.id
    ), live as (
      select st.*, greatest(1, ceil(core.order_weight_kg(st.order_id) / v_bag))::int as bags from st where st.live
    ), pick as (
      select i.product_id, max(i.name) as name, max(i.unit_label) as unit_label, sum(i.quantity)::int as quantity,
             count(distinct i.order_id)::int as orders
        from public.order_items i where i.order_id in (select order_id from live) and i.quantity > 0
       group by i.product_id
    ), pick_shelf as (
      select k.*, coalesce(inv.bin, binv.bin) as bin, ls.basin_product_id is not null as loose
        from pick k
        left join lateral public.loose_size_of(k.product_id) ls on true
        left join public.inventory inv on inv.store_id = pl.store_id and inv.product_id = k.product_id
        left join public.inventory binv on binv.store_id = pl.store_id and binv.product_id = ls.basin_product_id
    ), seqd as (
      select st.route_no, st.rider, st.seq, st.eta, lag(st.eta) over (partition by st.route_id order by st.seq) as prev_eta,
             lag(st.seq) over (partition by st.route_id order by st.seq) as prev_seq
        from st where st.live
    )
    select jsonb_build_object(
      'plan', jsonb_build_object('id', pl.id, 'status', pl.status, 'made_at', pl.made_at, 'depart_at', pl.depart_at),
      'store', (select jsonb_build_object('id', s.id, 'name', s.name) from public.stores s where s.id = pl.store_id),
      'slot_start', pl.slot_start, 'slot_end', pl.slot_end, 'bag_kg', v_bag,
      'orders', (select count(*) from live), 'bags', (select coalesce(sum(bags), 0) from live),
      'pick', coalesce((select jsonb_agg(jsonb_build_object('product_id', product_id, 'name', name, 'unit_label', unit_label, 'quantity', quantity,
                                                            'orders', orders, 'bin', bin, 'loose', loose)
                                         order by bin is null, bin, name, product_id) from pick_shelf), '[]'::jsonb),
      'pick_units', (select coalesce(sum(quantity), 0) from pick),
      'labels', coalesce((select jsonb_agg(jsonb_build_object('order_id', order_id, 'order_number', order_number, 'route_no', route_no, 'rider', rider,
                                                              'seq', seq, 'bags', bags)
                                           order by route_no, seq) from live), '[]'::jsonb),
      'load', coalesce((select jsonb_agg(jsonb_build_object('route_no', r.route_no, 'rider', r.rider, 'vehicle_type', r.vehicle_type,
                                                            'stops', (select coalesce(jsonb_agg(jsonb_build_object('seq', l.seq, 'order_id', l.order_id, 'order_number', l.order_number,
                                                                                                                   'bags', l.bags, 'kg', l.kg, 'eta', l.eta) order by l.seq desc), '[]'::jsonb)
                                                                        from live l where l.route_id = r.id))
                                         order by r.route_no) from rt r), '[]'::jsonb),
      'checks', jsonb_build_object(
        -- The slot's open orders on no route: no bag label and no place on a van.
        'no_route', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number) order by o.order_number)
                                from public.orders o
                               where o.store_id = pl.store_id and o.slot_start = pl.slot_start and o.status = any (core.two_day_open_statuses())
                                 and not exists (select 1 from public.two_day_stops s where s.plan_id = pl.id and s.order_id = o.id)), '[]'::jsonb),
        -- Orders on the plan that are cancelled or now in another slot: left off every sheet.
        'off_plan', coalesce((select jsonb_agg(jsonb_build_object('order_id', st.order_id, 'order_number', st.order_number, 'route_no', st.route_no,
                                                                  'rider', st.rider, 'seq', st.seq, 'why', st.off_why) order by st.route_no, st.seq)
                                from st where not st.live), '[]'::jsonb),
        -- A stop that arrives before the stop before it: the van would be loaded in the wrong order.
        'out_of_order', coalesce((select jsonb_agg(jsonb_build_object('route_no', route_no, 'rider', rider, 'seq', seq, 'prev_seq', prev_seq)
                                                   order by route_no, seq)
                                    from seqd where prev_eta is not null and eta < prev_eta), '[]'::jsonb))
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Point 143: the online log and "reached the store"
-- ---------------------------------------------------------------------------------------------
create table public.rider_online_log (
  id bigint generated always as identity primary key,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  online boolean not null,
  at timestamptz not null default now()
);
create index rider_online_log_rider_idx on public.rider_online_log (rider_id, at);
create index rider_online_log_at_idx on public.rider_online_log (at);
alter table public.rider_online_log enable row level security;  -- read through the reports below (admins)
revoke all on table public.rider_online_log from public, anon, authenticated, service_role;
comment on table public.rider_online_log is 'Each online/offline switch of a rider (0179), for Reports > Riders'' online log. Written only by the trigger on rider_locations.';

-- The log starts with the riders online now.
insert into public.rider_online_log (rider_id, online, at) select rider_id, true, now() from public.rider_locations where is_online;

create or replace function core.rider_online_log_switch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.rider_online_log (rider_id, online) values (new.rider_id, new.is_online);
  return null;
end;
$$;
-- Fires only when the switch itself changes: the location updates (lat, lng, heading) never reach it.
create trigger rider_online_log_insert after insert on public.rider_locations
  for each row when (new.is_online) execute function core.rider_online_log_switch();
create trigger rider_online_log_update after update of is_online on public.rider_locations
  for each row when (old.is_online is distinct from new.is_online) execute function core.rider_online_log_switch();

create table public.rider_store_arrivals (
  order_id uuid primary key references public.orders (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  reached_at timestamptz not null default now(),
  distance_m integer not null
);
create index rider_store_arrivals_rider_idx on public.rider_store_arrivals (rider_id, reached_at);
alter table public.rider_store_arrivals enable row level security;  -- read through the reports below (admins)
revoke all on table public.rider_store_arrivals from public, anon, authenticated, service_role;
comment on table public.rider_store_arrivals is '"Reached the store" (0179): when the rider''s location first came within ops_report_rules.store_reach_m of the order''s store before the pickup. For the rider scorecard only; it never changes the order.';

-- The orders a rider holds and has not picked up yet: the only rows the location update looks at.
create index orders_rider_to_pickup_idx on public.orders (rider_id) where status in ('placed', 'accepted', 'packing', 'ready');

-- "Reached the store": for each order the rider holds and has not picked up, a mark when the position is within the
-- set distance of its store (once; a different rider's earlier mark is replaced), cleared when the rider is beyond
-- twice the distance again before the pickup. Writes only at those moments; nothing else changes.
create or replace function core.note_store_reached(p_rider_id uuid, p_lat double precision, p_lng double precision)
returns void language sql security definer set search_path = public as $$
  with mine as (
    select o.id, o.store_id,
           extensions.st_distance(extensions.st_point(s.lng, s.lat)::extensions.geography, extensions.st_point(p_lng, p_lat)::extensions.geography) as d
      from public.orders o join public.stores s on s.id = o.store_id
     where o.rider_id = p_rider_id and o.status in ('placed', 'accepted', 'packing', 'ready')
  ), r as (
    select store_reach_m as m from public.ops_report_rules where id
  ), gone as (
    delete from public.rider_store_arrivals a using mine, r
     where a.order_id = mine.id and mine.d > 2 * r.m
    returning a.order_id
  )
  insert into public.rider_store_arrivals (order_id, rider_id, store_id, reached_at, distance_m)
  select mine.id, p_rider_id, mine.store_id, now(), round(mine.d)::int
    from mine, r
   where mine.d <= r.m
     and not exists (select 1 from public.rider_store_arrivals a where a.order_id = mine.id and a.rider_id = p_rider_id)
  on conflict (order_id) do update set rider_id = excluded.rider_id, store_id = excluded.store_id, reached_at = excluded.reached_at,
                                       distance_m = excluded.distance_m;
$$;

-- As 0085; then, when the position was written and is not a faked one, the "reached the store" check.
create or replace function public.rider_update_location(p_lat double precision, p_lng double precision, p_heading real default null,
                                                        p_mocked boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.rider_locations (rider_id, lat, lng, heading, mocked, mocked_at)
  values (auth.uid(), p_lat, p_lng, p_heading, coalesce(p_mocked, false), case when p_mocked then now() end)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now(),
                                       mocked = excluded.mocked, mocked_at = coalesce(excluded.mocked_at, rider_locations.mocked_at)
   where rider_locations.hold_until is null or rider_locations.hold_until < now();
  -- opsreports (0179): the rider scorecard's "reached the store". Only for riders holding an order not yet picked
  -- up (an indexed look-up that finds nothing for everyone else); never marks an order picked up.
  if found and not coalesce(p_mocked, false) and p_lat is not null and p_lng is not null then
    perform core.note_store_reached(auth.uid(), p_lat, p_lng);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Point 143: the reports
-- ---------------------------------------------------------------------------------------------
-- The rider scorecard of one India week (Monday to Sunday; any day of it may be given). Rows that follow an order
-- pass the lists. Riders by name: the report never ranks them.
create or replace function public.report_rider_scorecard_core(p_week date default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_monday date := (date_trunc('week', coalesce(p_week, core.ist_today())::timestamp))::date;
  v_from timestamptz := core.ist_day_start(v_monday);
  v_to timestamptz := core.ist_day_start(v_monday + 7);
begin
  return (
    with off as (
      select f.rider_id, count(*) as sent,
             -- Missed: the sweep marked it, or its time is up and the sweep has not come round yet.
             count(*) filter (where f.status = 'missed' or (f.status = 'offered' and f.expires_at <= now())) as missed
        from public.rider_offers f
       where f.offered_at >= v_from and f.offered_at < v_to and public.report_order_passes(f.order_id, p_exclude, p_only)
       group by f.rider_id
    ), d as (
      select o.id, o.order_number, o.rider_id, o.delivered_at, coalesce(o.promised_at, o.slot_end) as due,
             (select min(e.created_at) from public.order_events e
               where e.order_id = o.id and e.status = 'picked_up' and e.actor_id = o.rider_id) as tapped_at,
             (select a.reached_at from public.rider_store_arrivals a where a.order_id = o.id and a.rider_id = o.rider_id) as reached_at
        from public.orders o
       where o.status = 'delivered' and o.rider_id is not null and o.delivered_at >= v_from and o.delivered_at < v_to
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), dl as (
      select d.rider_id, count(*) as deliveries, count(*) filter (where d.due is not null) as timed,
             count(*) filter (where d.due is not null and d.delivered_at <= d.due) as on_time,
             -- Waiting at the store: the rider's "Picked up" tap minus "reached the store" (both needed, in that order).
             count(*) filter (where d.tapped_at is not null and d.reached_at is not null and d.reached_at <= d.tapped_at) as waits,
             sum(extract(epoch from d.tapped_at - d.reached_at) / 60) filter (where d.tapped_at is not null and d.reached_at is not null and d.reached_at <= d.tapped_at) as wait_min,
             coalesce(jsonb_agg(jsonb_build_object('order_id', d.id, 'order_number', d.order_number) order by d.delivered_at) filter (where d.tapped_at is null), '[]'::jsonb) as no_tap
        from d group by d.rider_id
    ), rt as (
      select r.rider_id, round(avg(r.stars), 2) as rating, count(*) as ratings
        from public.delivery_ratings r join d on d.id = r.order_id
       group by r.rider_id
    ), rw as (
      select ids.rider_id, coalesce(nullif(trim(p.full_name), ''), 'Rider ' || right(ids.rider_id::text, 4)) as name,
             coalesce(off.sent, 0) as offers_sent, coalesce(off.missed, 0) as offers_missed,
             coalesce(dl.deliveries, 0) as deliveries, coalesce(dl.timed, 0) as timed, coalesce(dl.on_time, 0) as on_time,
             coalesce(dl.waits, 0) as waits, round(dl.wait_min::numeric, 1) as wait_total_min,
             case when dl.waits > 0 then round((dl.wait_min / dl.waits)::numeric, 1) end as wait_avg_min,
             rt.rating, coalesce(rt.ratings, 0) as ratings, coalesce(dl.no_tap, '[]'::jsonb) as no_tap
        from (select rider_id from off union select rider_id from dl) ids
        left join public.profiles p on p.id = ids.rider_id
        left join off on off.rider_id = ids.rider_id
        left join dl on dl.rider_id = ids.rider_id
        left join rt on rt.rider_id = ids.rider_id
    )
    select jsonb_build_object(
      'week_start', v_monday, 'week_end', v_monday + 6, 'this_week', (date_trunc('week', core.ist_today()::timestamp))::date,
      'lists', p_exclude is not null or p_only is not null,
      'reach_m', (core.ops_report_rules()).store_reach_m,
      'riders', coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.rider_id) from rw x), '[]'::jsonb),
      'totals', (select jsonb_build_object('riders', count(*), 'offers_sent', coalesce(sum(offers_sent), 0), 'offers_missed', coalesce(sum(offers_missed), 0),
                                           'deliveries', coalesce(sum(deliveries), 0), 'timed', coalesce(sum(timed), 0), 'on_time', coalesce(sum(on_time), 0),
                                           'waits', coalesce(sum(waits), 0), 'wait_total_min', coalesce(sum(wait_total_min), 0),
                                           'no_tap', coalesce(sum(jsonb_array_length(no_tap)), 0))
                   from rw))
  );
end;
$$;

create or replace function public.admin_rider_scorecard(p_week date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_rider_scorecard_core(p_week, null, null);
end;
$$;

-- The online log of one dark store for one India day (today when none), hour by hour: the riders who could take
-- its orders (its own delivery riders, or RATION's shared riders) online at any time in the hour and on average
-- (minutes online / 60), against the orders that came in (not morning orders, which the system makes at night;
-- not checkouts still waiting for payment). Orders pass the lists; riders online belong to no order.
create or replace function public.report_online_log_core(p_day date default null, p_store_id uuid default null,
                                                         p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := coalesce(p_day, core.ist_today());
  v_from timestamptz := core.ist_day_start(v_day);
  v_to timestamptz := core.ist_day_start(v_day + 1);
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where kind = 'dark_store' and (p_store_id is null or id = p_store_id)
   order by name, id limit 1;
  if p_store_id is not null and v_store.id is null then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (
    with rd as (
      select p.id from public.profiles p
       where p.role = 'rider' and v_store.id is not null
         and (exists (select 1 from public.store_members m where m.user_id = p.id and m.store_id = v_store.id and m.role = 'delivery')
              or not exists (select 1 from public.store_members m where m.user_id = p.id and m.role = 'delivery'))
    ), sw as (
      select l.rider_id, l.online, l.at, l.id from public.rider_online_log l
       where l.rider_id in (select id from rd) and l.at >= v_from and l.at < v_to
      union all
      -- Each rider's state as the day began.
      select x.rider_id, x.online, v_from, 0 from (
        select distinct on (l.rider_id) l.rider_id, l.online from public.rider_online_log l
         where l.rider_id in (select id from rd) and l.at < v_from order by l.rider_id, l.at desc, l.id desc) x
    ), per as (
      select s.rider_id, s.at as f, least(coalesce(lead(s.at) over (partition by s.rider_id order by s.at, s.id), v_to), v_to, now()) as t, s.online
        from sw s
    ), hrs as (
      select h, v_from + make_interval(hours => h) as hs, v_from + make_interval(hours => h + 1) as he from generate_series(0, 23) h
    ), cell as (
      select hrs.h, hrs.hs,
             (select count(distinct per.rider_id) from per where per.online and per.f < hrs.he and per.t > hrs.hs) as riders,
             (select coalesce(sum(extract(epoch from least(per.t, hrs.he) - greatest(per.f, hrs.hs))), 0) / 3600.0
                from per where per.online and per.f < hrs.he and per.t > hrs.hs) as avg_online,
             (select count(*) from public.orders o
               where o.store_id = v_store.id and o.created_at >= hrs.hs and o.created_at < hrs.he
                 and o.channel is distinct from 'morning' and o.status <> 'pending_payment'
                 and public.report_order_passes(o.id, p_exclude, p_only)) as orders
        from hrs
    )
    select jsonb_build_object(
      'day', v_day, 'today', core.ist_today(),
      'lists', p_exclude is not null or p_only is not null,
      'store', case when v_store.id is null then null else jsonb_build_object('id', v_store.id, 'name', v_store.name, 'code', v_store.code) end,
      'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code) order by s.name, s.id)
                            from public.stores s where s.kind = 'dark_store'), '[]'::jsonb),
      'log_from', (select min(at) from public.rider_online_log),
      'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', c.h, 'starts', c.hs, 'future', c.hs > now(),
                                                            'riders', case when c.hs > now() then null else c.riders end,
                                                            'avg_online', case when c.hs > now() then null else round(c.avg_online::numeric, 1) end,
                                                            'orders', c.orders) order by c.h)
                           from cell c), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', coalesce(sum(c.orders), 0), 'riders', (select count(distinct rider_id) from per where online and t > f))
                   from cell c))
  );
end;
$$;

create or replace function public.admin_online_log(p_day date default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_online_log_core(p_day, p_store_id, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (as in 0062: nothing without a login; cores only for the database owner)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.ops_report_rules(), core.note_store_reached(uuid, double precision, double precision), core.rider_online_log_switch()
  from public, anon, authenticated, service_role;
revoke execute on function public.report_rider_scorecard_core(date, uuid[], uuid[]), public.report_online_log_core(date, uuid, uuid[], uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_ops_report_rules(), public.admin_set_ops_report_rules(jsonb), public.staff_two_day_sheets(uuid, timestamptz),
  public.admin_rider_scorecard(date), public.admin_online_log(date, uuid)
  from public, anon, service_role;
grant execute on function public.admin_ops_report_rules(), public.admin_set_ops_report_rules(jsonb), public.staff_two_day_sheets(uuid, timestamptz),
  public.admin_rider_scorecard(date), public.admin_online_log(date, uuid)
  to authenticated;
-- rider_update_location keeps its grants (0085): replaced in place with the same arguments.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_rider_scorecard_core(date, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_online_log_core(date, uuid, uuid[], uuid[]) from ai_service';
  end if;
end $$;
