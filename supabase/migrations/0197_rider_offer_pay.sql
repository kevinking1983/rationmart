-- 0197: the rider's offer shows what the trip pays and how far it goes (rideroffer build; next-level review point
-- 219, scheduled 6 Dec 2026). Fixed rules and plain figures; nothing here is AI.
--
-- Built on what exists: the offer ("New order for you", rider_my_offers, 0085: the store, the items and the cash to
-- collect) and the rider pay rules (rider_pay_rates and the tab lines, 0060: a fixed amount per drop + a rate per km,
-- never less than the minimum; the tip goes to the rider in full; My tab shows the same figures). Each open offer now
-- also carries, worked out on the server:
--   - km: store to drop as pay counts it (the straight line x the road factor, one decimal);
--   - drop_pay, km_pay and pay: the expected pay for this trip (drop + km, or the minimum if higher);
--   - tip: a tip the customer already gave (0 when none);
--   - area: the drop's area name only (the first part of the address's "Area, street" line, else the city).
-- The figures are the rider's own tab line for the order (made when the order was given to them, 0060), so the offer
-- and My tab always agree; without a line yet, the same rule on today's rates (as core.rider_tab_sync works it out).
-- A B2B shop's own delivery partner has no tab: pay is null (the app then shows the distance and any tip only).
-- Never the address, the customer's name or phone: an area name with a digit in it (a house or flat number typed in
-- the wrong box) is not used. The app shows these from memory only (the phone rule); nothing is stored on the phone.
--
-- Replaced: public.rider_my_offers() (0085; same signature and grants, more keys). New: core.offer_area_name(jsonb),
-- core.rider_offer_trip(uuid, uuid).

-- The drop's area name only: the first part of "Area, street" ("Kukatpally" from "Kukatpally, Hyderabad", the
-- picker's locality), else the city. A part with a digit could be a house, flat or street number: skipped.
create or replace function core.offer_area_name(p_address jsonb)
returns text language sql immutable set search_path = public as $$
  select left(coalesce(
           (select p from unnest(string_to_array(coalesce(p_address->>'line2', ''), ',')) with ordinality as x(raw, n)
                     cross join lateral (select nullif(btrim(x.raw), '') as p) t
             where t.p is not null and t.p !~ '[0-9]'
             order by x.n limit 1),
           (select nullif(btrim(p_address->>'city'), '') where coalesce(p_address->>'city', '') !~ '[0-9]')), 40);
$$;
revoke execute on function core.offer_area_name(jsonb) from public, anon, authenticated, service_role;

-- One offer's distance and pay for one rider: their tab line for the order when it has one (the figures My tab will
-- show), else the pay rule on today's rates for their bike, as core.rider_tab_sync works it out. No tab: no pay.
create or replace function core.rider_offer_trip(p_order_id uuid, p_rider_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  l public.rider_tab_lines%rowtype;
  v_rates jsonb;
  v_store_lat double precision;
  v_store_lng double precision;
  v_lat double precision;
  v_lng double precision;
  v_km numeric;
  v_drop bigint;
  v_kmpay bigint;
  v_tab boolean;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    return null;
  end if;
  v_tab := core.rider_has_tab(p_rider_id);
  select * into l from public.rider_tab_lines where order_id = p_order_id and rider_id = p_rider_id and status <> 'void';
  if v_tab and l.id is not null then
    return jsonb_build_object('km', l.km, 'drop_pay', l.drop_pay, 'km_pay', l.km_pay, 'pay', l.pay, 'tip', greatest(o.tip, 0),
                              'area', core.offer_area_name(o.address_snapshot));
  end if;
  v_rates := core.rider_rates_for(core.rider_vehicle_of(p_rider_id));
  select s.lat, s.lng into v_store_lat, v_store_lng from public.stores s where s.id = o.store_id;
  v_lat := case when o.address_snapshot->>'lat' ~ '^-?[0-9.]+$' then (o.address_snapshot->>'lat')::double precision end;
  v_lng := case when o.address_snapshot->>'lng' ~ '^-?[0-9.]+$' then (o.address_snapshot->>'lng')::double precision end;
  v_km := case when v_store_lat is null or v_lat is null or v_lng is null then 0
               else round((extensions.st_distance(extensions.st_point(v_store_lng, v_store_lat)::extensions.geography,
                                                  extensions.st_point(v_lng, v_lat)::extensions.geography) / 1000.0
                           * (v_rates->>'road_factor')::numeric)::numeric, 1) end;
  v_drop := (v_rates->>'per_drop')::bigint;
  v_kmpay := round((v_rates->>'per_km')::numeric * v_km)::bigint;
  return jsonb_build_object('km', v_km,
                            'drop_pay', case when v_tab then v_drop end,
                            'km_pay', case when v_tab then v_kmpay end,
                            'pay', case when v_tab then greatest((v_rates->>'minimum')::bigint, v_drop + v_kmpay) end,
                            'tip', greatest(o.tip, 0),
                            'area', core.offer_area_name(o.address_snapshot));
end;
$$;
revoke execute on function core.rider_offer_trip(uuid, uuid) from public, anon, authenticated, service_role;

-- The rider's open offers, with the seconds left (the app's accept timer), from 0085; now with the trip's distance,
-- the expected pay, a tip already given and the drop's area name (point 219).
create or replace function public.rider_my_offers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel,
      'offered_at', f.offered_at, 'expires_at', f.expires_at,
      'seconds_left', greatest(0, ceil(extract(epoch from (f.expires_at - now()))))::int,
      'store', s.name, 'store_kind', s.kind,
      'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id and i.quantity > 0),
      'cash_to_collect', public.order_cash_to_collect(o.id))
      || coalesce(core.rider_offer_trip(o.id, auth.uid()), '{}'::jsonb) order by f.expires_at)
    from public.rider_offers f join public.orders o on o.id = f.order_id join public.stores s on s.id = o.store_id
   where f.rider_id = auth.uid() and f.status = 'offered' and o.rider_id = auth.uid()
     and o.status in ('accepted', 'packing', 'ready')), '[]'::jsonb);
end;
$$;
