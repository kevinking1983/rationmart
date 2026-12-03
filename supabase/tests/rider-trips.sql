-- Runs after smoke.sql. 10-minute trips and riders who do both (0071): orders from one store with
-- drops close together and the same way go on one rider's trip (up to the most per trip, within
-- the bike's weight, each by its promised time, at most the extra minutes later); only riders who
-- do 10-minute work get 10-minute orders; a rider's 2-day orders do not make them busy; a rider
-- rostered for a 2-day slot gets no new 10-minute orders from 30 minutes before its pickup until
-- the route is done, and before that only ones they finish in time. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  -- The dark store serving the customer's pin (earlier tests add stores near RATION Central).
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_slat double precision := (select lat from public.stores where id = (select id from public.find_serving_location('dark_store', 12.975, 77.60)));
  v_slng double precision := (select lng from public.stores where id = (select id from public.find_serving_location('dark_store', 12.975, 77.60)));
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid;
  v_o uuid[] := '{}';
  v_id uuid;
  v_w uuid;
  v_slot_start timestamptz;
  v_day date;
  v_two uuid;
  v_plan uuid;
  k integer;

begin
  if v_admin is null or v_a is null or v_store is null or v_addr is null or not (select auto_assign_riders from public.stores where id = v_store) then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;
  delete from public.rider_locations where rider_id in (v_a, v_b, v_c);
  -- a nearest, then b, then c; all at the store.
  insert into public.rider_locations (rider_id, lat, lng, is_online) values
    (v_a, v_slat + 0.0001, v_slng, true), (v_b, v_slat + 0.0003, v_slng, true), (v_c, v_slat + 0.0006, v_slng, true);
  v_dal := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
             where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 order by p.name limit 1);

  -- Six orders; drops set by hand: 1 km north, 1.3 km north, 1 km south, 1.2 km north, 1.1 km north, 0.9 km north.
  for k in 1 .. 6 loop
    v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    update public.orders set promised_at = now() + interval '25 minutes',
           address_snapshot = address_snapshot || jsonb_build_object('lat', v_slat + (array[0.009, 0.0117, -0.009, 0.0108, 0.0099, 0.0081])[k], 'lng', v_slng)
     where id = v_id;
    perform public.advance_order(v_id, 'accepted', null, null);
    v_o := v_o || v_id;
  end loop;

  -- 5. The first goes to the nearest rider; the second, close by and the same way, joins that trip.
  perform public.advance_order(v_o[1], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[1]) <> v_a then raise exception 'first order not to the nearest rider'; end if;
  perform public.advance_order(v_o[2], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[2]) <> v_a then raise exception 'close order did not join the trip'; end if;
  if not exists (select 1 from public.order_events where order_id = v_o[2] and note like 'Rider assigned automatically, on one trip with 1 other order%') then
    raise exception 'grouping not logged';
  end if;
  -- The other way: a free rider.
  perform public.advance_order(v_o[3], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[3]) <> v_b then raise exception 'order the other way joined the trip'; end if;
  -- Most per trip: 2 here, so the next one does not join a's trip (it goes to c, the free rider).
  update public.delivery_rules set group_max = 2 where id;
  perform public.advance_order(v_o[4], 'ready', null, null);
  if (select rider_id from public.orders where id = v_o[4]) <> v_c then raise exception 'trip went over the most per trip: %', (select rider_id from public.orders where id = v_o[4]); end if;
  update public.delivery_rules set group_max = 3 where id;
  -- Its promised time cannot be kept on a's trip (due in 3 minutes): not grouped, and nobody is free.
  update public.orders set promised_at = now() + interval '3 minutes' where id = v_o[5];
  perform public.advance_order(v_o[5], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[5]) is not null then raise exception 'grouped although late'; end if;
  -- An order already on the trip would arrive more than the extra minutes later: not grouped.
  update public.orders set promised_at = now() + interval '25 minutes', status = 'accepted' where id = v_o[5];
  update public.delivery_rules set group_extra_min = 0 where id;
  -- o6 is nearer the store than a's two drops: it goes first and makes theirs later.
  perform public.advance_order(v_o[6], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[6]) = v_a then raise exception 'grouped although it delays an order on the trip'; end if;
  update public.delivery_rules set group_extra_min = 5 where id;
  -- With the extra minutes allowed it joins; grouping off: never.
  update public.orders set status = 'accepted', rider_id = null where id = v_o[6];
  update public.delivery_rules set group_on = false where id;
  perform public.advance_order(v_o[6], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[6]) = v_a then raise exception 'grouped with grouping off'; end if;
  update public.delivery_rules set group_on = true where id;
  update public.orders set status = 'accepted', rider_id = null where id = v_o[6];
  perform public.advance_order(v_o[6], 'packing', null, null);
  if (select rider_id from public.orders where id = v_o[6]) <> v_a then raise exception 'did not join with extra minutes allowed'; end if;
  -- A trip that has left takes nobody new.
  if core.open_trip(v_a, v_store) is null or cardinality(core.open_trip(v_a, v_store)) <> 3 then raise exception 'open trip wrong'; end if;
  update public.orders set status = 'picked_up' where id = v_o[1];
  if core.open_trip(v_a, v_store) is not null then raise exception 'a trip that left is still open'; end if;

  -- Clear the board for the rest.
  update public.orders set status = 'cancelled' where id = any (v_o);

  -- Only riders who do 10-minute work: c drives an auto (2-day only) now.
  perform public.admin_set_rider_work(v_c, 'auto', false, true);
  update public.rider_locations set lat = v_slat, lng = v_slng where rider_id = v_c;  -- nearest of all
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_id, 'packing', null, null);
  if (select rider_id from public.orders where id = v_id) = v_c then raise exception 'auto got a 10-minute order'; end if;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  update public.orders set rider_id = null, status = 'ready' where id = v_id;
  begin
    perform public.rider_claim_order(v_id);
    raise exception 'auto claimed a 10-minute order';
  exception when others then if sqlerrm <> 'NOT_TEN_MIN_RIDER' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where id = v_id;
  update public.rider_locations set is_online = false where rider_id = v_c;

  -- 6. a does both. A 2-day order on a (released, slot later this week) does not make a busy.
  perform public.admin_set_rider_work(v_a, 'bike', true, true);
  -- (one of the cancelled orders above, made a 2-day order of the godown)
  v_two := v_o[3];
  update public.orders set store_id = v_gd, channel = 'two_day', slot_start = date_trunc('hour', now()) + interval '3 days',
         slot_end = date_trunc('hour', now()) + interval '3 days 3 hours' where id = v_two;
  update public.orders set rider_id = v_a, status = 'accepted' where id = v_two;
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_id, 'packing', null, null);
  if (select rider_id from public.orders where id = v_id) <> v_a then raise exception 'a 2-day order made the rider busy for 10-minute work'; end if;
  update public.orders set status = 'cancelled' where id = v_id;

  -- A shift whose pickup is 40 minutes away (slot starts in 70; riders leave 30 before).
  v_slot_start := date_trunc('minute', now()) + interval '70 minutes';
  v_day := (v_slot_start at time zone 'Asia/Kolkata')::date;
  if (v_slot_start at time zone 'Asia/Kolkata')::time >= '23:00' then
    raise notice 'rider-trips: the conflict checks need a slot starting before 23:00 India time; skipped';
  else
    insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity)
    values (v_gd, (v_slot_start at time zone 'Asia/Kolkata')::time, (v_slot_start at time zone 'Asia/Kolkata')::time + interval '1 hour', 10)
    returning id into v_w;
    insert into public.rider_shifts (store_id, window_id, day, rider_id) values (v_gd, v_w, v_day, v_a);
    if (core.rider_two_day_hold(v_a)).pickup_at <> v_slot_start - interval '30 minutes' then raise exception 'hold wrong: %', to_jsonb(core.rider_two_day_hold(v_a)); end if;

    -- Before the 30 minutes: only an order a can finish and be back at the godown by the pickup.
    -- GD01 is about 9 km from the store: a trip from the store does not leave time to get there.
    if core.rider_two_day_allows(v_a, now() + interval '5 minutes', 12.98, 77.5946) then raise exception 'allowed a trip that misses the pickup'; end if;
    v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    perform public.advance_order(v_id, 'packing', null, null);
    if (select rider_id from public.orders where id = v_id) <> v_b then raise exception 'rider due at the godown got a 10-minute order'; end if;
    update public.orders set status = 'cancelled' where id = v_id;
    -- With the godown next to the drop, a can do it in time.
    update public.stores set lat = 12.981, lng = 77.5946 where id = v_gd;
    if not core.rider_two_day_allows(v_a, now() + interval '5 minutes', 12.98, 77.5946) then raise exception 'refused a trip that fits before the pickup'; end if;
    -- From 30 minutes before the pickup (setting): nothing, wherever it is.
    update public.delivery_rules set conflict_min = 45 where id;
    if core.rider_two_day_allows(v_a, now() + interval '1 minute', 12.981, 77.5946) then raise exception '10-minute work inside the conflict time'; end if;
    v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    perform public.advance_order(v_id, 'accepted', null, null);
    update public.orders set status = 'ready' where id = v_id;
    perform set_config('request.jwt.claim.sub', v_a::text, true);
    update public.orders set rider_id = null where id = v_id;
    begin
      perform public.rider_claim_order(v_id);
      raise exception 'claimed inside the conflict time';
    exception when others then if sqlerrm <> 'TWO_DAY_SOON' then raise; end if; end;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    update public.orders set status = 'cancelled' where id = v_id;

    -- The route released with no stops for a: free again. With stops: held until they are done.
    v_plan := core.two_day_plan_save(v_gd, v_slot_start, '{"travel": "osrm", "routes": []}', v_admin);
    perform core.two_day_release(v_plan, v_admin);
    if (core.rider_two_day_hold(v_a)).pickup_at is not null then raise exception 'released plan without stops still holds the rider'; end if;
    update public.orders set status = 'accepted', rider_id = v_a, slot_start = v_slot_start, slot_end = v_slot_start + interval '1 hour' where id = v_two;
    if (core.rider_two_day_hold(v_a)).pickup_at is null then raise exception 'open 2-day stops do not hold the rider'; end if;
    update public.orders set status = 'delivered', delivered_at = now() where id = v_two;
    if (core.rider_two_day_hold(v_a)).pickup_at is not null then raise exception 'finished route still holds the rider'; end if;
    -- A 10-minute-only rider is never held by a roster.
    perform public.admin_set_rider_work(v_a, 'bike', true, false);
    update public.orders set status = 'accepted' where id = v_two;
    if (core.rider_two_day_hold(v_a)).pickup_at is not null then raise exception '10-minute rider held by 2-day work'; end if;
  end if;

  if has_function_privilege('authenticated', 'core.trip_etas(uuid, double precision, double precision, uuid[])', 'execute')
     or has_function_privilege('authenticated', 'public.auto_assign_rider(uuid)', 'execute') then
    raise exception 'trip functions open to apps';
  end if;
  raise notice 'rider-trips: ok';
end $$;
rollback;
