-- Runs after smoke.sql. The rider's offer shows how far the trip goes and what it pays (0197, rideroffer build,
-- next-level review point 219): km as pay counts it, the expected pay (drop + km, or the minimum), a tip already
-- given and the drop's area name only; the same figures as the rider's tab line (My tab); never the address, name or
-- phone; a shop's own rider (no tab) gets no pay. Offers with and without a tip. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_items jsonb;
  v_o1 uuid;
  v_o2 uuid;
  v jsonb;
  f jsonb;
  t jsonb;
  l public.rider_tab_lines%rowtype;
  v_km numeric;
  v_keys text[];
begin
  if v_admin is null or v_a is null or v_b is null or v_c is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  -- The drop: a house number in the first line, a street with a number and then the area in "Area, street".
  update public.addresses set lat = 17.4500, lng = 78.3900, line1 = 'Flat 302, Sai Residency', line2 = '12th Main Road, Kukatpally',
         recipient_name = 'Offer Test Person', recipient_phone = '919888877777'
   where id = v_addr;
  update public.stores set lat = 17.4300, lng = 78.4100, auto_assign_riders = true where id = v_store;
  update public.delivery_rules set group_on = false where id;
  delete from public.rider_locations where rider_id in (v_a, v_b, v_c);
  delete from public.rider_vehicles where rider_id in (v_a, v_b, v_c);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_a, 17.4301, 78.4100, true);
  v_items := jsonb_build_array(jsonb_build_object('product_id',
    (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
      where p.orderable and p.is_active and p.price > 0 and i.quantity - i.reserved > 20 order by p.name limit 1), 'quantity', 1));
  -- Pay counts store to drop: the straight line x the road factor, one decimal.
  v_km := round((extensions.st_distance(extensions.st_point(78.4100, 17.4300)::extensions.geography,
                                        extensions.st_point(78.3900, 17.4500)::extensions.geography) / 1000.0
                 * (select road_factor from public.rider_pay_rates where id))::numeric, 1);

  -- ---------------------------------------------------------------------------------------------
  -- An offer without a tip: the area and km, the pay as the rider's tab line has it.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  v_o1 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o1, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o1) is distinct from v_a then raise exception 'not given to rider A'; end if;
  select * into l from public.rider_tab_lines where order_id = v_o1 and rider_id = v_a and status <> 'void';
  if l.id is null then raise exception 'no tab line for the offer'; end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v := public.rider_my_offers();
  f := (select x from jsonb_array_elements(v) x where x->>'order_id' = v_o1::text);
  if f is null then raise exception 'offer missing: %', v; end if;
  if (f->>'km')::numeric <> v_km or (f->>'km')::numeric <> l.km
     or (f->>'drop_pay')::bigint <> l.drop_pay or (f->>'km_pay')::bigint <> l.km_pay or (f->>'pay')::bigint <> l.pay
     or (f->>'pay')::bigint <> greatest(3500, 2500 + round(900 * v_km)::bigint)
     or (f->>'tip')::bigint <> 0 or f->>'area' <> 'Kukatpally' then
    raise exception 'offer without a tip wrong (km %, line %): %', v_km, to_jsonb(l), f;
  end if;
  -- Never the address, name or phone: exactly these keys, and none of the drop's words but the area.
  select array_agg(k order by k) into v_keys from jsonb_object_keys(f) k;
  if v_keys <> array['area', 'cash_to_collect', 'channel', 'drop_pay', 'expires_at', 'items', 'km', 'km_pay', 'offered_at', 'order_id',
                     'order_number', 'pay', 'seconds_left', 'status', 'store', 'store_kind', 'tip'] then
    raise exception 'offer keys wrong: %', v_keys;
  end if;
  if f::text ~* '(302|Sai Residency|12th Main|Offer Test Person|919888877777|17\.45|78\.39)' then
    raise exception 'offer shows personal details: %', f;
  end if;
  -- Another rider does not see it; a customer is refused.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  if exists (select 1 from jsonb_array_elements(public.rider_my_offers()) x where x->>'order_id' = v_o1::text) then
    raise exception 'another rider sees the offer';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rider_my_offers();
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;

  -- ---------------------------------------------------------------------------------------------
  -- An offer with a tip: the tip already given, the same pay rule.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.addresses set line2 = null where id = v_addr;
  -- Rider A is free again (one order at a time while it is offered).
  update public.orders set status = 'cancelled' where id = v_o1;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod', null, 2000)->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o2) is distinct from v_a then raise exception 'tip order not given to rider A'; end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  f := (select x from jsonb_array_elements(public.rider_my_offers()) x where x->>'order_id' = v_o2::text);
  select * into l from public.rider_tab_lines where order_id = v_o2 and rider_id = v_a and status <> 'void';
  -- No "Area, street": the city.
  if f is null or (f->>'tip')::bigint <> 2000 or l.tip <> 2000 or (f->>'pay')::bigint <> l.pay or (f->>'km')::numeric <> v_km
     or f->>'area' is distinct from (select nullif(btrim(address_snapshot->>'city'), '') from public.orders where id = v_o2) then
    raise exception 'offer with a tip wrong: %', f;
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- Without a tab line yet: the same rule on today's rates for the rider's bike; the minimum when higher.
  -- A shop's own rider (no tab): the distance and the tip, no pay.
  -- ---------------------------------------------------------------------------------------------
  t := core.rider_offer_trip(v_o1, v_b);
  if (t->>'km')::numeric <> v_km or (t->>'pay')::bigint <> greatest(3500, 2500 + round(900 * v_km)::bigint) then
    raise exception 'own bike without a line wrong: %', t;
  end if;
  insert into public.rider_vehicles (rider_id, vehicle) values (v_b, 'company');
  t := core.rider_offer_trip(v_o1, v_b);
  if (t->>'drop_pay')::bigint <> 2500 or (t->>'km_pay')::bigint <> round(300 * v_km)::bigint
     or (t->>'pay')::bigint <> greatest(3000, 2500 + round(300 * v_km)::bigint) then
    raise exception 'our bike without a line wrong: %', t;
  end if;
  update public.rider_pay_rates set company_minimum = 90000 where id;
  t := core.rider_offer_trip(v_o1, v_b);
  if (t->>'pay')::bigint <> 90000 or (t->>'drop_pay')::bigint + (t->>'km_pay')::bigint >= 90000 then
    raise exception 'the minimum not used: %', t;
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_c, 'delivery');
  t := core.rider_offer_trip(v_o2, v_c);
  if (t->>'km')::numeric <> v_km or t->'pay' <> 'null'::jsonb or t->'drop_pay' <> 'null'::jsonb or (t->>'tip')::bigint <> 2000 then
    raise exception 'a shop''s own rider wrong: %', t;
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- The area name only: the first part of "Area, street" without a digit, else the city.
  -- ---------------------------------------------------------------------------------------------
  if core.offer_area_name('{"line2": "Kukatpally, Hyderabad", "city": "Hyderabad"}') <> 'Kukatpally'
     or core.offer_area_name('{"line2": "12th Main Road, Indiranagar", "city": "Bengaluru"}') <> 'Indiranagar'
     or core.offer_area_name('{"line2": "Flat 4B", "city": "Hyderabad"}') <> 'Hyderabad'
     or core.offer_area_name('{"line2": "  ", "city": "Hyderabad"}') <> 'Hyderabad'
     or core.offer_area_name('{"line2": "Sector 21", "city": "500072"}') is not null
     or core.offer_area_name('{}') is not null then
    raise exception 'area names wrong';
  end if;

  -- Only the offer reads these; nobody calls them directly.
  if has_function_privilege('authenticated', 'core.rider_offer_trip(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'core.offer_area_name(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.rider_my_offers()', 'execute') then
    raise exception 'offer helpers callable';
  end if;
end;
$$;
rollback;
