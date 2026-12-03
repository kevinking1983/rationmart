-- 0140: the live tracking map (build "livemap", decisions of 30 Nov 2026, docs/TODO.md).
--
-- 1. Stops before yours. When the rider carries other orders that come first, the order page says
--    "1 stop before yours" (never where). core.drops_ahead lists those drops in the rider's order:
--    a delivery the rider has started (out_for_delivery) first, then a released 2-day plan's order,
--    then nearest the store first (the 10-minute trip's own rule, core.trip_etas, 0071). Only the
--    count leaves the database for people; the points go only to the delivery-eta function (3).
-- 2. The shared view's map. Whoever holds a share link (https://rationmart.in/track/<token>) can read
--    that one order's map through share_track: its status, the store, the delivery point while it
--    is on its way, and the rider's position only from pickup to delivery; no names, prices or
--    phones. It works without a login (the website opens the link for anyone), so the token is the
--    only key: the same checks as order_by_share_token (unknown, turned off, expired). Not a wider
--    row rule on rider_locations: the function reads the one rider of the one order.
-- 3. The time from the road route. The delivery-eta Edge Function (service key) asks
--    track_route_points for the rider's position, the drops before this one and the delivery point,
--    then the road map (OSRM). Callable by the server only.
--
-- New: core.drops_ahead(uuid), public.share_track(text), public.track_route_points(uuid, text).
-- Replaced: public.order_rider(uuid) (latest 0046): adds stops_before; everything else unchanged.

-- ---------------------------------------------------------------------------------------------
-- 1. The drops the rider makes before this order (only while it is picked up or on the way).
-- ---------------------------------------------------------------------------------------------
create or replace function core.drops_ahead(p_order_id uuid)
returns table (seq integer, lat double precision, lng double precision)
language sql stable security definer set search_path = public as $$
  with mine as (
    select o.rider_id from public.orders o
     where o.id = p_order_id and o.rider_id is not null and o.status in ('picked_up', 'out_for_delivery')
  ),
  carried as (
    select x.id, core.order_lat(x) as lat, core.order_lng(x) as lng,
           -- A delivery the rider has started comes first.
           (x.status <> 'out_for_delivery') as not_started,
           -- A released 2-day plan's order of stops.
           coalesce((select st.seq from public.two_day_stops st join public.two_day_plans pl on pl.id = st.plan_id
                      where st.order_id = x.id and pl.status = 'released'
                      order by pl.released_at desc nulls last limit 1), 2147483647) as plan_seq,
           -- Otherwise the trip's rule: nearest the store first.
           coalesce(core.travel_s(s.lat, s.lng, core.order_lat(x), core.order_lng(x)), 0) as from_store
      from public.orders x
      join mine m on m.rider_id = x.rider_id
      left join public.stores s on s.id = x.store_id
     where x.status in ('picked_up', 'out_for_delivery')
  ),
  ranked as (
    select c.*, row_number() over (order by c.not_started, c.plan_seq, c.from_store, c.id) as k from carried c
  )
  select (row_number() over (order by r.k))::integer, r.lat, r.lng
    from ranked r
   where r.k < (select k from ranked where id = p_order_id)
   order by r.k;
$$;
revoke execute on function core.drops_ahead(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- The delivery partner on a customer's order (latest 0046), with the number of stops before it.
-- ---------------------------------------------------------------------------------------------
create or replace function public.order_rider(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_active boolean;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not (v_order.user_id = auth.uid() or public.is_admin() or public.can_work_store(v_order.store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_order.rider_id is null then
    return null;
  end if;
  v_active := v_order.status not in ('delivered', 'cancelled', 'refunded');
  return (
    select jsonb_build_object(
      'first_name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Your delivery partner'),
      'avatar_url', case when v_active then p.avatar_url end,
      'phone', case when v_active then p.phone end,
      'deliveries', case when v_active then (select count(*) from public.orders d where d.rider_id = v_order.rider_id and d.status = 'delivered') end,
      'picked_up', v_order.status in ('picked_up', 'out_for_delivery', 'delivered'),
      'store', (select jsonb_build_object('name', s.name, 'lat', s.lat, 'lng', s.lng) from public.stores s where s.id = v_order.store_id),
      -- livemap (0140): "1 stop before yours" (a count only, never where).
      'stops_before', case when v_order.status in ('picked_up', 'out_for_delivery') then (select count(*) from core.drops_ahead(v_order.id))::integer end)
    from public.profiles p where p.id = v_order.rider_id
  );
end;
$$;
revoke execute on function public.order_rider(uuid) from public, anon;
grant execute on function public.order_rider(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. A shared order's map, by its link (with or without a login).
-- ---------------------------------------------------------------------------------------------
-- The order behind a link, with the same refusals as order_by_share_token (0127).
create or replace function core.order_by_share(p_token text)
returns public.orders language plpgsql stable security definer set search_path = public as $$
declare
  s public.order_shares%rowtype;
  o public.orders%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then
    raise exception 'SHARE_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into s from public.order_shares where token_hash = core.token_hash(p_token);
  if not found then
    raise exception 'SHARE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if s.stopped_at is not null then
    raise exception 'SHARE_OFF' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = s.order_id;
  if not found or core.share_closes_at(o) <= now() then
    raise exception 'SHARE_EXPIRED' using errcode = 'P0001';
  end if;
  return o;
end;
$$;
revoke execute on function core.order_by_share(text) from public, anon, authenticated, service_role;

-- What the link shows on the map: the status and its times, the store, the delivery point while the
-- order is on its way to it, and the rider's latest position only from pickup to delivery, with the
-- number of stops before it. Nothing else: no names, prices, phones or street.
create or replace function public.share_track(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.order_by_share(p_token);
  v_active boolean := o.status not in ('delivered', 'cancelled', 'refunded');
  v_moving boolean := o.status in ('picked_up', 'out_for_delivery') and o.rider_id is not null;
  v_lat double precision := core.order_lat(o);
  v_lng double precision := core.order_lng(o);
begin
  return jsonb_build_object(
    'status', o.status,
    'promised_at', o.promised_at,
    'slot_start', o.slot_start,
    'slot_end', o.slot_end,
    'delivered_at', o.delivered_at,
    'rider_assigned', v_active and o.rider_id is not null,
    'picked_up', o.status in ('picked_up', 'out_for_delivery', 'delivered'),
    'store', case when v_active then (select jsonb_build_object('name', st.name, 'lat', st.lat, 'lng', st.lng) from public.stores st where st.id = o.store_id) end,
    'destination', case when v_active and v_lat is not null and v_lng is not null then jsonb_build_object('lat', v_lat, 'lng', v_lng) end,
    'rider', case when v_moving then (select jsonb_build_object('lat', rl.lat, 'lng', rl.lng, 'heading', rl.heading, 'updated_at', rl.updated_at)
                                        from public.rider_locations rl where rl.rider_id = o.rider_id) end,
    'stops_before', case when v_moving then (select count(*) from core.drops_ahead(o.id))::integer end,
    'closes_at', core.share_closes_at(o));
end;
$$;
-- On purpose open without a login (supabase/tests/no-login.sql): the website shows the link to anyone holding it.
revoke execute on function public.share_track(text) from public;
grant execute on function public.share_track(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. The route for the time on the map (the delivery-eta Edge Function only).
-- ---------------------------------------------------------------------------------------------
-- By a share link (p_token) or by the order (p_order_id: the function has already checked that the
-- caller may see it, through order_rider). Null when the order is not on its way or the rider has
-- not been heard from. The drops before it are points to route through, never shown to anyone.
create or replace function public.track_route_points(p_order_id uuid default null, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  rl public.rider_locations%rowtype;
begin
  if p_token is not null then
    o := core.order_by_share(p_token);
  else
    select * into o from public.orders where id = p_order_id;
    if not found then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  if o.rider_id is null or o.status not in ('picked_up', 'out_for_delivery') or core.order_lat(o) is null or core.order_lng(o) is null then
    return null;
  end if;
  select * into rl from public.rider_locations where rider_id = o.rider_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'rider', jsonb_build_object('lat', rl.lat, 'lng', rl.lng, 'updated_at', rl.updated_at),
    'destination', jsonb_build_object('lat', core.order_lat(o), 'lng', core.order_lng(o)),
    'stops', coalesce((select jsonb_agg(jsonb_build_object('lat', d.lat, 'lng', d.lng) order by d.seq)
                         from core.drops_ahead(o.id) d where d.lat is not null and d.lng is not null), '[]'::jsonb),
    'stops_before', (select count(*) from core.drops_ahead(o.id))::integer,
    -- Minutes at each door before this one (Settings > Delivery rules, the 2-day planner's own value).
    'stop_min', (select r.stop_min from public.delivery_rules r where r.id));
end;
$$;
revoke execute on function public.track_route_points(uuid, text) from public, anon, authenticated;
grant execute on function public.track_route_points(uuid, text) to service_role;
