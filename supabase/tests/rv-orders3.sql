-- Review rv-orders3 (0199), pause of 6 Dec 2026: orders, stock and delivery in this pause's code. Runs after smoke.sql.
-- 1. A 2-day slot change waits for a booking in the same slot (place_order's lock key), so the two cannot overfill it.
-- 2. A plan made before the cut-off and released later does not give its old slot's rider an order moved to another slot.
-- 3. While a redelivery offer waits after nobody was home, the customer and the share link no longer see the rider's
--    live position (the store's staff still do).
-- 4. Stock > Recall lists the orders packed but not delivered yet at a store with units of the recalled stock.
-- Everything is rolled back (the second session of part 1 only holds a lock).
\set ON_ERROR_STOP on
create extension if not exists dblink schema extensions;
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_day date := (now() at time zone 'Asia/Kolkata')::date + 2;
  v_w9 uuid;
  v_slot timestamptz;
  v_slot2 timestamptz;
  v_p uuid;
  v_items jsonb;
  v_o1 uuid;
  v_o2 uuid;
  v_o3 uuid;
  v_o4 uuid;
  v_plan uuid;
  v_token text := md5('rv-orders3-share');
  c text := format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres', current_setting('port'), current_database());
  v_err text;
  v jsonb;
  n integer;
begin
  if v_admin is null or v_staff is null or v_a is null or v_b is null or v_gd is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  select id into v_w9 from public.delivery_slot_windows where store_id = v_gd and start_time = '09:00';
  v_slot := (v_day + time '09:00') at time zone 'Asia/Kolkata';
  v_slot2 := ((v_day + 1) + time '09:00') at time zone 'Asia/Kolkata';
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;
  update public.orders set status = 'cancelled' where store_id = v_gd and slot_start >= now();
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_rider_work(v_a, 'bike', true, true);
  perform public.admin_set_rider_work(v_b, 'auto', false, true);
  perform public.admin_set_slots_from_roster(v_gd, true);
  perform public.admin_roster_set(v_w9, v_day, v_a, true);
  perform public.admin_roster_set(v_w9, v_day, v_b, true);
  perform public.admin_roster_set(v_w9, v_day + 1, v_a, true);
  perform public.admin_roster_set(v_w9, v_day + 1, v_b, true);
  update public.delivery_slot_windows set capacity = 30 where id = v_w9;
  insert into public.store_members (store_id, user_id, role) values (v_gd, v_staff, 'staff') on conflict do nothing;
  perform public.admin_set_two_day_rules('{"slot_change_on": true}');
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_gd
   where p.orderable and p.is_active and p.price > 0 and i.listed and i.quantity - i.reserved >= 20 order by p.slug limit 1;
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1));
  perform set_config('request.jwt.claim.sub', '', true);
  v_o1 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_o2 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_o3 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_o4 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';

  -- ------------------------------------------------------------------ 1. One slot lock for bookings and moves
  -- Another session books into the next day's slot and holds place_order's lock for it: the move must wait for it.
  perform extensions.dblink_connect('rvo3_book', c);
  perform x.l from extensions.dblink('rvo3_book', format('select pg_advisory_lock(%s)::text', hashtext(v_gd::text || v_slot2::text))) as x(l text);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform set_config('lock_timeout', '300ms', true);
    perform public.order_change_slot(v_o3, v_slot2);
    v_err := 'moved';
  exception when lock_not_available then v_err := 'waited';
  end;
  perform set_config('lock_timeout', '0', true);
  perform x.l from extensions.dblink('rvo3_book', format('select pg_advisory_unlock(%s)::text', hashtext(v_gd::text || v_slot2::text))) as x(l text);
  perform extensions.dblink_disconnect('rvo3_book');
  if v_err <> 'waited' then
    raise exception 'a slot change did not wait for a booking in the same slot (its own lock key)';
  end if;
  if (select slot_start from public.orders where id = v_o3) <> v_slot then raise exception 'o3 moved'; end if;

  -- ------------------------------------------------------------------ 2. A plan made early, then a slot change
  -- Staff make the 9 am plan now, before the cut-off ("Make the plan now"): o1 and o2 on rider a.
  v_plan := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'osrm', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_o1, 'eta', v_slot + interval '20 minutes'), jsonb_build_object('order_id', v_o2, 'eta', v_slot + interval '40 minutes'))))), v_admin);
  -- The customer moves o1 to the next day before the cut-off (no rider yet: allowed).
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.order_change_slot(v_o1, v_slot2);
  -- The plan goes to the riders at its time.
  perform set_config('request.jwt.claim.sub', '', true);
  n := core.two_day_release(v_plan, null);
  if (select rider_id from public.orders where id = v_o1) is not null then
    raise exception 'the old slot''s rider was given an order its customer moved to another slot';
  end if;
  if (select rider_id from public.orders where id = v_o2) is distinct from v_a or n <> 1 then
    raise exception 'the order still in the slot was not given its rider (% given)', n;
  end if;
  if exists (select 1 from public.notify_sends where order_id = v_o1 and kind = 'delivery_window') then
    raise exception 'the moved order was told the old slot''s window';
  end if;

  -- ------------------------------------------------------------------ 3. The rider's position while the offer waits
  update public.orders set rider_id = v_b where id = v_o4;
  perform public.advance_order(v_o4, 'out_for_delivery', v_admin, null);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_b, 12.97, 77.59, true)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, is_online = true, updated_at = now();
  insert into public.order_shares (order_id, user_id, token_hash) values (v_o4, v_user, core.token_hash(v_token));
  -- On the way: the customer sees the rider (row rule), and so does the share link.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.rider_locations where rider_id = v_b;
  execute 'reset role';
  if n <> 1 or public.share_track(v_token)->'rider' = 'null'::jsonb or public.track_route_points(v_o4) is null then
    raise exception 'on the way, the customer does not see the rider';
  end if;
  -- Nobody home: the offer is made; the rider moves on to other drops.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.order_door (order_id, rider_id, arrived_at, gave_up_at, gave_up_kind) values (v_o4, v_b, now() - interval '20 minutes', now(), 'not_answering');
  if not exists (select 1 from public.two_day_redeliveries where order_id = v_o4 and chosen_at is null) then raise exception 'no offer made'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.rider_locations where rider_id = v_b;
  execute 'reset role';
  if n <> 0 then raise exception 'the customer still sees the rider while the redelivery offer waits'; end if;
  v := public.share_track(v_token);
  if v->'rider' <> 'null'::jsonb or v->'stops_before' <> 'null'::jsonb or public.track_route_points(v_o4) is not null then
    raise exception 'the share link still shows the rider while the redelivery offer waits: %', v;
  end if;
  -- The godown's staff still see their rider.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.rider_locations where rider_id = v_b;
  execute 'reset role';
  if n <> 1 then raise exception 'the store''s staff lost their rider'; end if;
  -- The helper tells nothing of someone else's order.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if public.order_rider_kept_back(v_o4) then raise exception 'the helper answered for another person''s order'; end if;
  if has_function_privilege('anon', 'public.order_rider_kept_back(uuid)', 'execute')
     or has_function_privilege('authenticated', 'core.redelivery_waiting(uuid)', 'execute') then
    raise exception 'grants wrong';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'rv-orders3 (2-day): ok';
end $$;
rollback;

-- ------------------------------------------------------------------ 4. Recall: packed, not delivered yet
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  p uuid;
  v_s uuid;
  v_s2 uuid;
  c1 uuid;
  o_ready uuid; o_out uuid; o_placed uuid; o_other uuid;
  n_ready text; n_out text;
  v_influx text;
  v jsonb;
  v_recall uuid;
begin
  perform set_config('ration.any_hours', 'on', true);
  select pr.id into p from public.products pr
   where pr.is_active and pr.group_id is null and pr.owner_store_id is null and pr.cold_chain is null and not pr.is_basin
     and not exists (select 1 from public.stock_movements m where m.product_id = pr.id and m.kind = 'intake')
   order by pr.name desc, pr.id limit 1;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('RV3 Store', 'RV3S', 'Market', 23.71, 88.71, 5000, 'dark_store', '00:00', '00:00') returning id into v_s;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('RV3 Other Store', 'RV3T', 'Market', 23.72, 88.72, 5000, 'dark_store', '00:00', '00:00') returning id into v_s2;
  insert into auth.users (phone) values ('919999919901') returning id into c1;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(p_store_id => v_s, p_product_id => p, p_kind => 'intake', p_quantity => 10, p_reference => 'PO-RV3-1', p_unit_cost => 4000);
  select m.influx_id into v_influx from public.stock_movements m where m.store_id = v_s and m.product_id = p and m.kind = 'intake' order by m.created_at desc limit 1;
  -- Packed and waiting, out with a rider, only placed (not packed yet), and one at a store without this delivery.
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel)
  values (c1, v_s, '{"area": "Market"}', 'ready', 'cod', 10000, 10000, 'ten_min') returning id, order_number into o_ready, n_ready;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel)
  values (c1, v_s, '{"area": "Market"}', 'out_for_delivery', 'cod', 10000, 10000, 'ten_min') returning id, order_number into o_out, n_out;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel)
  values (c1, v_s, '{"area": "Market"}', 'placed', 'cod', 10000, 10000, 'ten_min') returning id into o_placed;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel)
  values (c1, v_s2, '{"area": "Market"}', 'ready', 'cod', 10000, 10000, 'ten_min') returning id into o_other;
  insert into public.order_items (order_id, product_id, name, unit_label, mrp, unit_price, quantity, line_total)
  select o, p, (select name from public.products where id = p), (select unit_label from public.products where id = p), 5000, 5000, q, 5000 * q
    from (values (o_ready, 2), (o_out, 1), (o_placed, 1), (o_other, 1)) x (o, q);

  v := public.admin_recall_find(p, v_influx);
  if jsonb_array_length(v->'orders') <> 0 then raise exception 'an order not delivered counted as received: %', v->'orders'; end if;
  if (select array_agg(x->>'order_number' order by x->>'order_number') from jsonb_array_elements(v->'not_delivered') x)
     is distinct from (select array_agg(z order by z) from unnest(array[n_ready, n_out]) z)
     or (v->'totals'->>'not_delivered')::int <> 2 then
    raise exception 'the packed orders not delivered yet are not listed: %', v->'not_delivered';
  end if;
  if (select (x->>'quantity')::int from jsonb_array_elements(v->'not_delivered') x where x->>'order_number' = n_ready) <> 2
     or exists (select 1 from jsonb_array_elements(v->'not_delivered') x where x ? 'phone') then
    raise exception 'the packed orders'' lines are wrong: %', v->'not_delivered';
  end if;
  -- Once blocked (the units held), the recall's page still lists them.
  v_recall := public.admin_recall_block(p, v_influx, null, null, 'Supplier recall: test');
  v := public.admin_recall(v_recall);
  if jsonb_array_length(v->'not_delivered') <> 2 then raise exception 'after the block the packed orders are gone: %', v->'not_delivered'; end if;
  raise notice 'rv-orders3 (recall): ok';
end $$;
rollback;
