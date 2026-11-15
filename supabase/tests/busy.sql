-- Runs after smoke.sql. The delivery promise range and the busy rule (0081). Rolled back.
-- A. The promise is a range per dark store; an order's promised time is its end.
-- B. No rider online: new 10-minute orders and photo lists are refused (NO_RIDERS:15); one rider
--    online opens them again by itself.
-- C. Over 3 open orders per rider the promise stretches (20–25, promised time at 25 minutes); over
--    5 they pause (RIDERS_BUSY:10); a second rider or orders finishing reopen them.
-- D. Admins, Console 2 (ration.any_hours) and restores are not held to it; 2-day and B2B never are.
-- E. Every change is in the busy log (from, to, reason, counts); the rule switched off is normal.
-- F. Only admins change the rule (BAD_RULES, BAD_REQUEST); only admins read the log; customers
--    and visitors read the state, without the counts.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_r1 uuid := (select id from public.profiles where phone = '919999900011');
  v_r2 uuid := (select id from public.profiles where phone = '919999900012');
  v_test uuid := (select id from public.stores where code = 'TEST01');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_rt uuid := (select id from public.stores where code = 'RT01');
  v_store uuid;
  v_addr uuid;
  v_gd_addr uuid;
  v_product uuid;
  v_gd_product uuid;
  v_slot timestamptz;
  v_orders uuid[] := '{}';
  v_id uuid;
  v_err text;
  v_row record;
  v_log text[];
  v_rules jsonb;
  k integer;
begin
  if v_admin is null or v_staff is null or v_user is null or v_r1 is null or v_r2 is null or v_test is null or v_gd is null or v_rt is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  -- The rule starts off (an admin switches it on once riders' apps report).
  if (select is_on from public.busy_rules) then raise exception 'the busy rule should start off'; end if;
  update public.profiles set role = 'rider' where id in (v_r1, v_r2);
  delete from public.store_members where user_id in (v_r1, v_r2);
  delete from public.rider_vehicles where rider_id in (v_r1, v_r2);
  update public.rider_locations set is_online = false;
  update public.busy_rules set is_on = true, stretch_per_rider = 3, pause_per_rider = 5, stretch_from_min = 20, stretch_to_min = 25,
                               busy_retry_min = 10, no_riders_retry_min = 15;

  -- A dark store of our own far from everything else; the nationwide test store closed so it serves.
  update public.stores set is_open = false where id = v_test;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Busy A', 'BUSYA', 'A', 26.0, 86.0, 3000) returning id into v_store;
  select p.id into v_product from public.products p where p.is_active and p.orderable and p.owner_store_id is null order by p.name limit 1;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_product, 500, true)
    on conflict (store_id, product_id) do update set quantity = 500, listed = true;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '1 Busy Road', 'Darbhanga', 'BR', '846004', 26.0, 86.0) returning id into v_addr;
  if (select id from public.find_serving_location('dark_store', 26.0, 86.0)) is distinct from v_store then
    raise exception 'the new store should serve its point';
  end if;

  -- A. The range: a new store is 10–15; the start can never pass the end.
  if (select (promise_from_minutes, promised_minutes) from public.stores where id = v_store) is distinct from (10, 15) then
    raise exception 'a new dark store should promise 10–15 minutes, got %', (select (promise_from_minutes, promised_minutes) from public.stores where id = v_store);
  end if;
  if exists (select 1 from public.stores where kind = 'dark_store' and promise_from_minutes > promised_minutes) then
    raise exception 'a store whose range starts after it ends';
  end if;
  begin
    update public.stores set promise_from_minutes = 20 where id = v_store;
    raise exception 'a range starting after its end was saved';
  exception when check_violation then null;
  end;

  -- B. No rider online: paused, and customers are told why and when to look again.
  select * into v_row from public.store_busy_states(array[v_store]);
  if v_row.state <> 'paused_no_riders' or v_row.retry_minutes <> 15 or v_row.promise_from <> 10 or v_row.promise_to <> 15 then
    raise exception 'no rider online should pause with 15 minutes to wait: %', row_to_json(v_row);
  end if;
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null);
    raise exception 'expected NO_RIDERS';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NO_RIDERS:15' then raise exception 'expected NO_RIDERS:15, got %', v_err; end if;
  end;
  -- A photo list to the store is refused the same way.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.create_photo_request(v_store, v_addr, array[v_user::text || '/busy.jpg'], null, 'cod', null);
    raise exception 'expected NO_RIDERS (photo list)';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NO_RIDERS:15' then raise exception 'photo list: expected NO_RIDERS:15, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  -- A rider far away does not count; one at the store opens it again by itself.
  delete from public.rider_locations where rider_id in (v_r1, v_r2);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_r1, 27.0, 86.0, true);
  if (select state from public.store_busy_states(array[v_store])) <> 'paused_no_riders' then
    raise exception 'a rider 100 km away should not count';
  end if;
  update public.rider_locations set lat = 26.001, lng = 86.0 where rider_id = v_r1;
  -- (moving does not write the log; asking does)
  if (select state from public.store_busy_states(array[v_store])) <> 'normal' then
    raise exception 'one rider online and no orders should be normal';
  end if;
  -- A rider whose app stopped reporting 10 minutes ago is not online.
  update public.rider_locations set updated_at = now() - interval '11 minutes' where rider_id = v_r1;
  if (select state from public.store_busy_states(array[v_store])) <> 'paused_no_riders' then
    raise exception 'a rider not heard from for 11 minutes should not count';
  end if;
  update public.rider_locations set updated_at = now() where rider_id = v_r1;
  -- A rider who does only 2-day work does not count.
  insert into public.rider_vehicles (rider_id, vehicle_type, ten_min, two_day) values (v_r1, 'van', false, true);
  if core.store_online_riders(v_store) <> 0 then raise exception 'a 2-day-only rider counted'; end if;
  delete from public.rider_vehicles where rider_id = v_r1;
  if (select state from public.store_busy_states(array[v_store])) <> 'normal' then raise exception 'should be normal again'; end if;

  -- C. Orders: 3 per rider is normal (promised at the end of 10–15), the 4th makes it stretched.
  for k in 1 .. 4 loop
    v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    if (select promised_at from public.orders where id = v_id) <> now() + interval '15 minutes' then
      raise exception 'order % should be promised at the end of the range (15 minutes)', k;
    end if;
    v_orders := v_orders || v_id;
  end loop;
  select * into v_row from public.store_busy_states(array[v_store]);
  if v_row.state <> 'stretched' or v_row.promise_from <> 20 or v_row.promise_to <> 25 or v_row.retry_minutes is not null then
    raise exception '4 open orders for 1 rider should stretch to 20–25: %', row_to_json(v_row);
  end if;
  -- Stretched: still taken, promised at 25 minutes. The 6th order makes it paused.
  for k in 5 .. 6 loop
    v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    if (select promised_at from public.orders where id = v_id) <> now() + interval '25 minutes' then
      raise exception 'stretched order % should be promised at 25 minutes', k;
    end if;
    v_orders := v_orders || v_id;
  end loop;
  select * into v_row from public.store_busy_states(array[v_store]);
  if v_row.state <> 'paused_busy' or v_row.retry_minutes <> 10 then
    raise exception '6 open orders for 1 rider should pause with 10 minutes to wait: %', row_to_json(v_row);
  end if;
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null);
    raise exception 'expected RIDERS_BUSY';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'RIDERS_BUSY:10' then raise exception 'expected RIDERS_BUSY:10, got %', v_err; end if;
  end;
  -- Waiting for an online payment does not count until it is paid.
  if core.store_open_ten_min(v_store) <> 6 then raise exception 'open orders: %', core.store_open_ten_min(v_store); end if;

  -- D. An admin's own order, Console 2's (any_hours) and a restore go through while paused.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.orders set status = 'cancelled' where id = v_id;
  perform set_config('ration.any_hours', 'on', true);
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform set_config('ration.any_hours', '', true);
  update public.orders set status = 'cancelled' where id = v_id;
  perform set_config('ration.restoring', 'on', true);
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform set_config('ration.restoring', '', true);
  update public.orders set status = 'cancelled' where id = v_id;

  -- A second rider: 6 orders for 2 riders is normal again, by itself.
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_r2, 26.0, 86.002, true);
  select * into v_row from public.store_busy_states(array[v_store]);
  if v_row.state <> 'normal' or v_row.promise_to <> 15 then raise exception 'two riders, 6 orders should be normal: %', row_to_json(v_row); end if;
  -- The second rider goes offline: paused again (written as it happens).
  update public.rider_locations set is_online = false where rider_id = v_r2;
  if (select state from public.store_busy_now where store_id = v_store) <> 'paused_busy' then
    raise exception 'a rider going offline should be written at once';
  end if;
  -- Orders finishing reopen it: delivered and cancelled ones do not count.
  update public.orders set status = 'delivered', delivered_at = now() where id = v_orders[1];
  if (select state from public.store_busy_now where store_id = v_store) <> 'stretched' then
    raise exception 'one order delivered (5 open) should be stretched, got %', (select state from public.store_busy_now where store_id = v_store);
  end if;
  update public.orders set status = 'cancelled' where id in (v_orders[2], v_orders[3]);
  if (select state from public.store_busy_now where store_id = v_store) <> 'normal' then
    raise exception '3 open orders for 1 rider should be normal, got %', (select state from public.store_busy_now where store_id = v_store);
  end if;

  -- E. The log: every change, in order, with its reason and counts.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select array_agg(l.from_state || '>' || l.to_state || ':' || l.reason order by l.at, l.id) into v_log
    from public.admin_store_busy_log(v_store) l;
  if v_log is distinct from array[
       'normal>paused_no_riders:no_riders', 'paused_no_riders>normal:clear', 'normal>paused_no_riders:no_riders', 'paused_no_riders>normal:clear',
       'normal>stretched:over_stretch', 'stretched>paused_busy:over_pause', 'paused_busy>normal:clear', 'normal>paused_busy:over_pause',
       'paused_busy>stretched:over_stretch', 'stretched>normal:clear'] then
    raise exception 'busy log: %', v_log;
  end if;
  select * into v_row from public.admin_store_busy_log(v_store) l where l.to_state = 'stretched' order by l.at, l.id limit 1;
  if v_row.open_orders <> 4 or v_row.riders <> 1 or v_row.per_rider_limit <> 3 or v_row.store_code <> 'BUSYA' then
    raise exception 'the stretched entry should hold 4 orders, 1 rider, limit 3: %', row_to_json(v_row);
  end if;
  select * into v_row from public.admin_store_busy_now() n where n.store_id = v_store;
  if v_row.state <> 'normal' or v_row.open_orders <> 3 or v_row.riders <> 1 or v_row.promise_to <> 15 then
    raise exception 'store now: %', row_to_json(v_row);
  end if;

  -- D. 2-day and B2B are never held to it, with no rider online anywhere.
  update public.rider_locations set is_online = false;
  if (select state from public.store_busy_now where store_id = v_store) <> 'paused_no_riders' then raise exception 'riders offline: not paused'; end if;
  if exists (select 1 from public.store_busy_states(array[v_gd, v_rt]) b where b.state <> 'normal') then
    raise exception '2-day and B2B locations should never be busy';
  end if;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '2 Busy Road', 'Bengaluru', 'KA', '560001', 12.975, 77.60) returning id into v_gd_addr;
  select a.slot_start into v_slot from public.available_slots(v_gd) a where a.remaining > 0 order by a.slot_start limit 1;
  select p.id into v_gd_product from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_gd
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 5 order by p.name limit 1;
  perform set_config('request.jwt.claim.sub', '', true);
  if v_slot is null or v_gd_product is null then raise exception 'no 2-day slot or product to order'; end if;
  v_id := (public.place_order(v_user, v_gd, v_gd_addr, jsonb_build_array(jsonb_build_object('product_id', v_gd_product, 'quantity', 1)), 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  if (select channel from public.orders where id = v_id) <> 'two_day' then raise exception 'not a 2-day order'; end if;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Busy Cafe"}'::jsonb) returning id into v_id;
  if (select channel from public.orders where id = v_id) <> 'b2b' then raise exception 'not a B2B order'; end if;

  -- E. The rule switched off: normal, written as such, and orders go through.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_rules := public.admin_set_busy_rules('{"is_on": false}'::jsonb);
  if (v_rules->>'is_on')::boolean or (select state from public.store_busy_now where store_id = v_store) <> 'normal'
     or (select reason from public.store_busy_log where store_id = v_store order by at desc, id desc limit 1) <> 'rule_off' then
    raise exception 'switching the rule off should make every store normal';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod', null, 0, null);

  -- F. The rule: admins only, checked.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_rules := public.admin_set_busy_rules('{"is_on": true, "stretch_per_rider": 2.5, "stretch_from_min": 15, "stretch_to_min": 30, "busy_retry_min": 5}'::jsonb);
  if (v_rules->>'stretch_per_rider')::numeric <> 2.5 or (v_rules->>'stretch_to_min')::int <> 30 or (v_rules->>'pause_per_rider')::numeric <> 5
     or v_rules->>'updated_by' <> v_admin::text then
    raise exception 'rules not saved: %', v_rules;
  end if;
  foreach v_err in array array['{"stretch_from_min": 40}', '{"pause_per_rider": 2}', '{"busy_retry_min": 0}', '{"stretch_per_rider": "many"}'] loop
    begin
      perform public.admin_set_busy_rules(v_err::jsonb);
      raise exception 'bad rules saved: %', v_err;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'BAD_RULES' then raise exception 'expected BAD_RULES, got %', v_err; end if;
    end;
  end loop;
  begin
    perform public.admin_set_busy_rules('{"riders": 3}'::jsonb);
    raise exception 'an unknown rule was saved';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'expected BAD_REQUEST, got %', v_err; end if;
  end;
  foreach v_id in array array[v_staff, v_user] loop
    perform set_config('request.jwt.claim.sub', v_id::text, true);
    begin
      perform public.admin_set_busy_rules('{"is_on": false}'::jsonb);
      raise exception 'someone not an admin changed the rule';
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
    end;
    begin
      perform public.admin_store_busy_log();
      raise exception 'someone not an admin read the busy log';
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN (log), got %', v_err; end if;
    end;
  end loop;
  -- Staff read the rule (Delivery rules page); customers do not.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if (public.admin_busy_rules()->>'stretch_to_min')::int <> 30 then raise exception 'staff should read the rule'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if not has_function_privilege('anon', 'public.store_busy_states(uuid[])', 'execute')
     or has_function_privilege('anon', 'public.admin_busy_rules()', 'execute')
     or has_function_privilege('anon', 'public.admin_store_busy_log(uuid, date, date, integer)', 'execute')
     or has_table_privilege('authenticated', 'public.busy_rules', 'select')
     or has_table_privilege('authenticated', 'public.store_busy_log', 'insert') then
    raise exception 'grants are wrong';
  end if;
  begin
    perform public.store_busy_states(array_fill(v_store, array[21]));
    raise exception 'more than 20 stores at once were answered';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'expected BAD_REQUEST, got %', v_err; end if;
  end;
end $$;
rollback;
