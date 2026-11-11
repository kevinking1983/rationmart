-- 0071: 10-minute trips and riders who do both kinds of work.
--
-- 6. No clashes. A rider rostered for a 2-day slot gets no new 10-minute orders from conflict_min
--    (30) minutes before that slot's pickup until their route is done; before that, only
--    10-minute orders they can finish and still be back at the godown by the pickup. Their 2-day
--    orders (given on release, the evening before) no longer make them "busy" for 10-minute work
--    before then. Only riders who do 10-minute work get 10-minute orders; autos and vans never.
-- 5. Grouping. When a 10-minute order is ready or packing and a rider already has orders from the
--    same store that are not picked up yet, with drops close together (group_radius_m) and in the
--    same direction from the store (group_angle_deg), the rider takes it on the same trip, up to
--    group_max (3) orders, within the bike's weight, and only if every order still arrives by its
--    promised time and none already on the trip arrives more than group_extra_min minutes later.
--    Travel is the straight line x the road factor at the average speed (delivery_rules), a fixed
--    rule; the forecast of delivery times (AI, 0059) is not used for this.
--
-- auto_assign_rider keeps its contract (called by triggers; returns the rider or null) and its
-- safety under concurrency: a rider is taken only with their rider_locations row locked
-- (for update skip locked), so two orders at the same moment never both count on the same rider.

-- Travel seconds between two points by the fixed rule.
create or replace function core.travel_s(p_a_lat double precision, p_a_lng double precision, p_b_lat double precision, p_b_lng double precision)
returns numeric language sql stable security definer set search_path = public as $$
  select case when p_a_lat is null or p_a_lng is null or p_b_lat is null or p_b_lng is null then 0
              else (extensions.st_distance(extensions.st_point(p_a_lng, p_a_lat)::extensions.geography, extensions.st_point(p_b_lng, p_b_lat)::extensions.geography)
                    * r.road_factor / (r.avg_speed_kmh / 3.6))::numeric end
    from public.delivery_rules r where r.id;
$$;

-- Bearing from a to b in degrees (0 north, 90 east).
create or replace function core.bearing_deg(p_a_lat double precision, p_a_lng double precision, p_b_lat double precision, p_b_lng double precision)
returns double precision language sql immutable as $$
  select mod(degrees(atan2(sin(radians(p_b_lng - p_a_lng)) * cos(radians(p_b_lat)),
                           cos(radians(p_a_lat)) * sin(radians(p_b_lat)) - sin(radians(p_a_lat)) * cos(radians(p_b_lat)) * cos(radians(p_b_lng - p_a_lng))))::numeric + 360, 360)::double precision;
$$;

create or replace function core.order_lat(o public.orders)
returns double precision language sql immutable as $$
  select case when o.address_snapshot->>'lat' ~ '^-?[0-9.]+$' then (o.address_snapshot->>'lat')::double precision end;
$$;
create or replace function core.order_lng(o public.orders)
returns double precision language sql immutable as $$
  select case when o.address_snapshot->>'lng' ~ '^-?[0-9.]+$' then (o.address_snapshot->>'lng')::double precision end;
$$;

-- The 2-day work holding a rider: their earliest shift not over whose route is not done. A route
-- is done once the plan is released and none of the slot's orders on the rider is still open (a
-- released plan with no stops for them leaves them free). pickup_at = slot start - pickup lead.
create or replace function core.rider_two_day_hold(p_rider_id uuid, out pickup_at timestamptz, out store_id uuid, out lat double precision, out lng double precision)
language sql stable security definer set search_path = public as $$
  select t.slot_start - make_interval(mins => r.pickup_lead_min), s.id, s.lat, s.lng
    from public.rider_shifts sh
    join public.stores s on s.id = sh.store_id
    cross join lateral core.shift_times(sh.window_id, sh.day) t
    cross join public.delivery_rules r
   where r.id and sh.rider_id = p_rider_id
     and sh.day between (now() at time zone 'Asia/Kolkata')::date - 1 and (now() at time zone 'Asia/Kolkata')::date + 1
     and t.slot_end > now()
     and (core.rider_work(p_rider_id)).two_day
     and (not exists (select 1 from public.two_day_plans pl where pl.window_id = sh.window_id and pl.slot_start = t.slot_start and pl.status = 'released')
          or exists (select 1 from public.orders o
                      where o.rider_id = p_rider_id and o.store_id = sh.store_id and o.slot_start = t.slot_start
                        and o.status = any (core.two_day_open_statuses())
                        and not exists (select 1 from public.failed_deliveries f where f.order_id = o.id)))
   order by t.slot_start
   limit 1;
$$;

-- Whether a rider may take 10-minute work that ends at p_end_at at a point: no 2-day work holds
-- them, or it is more than conflict_min away and they are back at the godown by the pickup.
create or replace function core.rider_two_day_allows(p_rider_id uuid, p_end_at timestamptz, p_end_lat double precision, p_end_lng double precision)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  h record;
  r public.delivery_rules%rowtype;
begin
  select * into h from core.rider_two_day_hold(p_rider_id);
  if h.pickup_at is null then
    return true;
  end if;
  select * into r from public.delivery_rules where id;
  if now() >= h.pickup_at - make_interval(mins => r.conflict_min) then
    return false;
  end if;
  return p_end_at + make_interval(secs => r.stop_min * 60 + core.travel_s(p_end_lat, p_end_lng, h.lat, h.lng)) <= h.pickup_at;
end;
$$;

-- A 10-minute trip from a store: the rider reaches the store (from p_from), waits for any order
-- still packing (group_wait_min), then drops nearest the store first, stop_min at each. The arrival
-- at each drop and its promised time.
create or replace function core.trip_etas(p_store_id uuid, p_from_lat double precision, p_from_lng double precision, p_order_ids uuid[])
returns table (order_id uuid, seq integer, eta timestamptz, promised_at timestamptz, lat double precision, lng double precision)
language plpgsql stable security definer set search_path = public as $$
declare
  r public.delivery_rules%rowtype;
  s public.stores%rowtype;
  t timestamptz;
  v_lat double precision;
  v_lng double precision;
  o record;
  k integer := 0;
begin
  select * into r from public.delivery_rules where id;
  select * into s from public.stores where id = p_store_id;
  t := now() + make_interval(secs => core.travel_s(p_from_lat, p_from_lng, s.lat, s.lng));
  if exists (select 1 from public.orders x where x.id = any (p_order_ids) and x.status = 'packing') then
    t := greatest(t, now() + make_interval(mins => r.group_wait_min));
  end if;
  v_lat := s.lat;
  v_lng := s.lng;
  for o in
    select x.id, x.promised_at, coalesce(core.order_lat(x), s.lat) as lat, coalesce(core.order_lng(x), s.lng) as lng
      from public.orders x where x.id = any (p_order_ids)
     order by core.travel_s(s.lat, s.lng, coalesce(core.order_lat(x), s.lat), coalesce(core.order_lng(x), s.lng)), x.id
  loop
    k := k + 1;
    t := t + make_interval(secs => core.travel_s(v_lat, v_lng, o.lat, o.lng));
    order_id := o.id; seq := k; eta := t; promised_at := o.promised_at; lat := o.lat; lng := o.lng;
    return next;
    t := t + make_interval(mins => r.stop_min);
    v_lat := o.lat;
    v_lng := o.lng;
  end loop;
end;
$$;

-- A rider's open 10-minute trip at a store: their orders from it not yet picked up, when they
-- have nothing picked up or on the way (the trip has not left).
create or replace function core.open_trip(p_rider_id uuid, p_store_id uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.orders o where o.rider_id = p_rider_id and o.status in ('picked_up', 'out_for_delivery'))
              then null
              else (select array_agg(o.id order by o.created_at) from public.orders o
                     where o.rider_id = p_rider_id and o.store_id = p_store_id and o.channel = 'ten_min' and o.status in ('accepted', 'packing', 'ready')) end;
$$;

-- Whether a new order joins a rider's open trip, by the grouping rules; the trip's arrival times
-- are worked out from the rider's position. Returns the minutes the trip grows, or null (no).
create or replace function core.trip_join_cost(p_rider_id uuid, p_rider_lat double precision, p_rider_lng double precision, p_order public.orders, p_trip uuid[])
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  r public.delivery_rules%rowtype;
  s public.stores%rowtype;
  v_lat double precision := core.order_lat(p_order);
  v_lng double precision := core.order_lng(p_order);
  v_dir double precision;
  v_before timestamptz;
  v_after timestamptz;
  v_end record;
begin
  select * into r from public.delivery_rules where id;
  select * into s from public.stores where id = p_order.store_id;
  if not r.group_on or p_trip is null or cardinality(p_trip) = 0 or cardinality(p_trip) >= r.group_max
     or v_lat is null or p_order.promised_at is null or not (core.rider_work(p_rider_id)).ten_min then
    return null;
  end if;
  v_dir := core.bearing_deg(s.lat, s.lng, v_lat, v_lng);
  -- Close together and the same way from the store.
  if exists (select 1 from public.orders o where o.id = any (p_trip)
              and (core.order_lat(o) is null or o.promised_at is null
                   or extensions.st_distance(extensions.st_point(core.order_lng(o), core.order_lat(o))::extensions.geography,
                                             extensions.st_point(v_lng, v_lat)::extensions.geography) > r.group_radius_m
                   or least(abs(core.bearing_deg(s.lat, s.lng, core.order_lat(o), core.order_lng(o)) - v_dir),
                            360 - abs(core.bearing_deg(s.lat, s.lng, core.order_lat(o), core.order_lng(o)) - v_dir)) > r.group_angle_deg)) then
    return null;
  end if;
  -- The bike's weight.
  if (select sum(core.order_weight_kg(x)) from unnest(p_trip || p_order.id) x) > core.vehicle_max_kg('bike') then
    return null;
  end if;
  -- Every order by its promised time; those already on it at most group_extra_min later.
  if exists (select 1 from core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip || p_order.id) e where e.eta > e.promised_at)
     or exists (select 1 from core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip || p_order.id) a
                  join core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip) b on b.order_id = a.order_id
                 where a.eta > b.eta + make_interval(mins => r.group_extra_min)) then
    return null;
  end if;
  -- The rider's 2-day work still fits after the trip.
  select e.eta, e.lat, e.lng into v_end from core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip || p_order.id) e order by e.seq desc limit 1;
  if not core.rider_two_day_allows(p_rider_id, v_end.eta, v_end.lat, v_end.lng) then
    return null;
  end if;
  select max(e.eta) into v_after from core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip || p_order.id) e;
  select max(e.eta) into v_before from core.trip_etas(s.id, p_rider_lat, p_rider_lng, p_trip) e;
  return round(extract(epoch from (v_after - v_before))::numeric / 60, 2);
end;
$$;

-- Assigns the best rider to one order, or does nothing. Returns the rider, or null.
-- First a rider whose open trip from the same store it can join (grouping rules above; least
-- extra time first); else, as before, the nearest free online rider (online, location in the last
-- 10 minutes, within the store's radius, may take the store's orders, no unfinished order but
-- 2-day ones, never declined this order), who does 10-minute work and whose 2-day work allows it.
create or replace function public.auto_assign_rider(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_rider uuid;
  v_lat double precision;
  v_lng double precision;
  c record;
  v_trip uuid[];
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.rider_id is not null or v_order.status not in ('packing', 'ready') then
    return null;
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  if not v_store.auto_assign_riders then
    return null;
  end if;
  v_lat := coalesce(core.order_lat(v_order), v_store.lat);
  v_lng := coalesce(core.order_lng(v_order), v_store.lng);

  -- 5. Join a trip: riders with an open trip at this store, least extra time first.
  if v_order.channel = 'ten_min' and (select group_on from public.delivery_rules where id) then
    for c in
      select x.rider_id, x.cost from (
        select rl.rider_id, core.trip_join_cost(rl.rider_id, rl.lat, rl.lng, v_order, core.open_trip(rl.rider_id, v_store.id)) as cost
          from public.rider_locations rl
         where exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.store_id = v_store.id and o.channel = 'ten_min'
                          and o.status in ('accepted', 'packing', 'ready') and o.id <> p_order_id)
           and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
           and public.rider_serves_store(rl.rider_id, v_store.id)) x
       where x.cost is not null
       order by x.cost, x.rider_id
    loop
      -- Lock the rider (two orders at the same moment must not both count on them), then check
      -- again with what is committed now.
      perform 1 from public.rider_locations where rider_id = c.rider_id for update skip locked;
      if found then
        v_trip := core.open_trip(c.rider_id, v_store.id);
        if core.trip_join_cost(c.rider_id, (select lat from public.rider_locations where rider_id = c.rider_id),
                               (select lng from public.rider_locations where rider_id = c.rider_id), v_order, v_trip) is not null then
          update public.orders set rider_id = c.rider_id where id = p_order_id;
          perform public.append_order_event(p_order_id, v_order.status,
            format('Rider assigned automatically, on one trip with %s other order%s', cardinality(v_trip), case when cardinality(v_trip) = 1 then '' else 's' end), null);
          return c.rider_id;
        end if;
      end if;
    end loop;
  end if;

  -- The nearest free rider.
  select rl.rider_id into v_rider
  from public.rider_locations rl
  join public.profiles p on p.id = rl.rider_id
   and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
  where rl.is_online
    and rl.updated_at > now() - interval '10 minutes'
    and extensions.st_dwithin(rl.location, v_store.location, greatest(v_store.assign_radius_m, v_store.service_radius_m))
    and public.rider_serves_store(rl.rider_id, v_store.id)
    and (v_order.channel <> 'ten_min' or (core.rider_work(rl.rider_id)).ten_min)
    and not exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.status = any (public.rider_busy_statuses()) and o.channel <> 'two_day')
    and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
    and core.rider_two_day_allows(rl.rider_id,
          now() + make_interval(secs => core.travel_s(rl.lat, rl.lng, v_store.lat, v_store.lng) + core.travel_s(v_store.lat, v_store.lng, v_lat, v_lng)),
          v_lat, v_lng)
  order by extensions.st_distance(rl.location, v_store.location),
           (select count(*) from public.orders o where o.rider_id = rl.rider_id and o.delivered_at >= date_trunc('day', now()))
  limit 1
  -- Two orders assigned at the same moment must not pick the same rider.
  for update of rl skip locked;

  if v_rider is null then
    return null;
  end if;
  update public.orders set rider_id = v_rider where id = p_order_id;
  perform public.append_order_event(p_order_id, v_order.status, 'Rider assigned automatically', null);
  return v_rider;
end;
$$;

-- A rider takes an order from the pool: 2-day orders do not count towards the 3 at once; a
-- 10-minute order needs a rider who does 10-minute work and whose 2-day work allows it.
create or replace function public.rider_claim_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found or not public.rider_serves_store(auth.uid(), v_order.store_id) then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  select count(*) into v_active from public.orders
   where rider_id = auth.uid() and status = any (public.rider_busy_statuses()) and channel <> 'two_day';
  if v_active >= 3 then
    raise exception 'TOO_MANY_ACTIVE' using errcode = 'P0001';
  end if;
  if v_order.channel = 'ten_min' then
    select * into v_store from public.stores where id = v_order.store_id;
    if not (core.rider_work(auth.uid())).ten_min then
      raise exception 'NOT_TEN_MIN_RIDER' using errcode = 'P0001';
    end if;
    if not core.rider_two_day_allows(auth.uid(),
             now() + make_interval(secs => coalesce((select core.travel_s(rl.lat, rl.lng, v_store.lat, v_store.lng) from public.rider_locations rl where rl.rider_id = auth.uid()), 0)
                                           + core.travel_s(v_store.lat, v_store.lng, coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng))),
             coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng)) then
      raise exception 'TWO_DAY_SOON' using errcode = 'P0001';
    end if;
  end if;
  update public.orders set rider_id = auth.uid() where id = p_order_id and rider_id is null and status = 'ready';
  if not found then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, 'ready', 'Rider accepted', auth.uid());
end;
$$;

revoke execute on function core.travel_s(double precision, double precision, double precision, double precision),
  core.bearing_deg(double precision, double precision, double precision, double precision), core.order_lat(public.orders), core.order_lng(public.orders),
  core.rider_two_day_hold(uuid), core.rider_two_day_allows(uuid, timestamptz, double precision, double precision),
  core.trip_etas(uuid, double precision, double precision, uuid[]), core.open_trip(uuid, uuid),
  core.trip_join_cost(uuid, double precision, double precision, public.orders, uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.auto_assign_rider(uuid) from public, anon, authenticated;
revoke execute on function public.rider_claim_order(uuid) from public, anon;
grant execute on function public.rider_claim_order(uuid) to authenticated;
