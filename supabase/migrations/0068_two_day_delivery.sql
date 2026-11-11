-- 0068: 2-day delivery that follows the riders on duty.
--
-- 1. Rider types and limits. Each RATION rider does 10-minute deliveries, 2-day deliveries, or
--    both, on a bike, an auto or a van (rider_vehicles gets the columns; autos and vans do 2-day
--    and B2B work only). Per-trip weight and drops per 3-hour slot by vehicle are settings
--    (delivery_rules): bike 15 kg / 8 drops, auto 150 kg / 14, van 500 kg / 20. An item's weight
--    comes from its unit ("5 kg", "500 g", "1 L", "3 x 125 g"), else a fixed fallback; an order
--    over 8 kg counts as 2 drops, over 20 kg as 3 (settings).
-- 2. Roster. Per godown, per day and slot window, which riders work (rider_shifts). Admins copy a
--    week forward as the weekly pattern. Rostered riders get 2-day work even when offline.
-- 3. Slot capacity. available_slots keeps its columns (slot_start, slot_end, remaining) and adds
--    capacity and level. Capacity = min(drops of the rostered riders' vehicles, packers x orders
--    per hour x slot hours, the window's own cap) x the fill threshold (90%); bookings use drops
--    (bulky orders count more). A day's slots close at the cut-off (20:00 the day before). A slot
--    with nobody rostered is not offered. Customers see "Few left" (under 20% left) or "Full".
--    A godown with slots_from_roster off keeps the old rule (the window's cap, orders counted
--    one each): the development seed's godowns, which have no riders.
-- 4. The nightly plan's storage (two_day_plans, _routes, _stops), checked against the hard limits
--    whoever makes it (drops, weight and the slot window per rider), and its release to riders:
--    automatically at the release time (22:00) unless staff release it earlier. The planning
--    itself (areas, route order, arrival times, splitting) runs in the plan-two-day edge function,
--    which reads its input and saves through the functions here.
--
-- All of it is fixed rules the team sets in the Console (allowed automation, CLAUDE.md); no AI.

-- ---------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------
create table public.delivery_rules (
  id boolean primary key default true check (id),
  -- Per trip / per 3-hour slot, by vehicle.
  bike_max_kg numeric(6, 1) not null default 15 check (bike_max_kg > 0 and bike_max_kg <= 2000),
  auto_max_kg numeric(6, 1) not null default 150 check (auto_max_kg > 0 and auto_max_kg <= 2000),
  van_max_kg numeric(6, 1) not null default 500 check (van_max_kg > 0 and van_max_kg <= 2000),
  bike_drops integer not null default 8 check (bike_drops between 1 and 100),
  auto_drops integer not null default 14 check (auto_drops between 1 and 100),
  van_drops integer not null default 20 check (van_drops between 1 and 100),
  -- Bulky orders: over this weight an order counts as 2 drops, over the next as 3.
  bulky_two_kg numeric(6, 1) not null default 8 check (bulky_two_kg > 0),
  bulky_three_kg numeric(6, 1) not null default 20 check (bulky_three_kg > 0),
  -- An item whose unit gives no weight ("1 pc", "Pack of 3").
  item_fallback_kg numeric(5, 2) not null default 0.5 check (item_fallback_kg > 0 and item_fallback_kg <= 50),
  -- Packing: orders one packer packs in an hour.
  pack_orders_per_hour integer not null default 12 check (pack_orders_per_hour between 1 and 200),
  -- Booking: share of the capacity offered, "Few left" under this share, the cut-off.
  fill_pct integer not null default 90 check (fill_pct between 10 and 100),
  few_left_pct integer not null default 20 check (few_left_pct between 1 and 90),
  cutoff_time time not null default '20:00',
  -- Plan: released to riders at this time the day before, riders leave the godown this long
  -- before the slot starts, minutes at each stop, the area radius, and travel without OSRM.
  release_time time not null default '22:00',
  pickup_lead_min integer not null default 30 check (pickup_lead_min between 0 and 240),
  stop_min integer not null default 4 check (stop_min between 0 and 60),
  area_radius_m integer not null default 5000 check (area_radius_m between 200 and 50000),
  avg_speed_kmh numeric(4, 1) not null default 20 check (avg_speed_kmh between 5 and 80),
  road_factor numeric(3, 2) not null default 1.40 check (road_factor between 1 and 3),
  -- Riders doing both: no new 10-minute orders from this long before a 2-day pickup.
  conflict_min integer not null default 30 check (conflict_min between 0 and 240),
  -- 10-minute grouping (0071).
  group_on boolean not null default true,
  group_max integer not null default 3 check (group_max between 1 and 5),
  group_extra_min integer not null default 5 check (group_extra_min between 0 and 30),
  group_radius_m integer not null default 1500 check (group_radius_m between 100 and 10000),
  group_angle_deg integer not null default 45 check (group_angle_deg between 5 and 180),
  group_wait_min integer not null default 4 check (group_wait_min between 0 and 30),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (bulky_three_kg > bulky_two_kg),
  check (release_time > cutoff_time)
);
insert into public.delivery_rules (id) values (true);
alter table public.delivery_rules enable row level security;
revoke all on table public.delivery_rules from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 1. Rider types, vehicles and limits
-- ---------------------------------------------------------------------------------------------
-- vehicle stays who owns it (own or RATION's, for pay); vehicle_type is what it is.
alter table public.rider_vehicles
  alter column vehicle set default 'own',
  add column vehicle_type text not null default 'bike' check (vehicle_type in ('bike', 'auto', 'van')),
  add column ten_min boolean not null default true,
  add column two_day boolean not null default false,
  add constraint rider_vehicles_some_work check (ten_min or two_day),
  add constraint rider_vehicles_ten_min_bike check (not ten_min or vehicle_type = 'bike');

-- A rider's work: bike and 10-minute only unless an admin says otherwise.
create or replace function core.rider_work(p_rider_id uuid, out vehicle_type text, out ten_min boolean, out two_day boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(v.vehicle_type, 'bike'), coalesce(v.ten_min, true), coalesce(v.two_day, false)
    from (select 1) one left join public.rider_vehicles v on v.rider_id = p_rider_id;
$$;

create or replace function core.vehicle_max_kg(p_type text)
returns numeric language sql stable security definer set search_path = public as $$
  select case p_type when 'van' then r.van_max_kg when 'auto' then r.auto_max_kg else r.bike_max_kg end from public.delivery_rules r where r.id;
$$;

-- Drops a vehicle makes in a slot of p_hours (the setting is per 3 hours).
create or replace function core.vehicle_drops(p_type text, p_hours numeric default 3)
returns integer language sql stable security definer set search_path = public as $$
  select floor((case p_type when 'van' then r.van_drops when 'auto' then r.auto_drops else r.bike_drops end) * p_hours / 3.0)::integer
    from public.delivery_rules r where r.id;
$$;

-- Weight of one unit from its label, in kg (litres as kg); null when the label gives none.
-- "5 kg" 5, "500 g" 0.5, "1 L" 1, "500 ml" 0.5, "3 x 125 g" 0.375, "1.5kg" 1.5.
create or replace function public.unit_weight_kg(p_unit text)
returns numeric language plpgsql immutable as $$
declare
  m text[];
  v numeric;
begin
  m := regexp_match(lower(coalesce(p_unit, '')),
                    '^\s*(?:(\d+)\s*(?:x|×|\*)\s*)?(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|g|gm|gms|gram|grams|gr|l|ltr|ltrs|litre|litres|liter|liters|ml)(?![a-z])');
  if m is null then
    return null;
  end if;
  v := m[2]::numeric * coalesce(m[1]::numeric, 1);
  return round(case when m[3] in ('g', 'gm', 'gms', 'gram', 'grams', 'gr', 'ml') then v / 1000 else v end, 3);
end;
$$;
grant execute on function public.unit_weight_kg(text) to anon, authenticated, service_role;

create or replace function core.item_weight_kg(p_unit text)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(public.unit_weight_kg(p_unit), (select item_fallback_kg from public.delivery_rules where id));
$$;

create or replace function core.order_weight_kg(p_order_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(i.quantity * core.item_weight_kg(i.unit_label)), 2), 0) from public.order_items i where i.order_id = p_order_id;
$$;

-- How many drops a load of p_kg counts as (bulky orders count more).
create or replace function core.weight_drops(p_kg numeric)
returns integer language sql stable security definer set search_path = public as $$
  select case when p_kg > r.bulky_three_kg then 3 when p_kg > r.bulky_two_kg then 2 else 1 end from public.delivery_rules r where r.id;
$$;

create or replace function core.order_drops(p_order_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select core.weight_drops(core.order_weight_kg(p_order_id));
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Roster
-- ---------------------------------------------------------------------------------------------
alter table public.stores add column slots_from_roster boolean not null default true;

create table public.rider_shifts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  window_id uuid not null references public.delivery_slot_windows (id) on delete cascade,
  day date not null,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (window_id, day, rider_id)
);
create index rider_shifts_store_day_idx on public.rider_shifts (store_id, day);
create index rider_shifts_rider_day_idx on public.rider_shifts (rider_id, day);
alter table public.rider_shifts enable row level security;
revoke all on table public.rider_shifts from public, anon, authenticated, service_role;

-- A shift's times (India time).
create or replace function core.shift_times(p_window_id uuid, p_day date, out slot_start timestamptz, out slot_end timestamptz, out hours numeric)
language sql stable security definer set search_path = public as $$
  select ((p_day + w.start_time) at time zone 'Asia/Kolkata'), ((p_day + w.end_time) at time zone 'Asia/Kolkata'),
         round((extract(epoch from (w.end_time - w.start_time)) / 3600.0)::numeric, 2)
    from public.delivery_slot_windows w where w.id = p_window_id;
$$;

-- A rostered rider's limits in a slot: weight per trip and drops for the slot's length.
create or replace function core.rider_slot_limits(p_rider_id uuid, p_window_id uuid, out vehicle_type text, out max_kg numeric, out max_drops integer)
language sql stable security definer set search_path = public as $$
  select w.vehicle_type, core.vehicle_max_kg(w.vehicle_type), core.vehicle_drops(w.vehicle_type, (core.shift_times(p_window_id, current_date)).hours)
    from core.rider_work(p_rider_id) w;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Slot capacity
-- ---------------------------------------------------------------------------------------------
-- Every slot of a godown from p_from (default: the first bookable day) for p_days days (default
-- its slot_days), with how its capacity is made up and whether it can be booked now.
create or replace function core.slot_capacity(p_store_id uuid, p_from date default null, p_days integer default null)
returns table (window_id uuid, day date, slot_start timestamptz, slot_end timestamptz, cutoff_at timestamptz, from_roster boolean,
               riders integer, rider_drops integer, packers integer, pack_capacity integer, window_capacity integer,
               capacity integer, used integer, booked integer, offered boolean, reason text)
language sql stable security definer set search_path = public as $$
  with r as (select * from public.delivery_rules where id),
  s as (select * from public.stores where id = p_store_id and kind = 'godown'),
  first_day as (select coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date + s.slot_lead_days) as d, coalesce(p_days, s.slot_days) as n from s),
  slots as (
    select w.id as window_id, g::date as day,
           ((g::date + w.start_time) at time zone 'Asia/Kolkata') as slot_start,
           ((g::date + w.end_time) at time zone 'Asia/Kolkata') as slot_end,
           (((g::date - 1) + r.cutoff_time) at time zone 'Asia/Kolkata') as cutoff_at,
           w.capacity, extract(epoch from (w.end_time - w.start_time)) / 3600.0 as hours, s.slots_from_roster
      from s
      join public.delivery_slot_windows w on w.store_id = s.id and w.is_active
      cross join first_day f
      cross join generate_series(f.d, f.d + greatest(f.n, 1) - 1, interval '1 day') g
      cross join r
  ),
  crew as (
    select sh.window_id, sh.day, count(*)::int as riders,
           sum(core.vehicle_drops(wk.vehicle_type, sl.hours::numeric))::int as drops
      from slots sl
      join public.rider_shifts sh on sh.window_id = sl.window_id and sh.day = sl.day
      join public.profiles p on p.id = sh.rider_id and p.role = 'rider'
      cross join lateral core.rider_work(sh.rider_id) wk
     where wk.two_day
     group by sh.window_id, sh.day
  ),
  packers as (
    select count(*)::int as n from public.store_members m where m.store_id = p_store_id and m.role in ('owner', 'staff')
  ),
  booked as (
    select o.slot_start, count(*)::int as orders, sum(core.order_drops(o.id))::int as drops
      from public.orders o
     where o.store_id = p_store_id and o.slot_start is not null and o.status not in ('cancelled', 'refunded')
       and o.slot_start >= (select min(slot_start) from slots) and o.slot_start <= (select max(slot_start) from slots)
     group by o.slot_start
  ), x as (
    select sl.*, coalesce(c.riders, 0) as riders, coalesce(c.drops, 0) as rider_drops, pk.n as packers,
           floor(pk.n * r.pack_orders_per_hour * sl.hours)::int as pack_capacity,
           coalesce(b.orders, 0) as booked, coalesce(b.drops, 0) as booked_drops, r.fill_pct
      from slots sl cross join packers pk cross join r
      left join crew c on c.window_id = sl.window_id and c.day = sl.day
      left join booked b on b.slot_start = sl.slot_start
  ), y as (
    select x.*,
           case when x.slots_from_roster then floor(least(x.rider_drops, x.pack_capacity, x.capacity) * x.fill_pct / 100.0)::int else x.capacity end as cap,
           case when x.slots_from_roster then x.booked_drops else x.booked end as use
      from x
  )
  select y.window_id, y.day, y.slot_start, y.slot_end, y.cutoff_at, y.slots_from_roster, y.riders, y.rider_drops, y.packers, y.pack_capacity, y.capacity,
         y.cap, y.use, y.booked,
         y.slot_start > now() + interval '2 hours' and (not y.slots_from_roster or (y.riders > 0 and now() < y.cutoff_at)),
         case when y.slot_start <= now() + interval '2 hours' then 'started'
              when not y.slots_from_roster then case when y.use >= y.cap then 'full' end
              when y.riders = 0 then 'no_riders'
              when now() >= y.cutoff_at then 'closed'
              when y.pack_capacity = 0 then 'no_packers'
              when y.use >= y.cap then 'full' end
    from y
   order by y.slot_start;
$$;

-- Bookable slots, soonest first (website, app, Console orders, photo orders). The first three
-- columns are as before; capacity is in drops (orders, for a godown on the old rule) and level is
-- open, few_left (under few_left_pct left) or full.
drop function public.available_slots(uuid);
create function public.available_slots(p_store_id uuid)
returns table (slot_start timestamptz, slot_end timestamptz, remaining integer, capacity integer, level text)
language sql stable security definer set search_path = public as $$
  select c.slot_start, c.slot_end, greatest(0, c.capacity - c.used), c.capacity,
         case when c.capacity - c.used <= 0 then 'full'
              when (c.capacity - c.used) * 100 < c.capacity * r.few_left_pct then 'few_left'
              else 'open' end
    from core.slot_capacity(p_store_id) c cross join public.delivery_rules r
   where r.id and c.offered
   order by c.slot_start;
$$;
revoke execute on function public.available_slots(uuid) from public;
grant execute on function public.available_slots(uuid) to anon, authenticated, service_role;

-- Bookings check the slot's remaining drops before the items are known; this checks again once
-- they are (at commit): a bulky order that does not fit is refused (SLOT_FULL).
create or replace function public.orders_slot_fits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_cap integer;
  v_used integer;
begin
  if new.slot_start is null or new.channel <> 'two_day' or new.status in ('cancelled', 'refunded') then
    return null;
  end if;
  if not coalesce((select slots_from_roster from public.stores where id = new.store_id), false) then
    return null;
  end if;
  select c.capacity, c.used into v_cap, v_used
    from core.slot_capacity(new.store_id, (new.slot_start at time zone 'Asia/Kolkata')::date, 1) c
   where c.slot_start = new.slot_start;
  if v_cap is not null and v_used > v_cap then
    raise exception 'SLOT_FULL' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger orders_slot_fits after insert on public.orders deferrable initially deferred
  for each row execute function public.orders_slot_fits();

-- ---------------------------------------------------------------------------------------------
-- 4. The plan: storage, checks, release
-- ---------------------------------------------------------------------------------------------
create table public.two_day_plans (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  window_id uuid not null references public.delivery_slot_windows (id) on delete cascade,
  slot_start timestamptz not null,
  slot_end timestamptz not null,
  status text not null default 'draft' check (status in ('draft', 'released', 'superseded')),
  travel text not null check (travel in ('osrm', 'straight_line')),
  depart_at timestamptz not null,
  release_at timestamptz not null,
  made_by uuid references public.profiles (id) on delete set null,   -- null: the nightly rule
  made_at timestamptz not null default now(),
  released_at timestamptz,
  released_by uuid references public.profiles (id) on delete set null,
  note text
);
create unique index two_day_plans_live_idx on public.two_day_plans (store_id, slot_start) where status <> 'superseded';
create index two_day_plans_release_idx on public.two_day_plans (release_at) where status = 'draft';

create table public.two_day_routes (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.two_day_plans (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  vehicle_type text not null,
  drops integer not null,
  kg numeric(8, 2) not null,
  max_drops integer not null,
  max_kg numeric(8, 1) not null,
  distance_m integer not null default 0,
  finish_at timestamptz not null,
  unique (plan_id, rider_id),
  check (drops <= max_drops and kg <= max_kg)
);

create table public.two_day_stops (
  plan_id uuid not null references public.two_day_plans (id) on delete cascade,
  route_id uuid not null references public.two_day_routes (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  seq integer not null check (seq >= 1),
  eta timestamptz not null,
  drops integer not null,
  kg numeric(8, 2) not null,
  primary key (plan_id, order_id),
  unique (route_id, seq)
);
create index two_day_stops_order_idx on public.two_day_stops (order_id);

alter table public.two_day_plans enable row level security;
alter table public.two_day_routes enable row level security;
alter table public.two_day_stops enable row level security;
revoke all on table public.two_day_plans, public.two_day_routes, public.two_day_stops from public, anon, authenticated, service_role;

-- Statuses of a 2-day order that still needs delivering in its slot.
create or replace function core.two_day_open_statuses()
returns public.order_status[] language sql immutable as $$
  select array['placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery']::public.order_status[];
$$;

-- The window of a godown's slot, or SLOT_UNAVAILABLE.
create or replace function core.slot_window(p_store_id uuid, p_slot_start timestamptz)
returns public.delivery_slot_windows language plpgsql stable security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype;
begin
  select * into w from public.delivery_slot_windows
   where store_id = p_store_id and start_time = (p_slot_start at time zone 'Asia/Kolkata')::time
   order by is_active desc limit 1;
  if not found or not exists (select 1 from public.stores where id = p_store_id and kind = 'godown') then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  return w;
end;
$$;

-- What the planner needs for one slot: the godown, the window, when riders leave, the rules, the
-- rostered 2-day riders with their limits and the slot's open orders with their pins, weights and
-- drops. Only the pins: no names or phone numbers.
create or replace function core.two_day_plan_input(p_store_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype := core.slot_window(p_store_id, p_slot_start);
  v_day date := (p_slot_start at time zone 'Asia/Kolkata')::date;
  t record;
  r public.delivery_rules%rowtype;
begin
  select * into r from public.delivery_rules where id;
  select * into t from core.shift_times(w.id, v_day);
  return jsonb_build_object(
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'lat', s.lat, 'lng', s.lng) from public.stores s where s.id = p_store_id),
    'window_id', w.id,
    'slot_start', t.slot_start,
    'slot_end', t.slot_end,
    'depart_at', t.slot_start - make_interval(mins => r.pickup_lead_min),
    'rules', jsonb_build_object('stop_min', r.stop_min, 'area_radius_m', r.area_radius_m, 'avg_speed_kmh', r.avg_speed_kmh, 'road_factor', r.road_factor),
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object('rider_id', sh.rider_id, 'name', p.full_name, 'vehicle_type', l.vehicle_type, 'max_kg', l.max_kg, 'max_drops', l.max_drops)
                       order by l.max_drops desc, p.full_name, sh.rider_id)
        from public.rider_shifts sh
        join public.profiles p on p.id = sh.rider_id and p.role = 'rider'
        cross join lateral core.rider_work(sh.rider_id) wk
        cross join lateral core.rider_slot_limits(sh.rider_id, w.id) l
       where sh.window_id = w.id and sh.day = v_day and wk.two_day), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number,
                                          'lat', (o.address_snapshot->>'lat')::double precision, 'lng', (o.address_snapshot->>'lng')::double precision,
                                          'kg', core.order_weight_kg(o.id), 'drops', core.order_drops(o.id)) order by o.order_number)
        from public.orders o
       where o.store_id = p_store_id and o.slot_start = t.slot_start and o.status = any (core.two_day_open_statuses())
         and o.address_snapshot->>'lat' ~ '^-?[0-9.]+$' and o.address_snapshot->>'lng' ~ '^-?[0-9.]+$'), '[]'::jsonb));
end;
$$;

-- Releases a plan to its riders: each order goes to its route's rider (logged under the staff
-- member who released it, or as the automatic release).
create or replace function core.two_day_release(p_plan_id uuid, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s record;
  v_n integer := 0;
begin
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

-- Saves a plan made by the planner after checking it against the hard limits: every order in the
-- slot and open, at most once; every rider rostered for the slot and doing 2-day work; per rider
-- no more drops or weight than the vehicle takes; every arrival inside the slot window, in order.
-- p_plan: {travel, routes: [{rider_id, distance_m, stops: [{order_id, eta}]}], note}. A plan that
-- was already released can only change by moving orders (p_moving): the new one is released at
-- once and the moved orders go to their new riders.
create or replace function core.two_day_plan_save(p_store_id uuid, p_slot_start timestamptz, p_plan jsonb, p_actor uuid, p_moving boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype := core.slot_window(p_store_id, p_slot_start);
  v_day date := (p_slot_start at time zone 'Asia/Kolkata')::date;
  r public.delivery_rules%rowtype;
  t record;
  v_old public.two_day_plans%rowtype;
  v_plan uuid;
  v_route uuid;
  v_route_json jsonb;
  v_stop jsonb;
  v_rider uuid;
  v_lim record;
  v_order public.orders%rowtype;
  v_seen uuid[] := '{}';
  v_riders uuid[] := '{}';
  v_seq integer;
  v_eta timestamptz;
  v_prev timestamptz;
  v_kg numeric;
  v_drops integer;
  v_okg numeric;
  v_odrops integer;
begin
  if jsonb_typeof(p_plan) <> 'object' or jsonb_typeof(p_plan->'routes') <> 'array' or coalesce(p_plan->>'travel', '') not in ('osrm', 'straight_line') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into r from public.delivery_rules where id;
  select * into t from core.shift_times(w.id, v_day);
  if t.slot_start <> p_slot_start then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('two_day_plan:' || p_store_id::text || p_slot_start::text));
  select * into v_old from public.two_day_plans where store_id = p_store_id and slot_start = p_slot_start and status <> 'superseded';
  if v_old.status = 'released' and not p_moving then
    raise exception 'PLAN_RELEASED' using errcode = 'P0001';
  end if;
  if found then
    update public.two_day_plans set status = 'superseded' where id = v_old.id;
  end if;

  insert into public.two_day_plans (store_id, window_id, slot_start, slot_end, travel, depart_at, release_at, made_by, note)
  values (p_store_id, w.id, t.slot_start, t.slot_end, p_plan->>'travel', t.slot_start - make_interval(mins => r.pickup_lead_min),
          ((v_day - 1) + r.release_time) at time zone 'Asia/Kolkata', p_actor, nullif(left(p_plan->>'note', 500), ''))
  returning id into v_plan;

  for v_route_json in select * from jsonb_array_elements(p_plan->'routes') loop
    if jsonb_typeof(v_route_json->'stops') <> 'array' or jsonb_array_length(v_route_json->'stops') = 0 then
      continue;
    end if;
    v_rider := (v_route_json->>'rider_id')::uuid;
    if v_rider = any (v_riders) then
      raise exception 'PLAN_RIDER_TWICE' using errcode = 'P0001';
    end if;
    v_riders := v_riders || v_rider;
    if not exists (select 1 from public.rider_shifts sh join public.profiles p on p.id = sh.rider_id and p.role = 'rider'
                    where sh.window_id = w.id and sh.day = v_day and sh.rider_id = v_rider)
       or not (core.rider_work(v_rider)).two_day then
      raise exception 'PLAN_RIDER_NOT_ROSTERED' using errcode = 'P0001';
    end if;
    select * into v_lim from core.rider_slot_limits(v_rider, w.id);
    insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, distance_m, finish_at)
    values (v_plan, v_rider, v_lim.vehicle_type, 0, 0, v_lim.max_drops, v_lim.max_kg, greatest(0, coalesce((v_route_json->>'distance_m')::numeric, 0))::int, t.slot_start)
    returning id into v_route;
    v_seq := 0; v_kg := 0; v_drops := 0; v_prev := t.slot_start - make_interval(mins => r.pickup_lead_min);
    for v_stop in select * from jsonb_array_elements(v_route_json->'stops') loop
      select * into v_order from public.orders where id = (v_stop->>'order_id')::uuid;
      if not found or v_order.store_id <> p_store_id or v_order.slot_start is distinct from t.slot_start or not (v_order.status = any (core.two_day_open_statuses())) then
        raise exception 'PLAN_ORDER_NOT_IN_SLOT' using errcode = 'P0001';
      end if;
      if v_order.id = any (v_seen) then
        raise exception 'PLAN_ORDER_TWICE' using errcode = 'P0001';
      end if;
      v_seen := v_seen || v_order.id;
      v_eta := (v_stop->>'eta')::timestamptz;
      if v_eta is null or v_eta < v_prev or v_eta > t.slot_end then
        raise exception 'PLAN_OUTSIDE_WINDOW' using errcode = 'P0001';
      end if;
      v_prev := v_eta;
      v_okg := core.order_weight_kg(v_order.id);
      v_odrops := core.weight_drops(v_okg);
      v_kg := v_kg + v_okg;
      v_drops := v_drops + v_odrops;
      if v_drops > v_lim.max_drops then
        raise exception 'PLAN_OVER_DROPS' using errcode = 'P0001';
      end if;
      if v_kg > v_lim.max_kg then
        raise exception 'PLAN_OVER_WEIGHT' using errcode = 'P0001';
      end if;
      v_seq := v_seq + 1;
      insert into public.two_day_stops (plan_id, route_id, order_id, seq, eta, drops, kg) values (v_plan, v_route, v_order.id, v_seq, v_eta, v_odrops, v_okg);
    end loop;
    update public.two_day_routes set drops = v_drops, kg = v_kg, finish_at = v_prev where id = v_route;
  end loop;

  if v_old.status = 'released' then
    update public.two_day_plans set released_at = v_old.released_at, released_by = v_old.released_by where id = v_plan;
    perform core.two_day_release(v_plan, p_actor);
  end if;
  return v_plan;
end;
$$;

-- The edge function (service key only) reads the input, saves plans and lists what is due.
create or replace function public.two_day_plan_input(p_store_id uuid, p_slot_start timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select core.two_day_plan_input(p_store_id, p_slot_start);
$$;

create or replace function public.two_day_plan_save(p_store_id uuid, p_slot_start timestamptz, p_plan jsonb, p_actor uuid default null, p_moving boolean default false)
returns uuid language sql security definer set search_path = public as $$
  select core.two_day_plan_save(p_store_id, p_slot_start, p_plan, p_actor, p_moving);
$$;

-- Slots whose bookings have closed (cut-off passed), with open orders and no plan yet, on godowns
-- that follow the roster: the nightly plan makes these.
create or replace function public.two_day_due_slots()
returns table (store_id uuid, slot_start timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, c.slot_start
    from public.stores s
    cross join lateral core.slot_capacity(s.id, (now() at time zone 'Asia/Kolkata')::date, 2) c
   where s.kind = 'godown' and s.slots_from_roster and c.cutoff_at <= now() and c.slot_end > now()
     and exists (select 1 from public.orders o where o.store_id = s.id and o.slot_start = c.slot_start and o.status = any (core.two_day_open_statuses()))
     and not exists (select 1 from public.two_day_plans p where p.store_id = s.id and p.slot_start = c.slot_start and p.status <> 'superseded')
   order by c.slot_start, s.id;
$$;

-- Wakes the plan-two-day edge function (Vault settings from set_notify_config, 0008).
create or replace function public.kick_two_day_planner()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return;
  end if;
  perform net.http_post(url := v_url || '/plan-two-day', body := '{"due": true}'::jsonb,
                        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
                        timeout_milliseconds := 60000);
end;
$$;

-- Every 10 minutes: plans past their release time go to the riders; slots past their cut-off get
-- their plan made. Returns how many plans were released.
create or replace function public.run_two_day_jobs()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  for v_id in select id from public.two_day_plans where status = 'draft' and release_at <= now() and slot_end > now() order by release_at loop
    perform core.two_day_release(v_id, null);
    v_n := v_n + 1;
  end loop;
  if exists (select 1 from public.two_day_due_slots()) then
    perform public.kick_two_day_planner();
  end if;
  return v_n;
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-two-day-plan', '*/10 * * * *', 'select public.run_two_day_jobs()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Console: rules, rider types, roster, plan
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_delivery_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(r) - 'id' || jsonb_build_object('updated_by_name', p.full_name)
            from public.delivery_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- Changes the keys given (the rest stay).
create or replace function public.admin_set_delivery_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.delivery_rules%rowtype;
  k text;
begin
  perform core.require_admin();
  if jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_rules) loop
    if k in ('id', 'updated_at', 'updated_by') or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'delivery_rules' and column_name = k) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  begin
    select * into v from jsonb_populate_record((select r from public.delivery_rules r where r.id), p_rules);
    update public.delivery_rules set
      bike_max_kg = v.bike_max_kg, auto_max_kg = v.auto_max_kg, van_max_kg = v.van_max_kg,
      bike_drops = v.bike_drops, auto_drops = v.auto_drops, van_drops = v.van_drops,
      bulky_two_kg = v.bulky_two_kg, bulky_three_kg = v.bulky_three_kg, item_fallback_kg = v.item_fallback_kg,
      pack_orders_per_hour = v.pack_orders_per_hour, fill_pct = v.fill_pct, few_left_pct = v.few_left_pct, cutoff_time = v.cutoff_time,
      release_time = v.release_time, pickup_lead_min = v.pickup_lead_min, stop_min = v.stop_min, area_radius_m = v.area_radius_m,
      avg_speed_kmh = v.avg_speed_kmh, road_factor = v.road_factor, conflict_min = v.conflict_min,
      group_on = v.group_on, group_max = v.group_max, group_extra_min = v.group_extra_min, group_radius_m = v.group_radius_m,
      group_angle_deg = v.group_angle_deg, group_wait_min = v.group_wait_min,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation
                 or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_delivery_rules();
end;
$$;

-- RATION's riders (no shop partners) with what they do and drive.
create or replace function public.admin_rider_work()
returns table (rider_id uuid, name text, phone text, vehicle text, vehicle_type text, ten_min boolean, two_day boolean, max_kg numeric, drops_per_slot integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  select p.id, p.full_name, p.phone, core.rider_vehicle_of(p.id), w.vehicle_type, w.ten_min, w.two_day, core.vehicle_max_kg(w.vehicle_type), core.vehicle_drops(w.vehicle_type)
    from public.profiles p cross join lateral core.rider_work(p.id) w
   where p.role = 'rider' and core.rider_has_tab(p.id)
   order by p.full_name nulls last, p.id;
end;
$$;

-- An admin sets a rider's vehicle and work. Autos and vans do 2-day and B2B work only.
create or replace function public.admin_set_rider_work(p_rider_id uuid, p_vehicle_type text, p_ten_min boolean, p_two_day boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  if p_vehicle_type is null or p_vehicle_type not in ('bike', 'auto', 'van') or p_ten_min is null or p_two_day is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not (p_ten_min or p_two_day) then
    raise exception 'NO_WORK' using errcode = 'P0001';
  end if;
  if p_ten_min and p_vehicle_type <> 'bike' then
    raise exception 'TEN_MIN_BIKE_ONLY' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_rider_id and role = 'rider') or not core.rider_has_tab(p_rider_id) then
    raise exception 'NOT_A_RIDER' using errcode = 'P0001';
  end if;
  insert into public.rider_vehicles (rider_id, vehicle_type, ten_min, two_day, updated_at, updated_by)
  values (p_rider_id, p_vehicle_type, p_ten_min, p_two_day, now(), auth.uid())
  on conflict (rider_id) do update set vehicle_type = excluded.vehicle_type, ten_min = excluded.ten_min, two_day = excluded.two_day,
                                       updated_at = now(), updated_by = auth.uid();
  return jsonb_build_object('rider_id', p_rider_id, 'vehicle_type', p_vehicle_type, 'ten_min', p_ten_min, 'two_day', p_two_day);
end;
$$;

-- A godown's roster for p_days days from p_from: its windows, who works each, the riders who can be
-- rostered, and each slot's capacity. Admins and the godown's staff.
create or replace function public.admin_roster(p_store_id uuid, p_from date, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.stores where id = p_store_id and kind = 'godown') then
    raise exception 'NOT_A_GODOWN' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from is null or p_days is null or p_days < 1 or p_days > 31 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'store_id', p_store_id,
    'slots_from_roster', (select slots_from_roster from public.stores where id = p_store_id),
    'from', p_from,
    'days', p_days,
    'windows', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'start_time', w.start_time, 'end_time', w.end_time, 'capacity', w.capacity, 'is_active', w.is_active) order by w.start_time)
                           from public.delivery_slot_windows w where w.store_id = p_store_id), '[]'::jsonb),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object('id', sh.id, 'window_id', sh.window_id, 'day', sh.day, 'rider_id', sh.rider_id, 'name', p.full_name,
                                                            'vehicle_type', (core.rider_work(sh.rider_id)).vehicle_type, 'two_day', (core.rider_work(sh.rider_id)).two_day)
                                         order by sh.day, p.full_name)
                          from public.rider_shifts sh join public.profiles p on p.id = sh.rider_id
                         where sh.store_id = p_store_id and sh.day between p_from and p_from + p_days - 1), '[]'::jsonb),
    'riders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'vehicle_type', w.vehicle_type, 'ten_min', w.ten_min) order by p.full_name)
                          from public.profiles p cross join lateral core.rider_work(p.id) w
                         where p.role = 'rider' and w.two_day and core.rider_has_tab(p.id)), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(to_jsonb(c) order by c.slot_start) from core.slot_capacity(p_store_id, p_from, p_days) c), '[]'::jsonb));
end;
$$;

-- Puts a rider on a shift (p_on) or takes them off. A rider works one place at a time; a shift on a
-- released plan with stops for the rider cannot be removed (move their orders first).
create or replace function public.admin_roster_set(p_window_id uuid, p_day date, p_rider_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype;
begin
  perform core.require_admin();
  select * into w from public.delivery_slot_windows where id = p_window_id;
  if not found or p_day is null or p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_day < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'PAST_DAY' using errcode = 'P0001';
  end if;
  if not p_on then
    if exists (select 1 from public.two_day_plans pl join public.two_day_routes r on r.plan_id = pl.id
                where pl.window_id = p_window_id and pl.slot_start = (core.shift_times(p_window_id, p_day)).slot_start
                  and pl.status = 'released' and r.rider_id = p_rider_id) then
      raise exception 'ON_RELEASED_PLAN' using errcode = 'P0001';
    end if;
    delete from public.rider_shifts where window_id = p_window_id and day = p_day and rider_id = p_rider_id;
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_rider_id and role = 'rider') or not (core.rider_work(p_rider_id)).two_day then
    raise exception 'NOT_TWO_DAY_RIDER' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rider_shifts sh join public.delivery_slot_windows x on x.id = sh.window_id
              where sh.rider_id = p_rider_id and sh.day = p_day and sh.window_id <> p_window_id
                and x.start_time < w.end_time and w.start_time < x.end_time) then
    raise exception 'RIDER_BUSY' using errcode = 'P0001';
  end if;
  insert into public.rider_shifts (store_id, window_id, day, rider_id, created_by)
  values (w.store_id, p_window_id, p_day, p_rider_id, auth.uid()) on conflict do nothing;
end;
$$;

-- The weekly pattern: the 7 days from p_week_start copied to each of the next p_weeks weeks. Those
-- weeks' shifts are replaced, except days already past and slots with a released plan; a rider
-- busy elsewhere at that time is skipped. Returns the shifts added.
create or replace function public.admin_roster_copy_week(p_store_id uuid, p_week_start date, p_weeks integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_n integer := 0;
  v_k integer;
  i integer;
begin
  perform core.require_admin();
  if p_week_start is null or p_weeks is null or p_weeks < 1 or p_weeks > 12
     or not exists (select 1 from public.stores where id = p_store_id and kind = 'godown') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for i in 1 .. p_weeks loop
    delete from public.rider_shifts sh
     where sh.store_id = p_store_id and sh.day between p_week_start + 7 * i and p_week_start + 7 * i + 6 and sh.day > v_today
       and not exists (select 1 from public.two_day_plans pl where pl.window_id = sh.window_id and pl.status = 'released'
                          and pl.slot_start = (core.shift_times(sh.window_id, sh.day)).slot_start);
    insert into public.rider_shifts (store_id, window_id, day, rider_id, created_by)
    select sh.store_id, sh.window_id, sh.day + 7 * i, sh.rider_id, auth.uid()
      from public.rider_shifts sh join public.delivery_slot_windows w on w.id = sh.window_id
     where sh.store_id = p_store_id and sh.day between p_week_start and p_week_start + 6 and sh.day + 7 * i > v_today
       and not exists (select 1 from public.two_day_plans pl where pl.window_id = sh.window_id and pl.status = 'released'
                          and pl.slot_start = (core.shift_times(sh.window_id, sh.day + 7 * i)).slot_start)
       and not exists (select 1 from public.rider_shifts o join public.delivery_slot_windows x on x.id = o.window_id
                        where o.rider_id = sh.rider_id and o.day = sh.day + 7 * i and o.window_id <> sh.window_id
                          and x.start_time < w.end_time and w.start_time < x.end_time)
    on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end;
$$;

-- Whether a godown's slots follow its roster (on: the rules above; off: the window's cap only).
create or replace function public.admin_set_slots_from_roster(p_store_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  update public.stores set slots_from_roster = coalesce(p_on, true) where id = p_store_id and kind = 'godown';
  if not found then
    raise exception 'NOT_A_GODOWN' using errcode = 'P0001';
  end if;
end;
$$;

-- A slot's plan for the Console: routes with their stops in order (pins, arrival, weight, drops,
-- area), the riders on the roster, and the slot's open orders that are on no route.
create or replace function public.admin_two_day_plan(p_store_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype;
  pl public.two_day_plans%rowtype;
  t record;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  w := core.slot_window(p_store_id, p_slot_start);
  select * into t from core.shift_times(w.id, (p_slot_start at time zone 'Asia/Kolkata')::date);
  select * into pl from public.two_day_plans where store_id = p_store_id and slot_start = t.slot_start and status <> 'superseded';
  return jsonb_build_object(
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'lat', s.lat, 'lng', s.lng) from public.stores s where s.id = p_store_id),
    'slot_start', t.slot_start, 'slot_end', t.slot_end,
    'plan', case when pl.id is null then null else jsonb_build_object(
      'id', pl.id, 'status', pl.status, 'travel', pl.travel, 'depart_at', pl.depart_at, 'release_at', pl.release_at,
      'made_at', pl.made_at, 'made_by_name', (select full_name from public.profiles where id = pl.made_by),
      'released_at', pl.released_at, 'released_by_name', (select full_name from public.profiles where id = pl.released_by), 'note', pl.note) end,
    'routes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'rider_id', r.rider_id, 'name', p.full_name, 'vehicle_type', r.vehicle_type, 'drops', r.drops, 'kg', r.kg,
               'max_drops', r.max_drops, 'max_kg', r.max_kg, 'distance_m', r.distance_m, 'finish_at', r.finish_at,
               'stops', (select jsonb_agg(jsonb_build_object(
                                 'order_id', st.order_id, 'order_number', o.order_number, 'seq', st.seq, 'eta', st.eta, 'kg', st.kg, 'drops', st.drops,
                                 'status', o.status, 'lat', (o.address_snapshot->>'lat')::double precision, 'lng', (o.address_snapshot->>'lng')::double precision,
                                 'area', concat_ws(', ', nullif(o.address_snapshot->>'landmark', ''), nullif(o.address_snapshot->>'pincode', ''))) order by st.seq)
                           from public.two_day_stops st join public.orders o on o.id = st.order_id where st.route_id = r.id))
             order by p.full_name)
        from public.two_day_routes r join public.profiles p on p.id = r.rider_id where r.plan_id = pl.id), '[]'::jsonb),
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object('rider_id', sh.rider_id, 'name', p.full_name, 'vehicle_type', l.vehicle_type, 'max_kg', l.max_kg, 'max_drops', l.max_drops) order by p.full_name)
        from public.rider_shifts sh join public.profiles p on p.id = sh.rider_id
        cross join lateral core.rider_slot_limits(sh.rider_id, w.id) l
       where sh.window_id = w.id and sh.day = (p_slot_start at time zone 'Asia/Kolkata')::date), '[]'::jsonb),
    'unplanned', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'kg', core.order_weight_kg(o.id),
                                          'drops', core.order_drops(o.id), 'rider_id', o.rider_id,
                                          'lat', (o.address_snapshot->>'lat')::double precision, 'lng', (o.address_snapshot->>'lng')::double precision,
                                          'area', concat_ws(', ', nullif(o.address_snapshot->>'landmark', ''), nullif(o.address_snapshot->>'pincode', '')))
                       order by o.order_number)
        from public.orders o
       where o.store_id = p_store_id and o.slot_start = t.slot_start and o.status = any (core.two_day_open_statuses())
         and not exists (select 1 from public.two_day_stops st where st.plan_id = pl.id and st.order_id = o.id)), '[]'::jsonb));
end;
$$;

-- Staff release a plan before the set time.
create or replace function public.admin_two_day_release(p_plan_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_store uuid;
begin
  select store_id into v_store from public.two_day_plans where id = p_plan_id and status = 'draft';
  if v_store is null then
    raise exception 'PLAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(v_store) or auth.uid() is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.two_day_release(p_plan_id, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- RATION Delivery app
-- ---------------------------------------------------------------------------------------------
-- The rider's upcoming shifts (next p_days days, and today's that are not over) and, once a plan
-- is released, their stops in order with arrival times.
create or replace function public.rider_my_schedule(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if auth.uid() is null or coalesce(public.current_role()::text, '') <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'work', (select jsonb_build_object('vehicle_type', w.vehicle_type, 'ten_min', w.ten_min, 'two_day', w.two_day) from core.rider_work(auth.uid()) w),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', sh.day, 'store_id', sh.store_id, 'store_name', s.name, 'store_lat', s.lat, 'store_lng', s.lng,
               'slot_start', t.slot_start, 'slot_end', t.slot_end,
               'pickup_at', t.slot_start - make_interval(mins => (select pickup_lead_min from public.delivery_rules where id)),
               'plan_status', pl.status,
               'stops', case when pl.status = 'released' then (
                  select jsonb_agg(jsonb_build_object('order_id', st.order_id, 'order_number', o.order_number, 'seq', st.seq, 'eta', st.eta,
                                                      'kg', st.kg, 'status', o.status) order by st.seq)
                    from public.two_day_routes r join public.two_day_stops st on st.route_id = r.id join public.orders o on o.id = st.order_id
                   where r.plan_id = pl.id and r.rider_id = auth.uid()) end)
             order by t.slot_start)
        from public.rider_shifts sh
        join public.stores s on s.id = sh.store_id
        cross join lateral core.shift_times(sh.window_id, sh.day) t
        left join public.two_day_plans pl on pl.window_id = sh.window_id and pl.slot_start = t.slot_start and pl.status <> 'superseded'
       where sh.rider_id = auth.uid() and sh.day between v_today and v_today + least(greatest(coalesce(p_days, 7), 1), 31) and t.slot_end > now()), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.rider_work(uuid), core.vehicle_max_kg(text), core.vehicle_drops(text, numeric), core.item_weight_kg(text),
  core.order_weight_kg(uuid), core.weight_drops(numeric), core.order_drops(uuid), core.shift_times(uuid, date),
  core.rider_slot_limits(uuid, uuid), core.slot_capacity(uuid, date, integer), core.two_day_open_statuses(), core.slot_window(uuid, timestamptz),
  core.two_day_plan_input(uuid, timestamptz), core.two_day_release(uuid, uuid), core.two_day_plan_save(uuid, timestamptz, jsonb, uuid, boolean)
  from public, anon, authenticated, service_role;
revoke execute on function public.orders_slot_fits(), public.two_day_plan_input(uuid, timestamptz),
  public.two_day_plan_save(uuid, timestamptz, jsonb, uuid, boolean), public.two_day_due_slots(), public.kick_two_day_planner(), public.run_two_day_jobs()
  from public, anon, authenticated;
grant execute on function public.two_day_plan_input(uuid, timestamptz), public.two_day_plan_save(uuid, timestamptz, jsonb, uuid, boolean),
  public.two_day_due_slots() to service_role;
revoke execute on function public.orders_slot_fits(), public.kick_two_day_planner(), public.run_two_day_jobs() from service_role;
revoke execute on function public.admin_delivery_rules(), public.admin_set_delivery_rules(jsonb), public.admin_rider_work(),
  public.admin_set_rider_work(uuid, text, boolean, boolean), public.admin_roster(uuid, date, integer), public.admin_roster_set(uuid, date, uuid, boolean),
  public.admin_roster_copy_week(uuid, date, integer), public.admin_set_slots_from_roster(uuid, boolean), public.admin_two_day_plan(uuid, timestamptz),
  public.admin_two_day_release(uuid), public.rider_my_schedule(integer)
  from public, anon, service_role;
grant execute on function public.admin_delivery_rules(), public.admin_set_delivery_rules(jsonb), public.admin_rider_work(),
  public.admin_set_rider_work(uuid, text, boolean, boolean), public.admin_roster(uuid, date, integer), public.admin_roster_set(uuid, date, uuid, boolean),
  public.admin_roster_copy_week(uuid, date, integer), public.admin_set_slots_from_roster(uuid, boolean), public.admin_two_day_plan(uuid, timestamptz),
  public.admin_two_day_release(uuid), public.rider_my_schedule(integer)
  to authenticated;
