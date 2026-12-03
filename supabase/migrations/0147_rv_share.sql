-- 0147: review fixes for the shared map and the live map (reviewer rv-share, 3 Dec 2026).
--
-- 1. "1 stop before yours" and the road time on a morning round. A morning round (0144) starts all
--    its doors at once (accepted -> picked up -> on its way), and the rider follows the round's own
--    order of doors (morning_days.seq: nearest first, then the road map's order from morning-route).
--    core.drops_ahead (0140) did not know that order: with every door "on its way" it fell back to
--    "nearest the store first", so a customer whose door was the round's 2nd could read "9 stops
--    before yours" (and a time routed through those 9 doors), and the round's last door "no stop
--    before yours". A released 2-day plan's order of stops was already used; the morning round's
--    order of doors is now used the same way.
--
-- Replaced: core.drops_ahead(uuid) (latest 0140): the order of stops also reads morning_days.seq.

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
           -- A released 2-day plan's order of stops, or a morning round's order of doors (rv-share, 0147).
           coalesce((select st.seq from public.two_day_stops st join public.two_day_plans pl on pl.id = st.plan_id
                      where st.order_id = x.id and pl.status = 'released'
                      order by pl.released_at desc nulls last limit 1),
                    (select md.seq from public.morning_days md where md.order_id = x.id),
                    2147483647) as plan_seq,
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
