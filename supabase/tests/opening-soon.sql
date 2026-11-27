-- Runs after the other tests. Applying before any store opens (0116):
-- A. "Opening soon": visitors read on/off, the city and the planned areas; only admins change it,
--    logged; while on, no dark store or godown serves anyone but the company owner.
-- B. The demo store ("Demo for reviewers"): one per kind; nobody but a reviewer login reaches it,
--    and a reviewer reaches it from anywhere and nothing else; riders who are not its own never
--    serve it; the busy rule never pauses it; its orders take Cashfree's test mode.
-- C. Reviewer logins: off by default, only configured numbers, codes kept hashed, weak codes
--    refused, wrong codes logged and locked after five, the wrong app refused; a delivery reviewer
--    becomes the demo store's partner with one test order waiting (code 1234); a reviewer number
--    gets no SMS; removing a login takes its invite and its demo membership away.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_central public.stores%rowtype := (select s from public.stores s where s.code = 'RC01');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_demo uuid;
  v_demo_godown uuid;
  v_cust_login uuid;
  v_rider_login uuid;
  v_cust_user uuid;
  v_rider_user uuid;
  v_other_rider uuid;
  v_r jsonb;
  v_s public.stores%rowtype;
  v_n integer;
  v_address uuid;
  v_order text;
  v_order_id uuid;
  v_ok boolean;
begin
  if v_admin is null or v_customer is null or v_central.id is null or v_dal is null or v_milk is null then
    raise exception 'test people, stores or products missing (run after smoke.sql and the seeds)';
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- A. Opening soon
  -- ---------------------------------------------------------------------------------------------
  v_r := public.opening_soon();
  if (v_r->>'on')::boolean or v_r->>'city' <> 'Hyderabad' or jsonb_array_length(v_r->'areas') <> 0 then
    raise exception 'opening soon should start off, in Hyderabad, with no areas: %', v_r;
  end if;
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_set_opening_soon(true, 'Hyderabad', array['Kondapur']);
    raise exception 'a customer changed opening soon';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- The customer's nearest store (the seed's) serves while it is off.
  if (public.find_serving_location('dark_store', v_central.lat, v_central.lng)).id is distinct from v_central.id then
    raise exception 'RATION Central should serve its own area while opening soon is off';
  end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  delete from public.admin_settings_log where setting in ('opening_soon', 'reviewer_logins');
  v_r := public.admin_set_opening_soon(true, '  Hyderabad ', array['Kondapur', ' Gachibowli ', 'kondapur', '', 'Madhapur']);
  if not (v_r->>'is_on')::boolean or v_r->>'city' <> 'Hyderabad' or v_r->'areas' <> '["Kondapur", "Gachibowli", "Madhapur"]'::jsonb then
    raise exception 'opening soon not saved as typed (trimmed, repeats once): %', v_r;
  end if;
  if (select count(*) from public.admin_settings_log where setting = 'opening_soon' and admin_id = v_admin) <> 1 then
    raise exception 'opening soon change not logged once under the admin';
  end if;
  perform public.admin_set_opening_soon(true, 'Hyderabad', array['Kondapur', 'Gachibowli', 'Madhapur']);
  if (select count(*) from public.admin_settings_log where setting = 'opening_soon') <> 1 then
    raise exception 'a save with no change was logged';
  end if;
  if (public.opening_soon()->>'on')::boolean is not true or public.opening_soon()->'areas'->>1 <> 'Gachibowli' then
    raise exception 'visitors do not read opening soon: %', public.opening_soon();
  end if;
  -- The owner (this admin) still sees the stores; a customer and a visitor see none.
  if (public.find_serving_location('dark_store', v_central.lat, v_central.lng)).id is distinct from v_central.id then
    raise exception 'the owner should still see the stores while opening soon is on';
  end if;
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  if (public.find_serving_location('dark_store', v_central.lat, v_central.lng)).id is not null
     or (public.find_serving_location('godown', v_central.lat, v_central.lng)).id is not null
     or exists (select 1 from public.serving_locations(v_central.lat, v_central.lng)) then
    raise exception 'a customer found a store while opening soon is on';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  if (public.opening_soon()->>'on')::boolean is not true then raise exception 'a visitor cannot read opening soon'; end if;
  if (public.find_serving_location('dark_store', v_central.lat, v_central.lng)).id is not null then
    raise exception 'a visitor found a store while opening soon is on';
  end if;
  reset role;
  -- The area waitlist takes sign-ups there now (it is not served).
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  perform public.join_area_waitlist(v_central.lat, v_central.lng, 'Central', null, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_opening_soon(false, 'Hyderabad', array['Kondapur', 'Gachibowli', 'Madhapur']);

  -- ---------------------------------------------------------------------------------------------
  -- B. The demo store
  -- ---------------------------------------------------------------------------------------------
  insert into public.stores (name, code, address, lat, lng, service_radius_m, is_demo, opens_at, closes_at)
  values ('RationMart Demo (for app review)', 'DEMO01', 'Registered office, Hyderabad 500081', 17.4483, 78.3915, 3000, true, '00:00', '00:00')
  returning id into v_demo;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, is_demo)
  values ('RationMart Demo godown', 'DEMOGD', 'Registered office, Hyderabad 500081', 17.4483, 78.3915, 3000, 'godown', 2880, true)
  returning id into v_demo_godown;
  begin
    insert into public.stores (name, code, address, lat, lng, is_demo) values ('Second demo', 'DEMO02', 'x', 17.4, 78.4, true);
    raise exception 'a second demo dark store was allowed';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.admin_settings_log where setting = 'reviewer_logins' and after->>'demo_store' = 'true') <> 2 then
    raise exception 'marking demo stores was not logged';
  end if;
  -- Nobody else reaches it, even standing at its door.
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  if (public.find_serving_location('dark_store', 17.4483, 78.3915)).id = v_demo
     or public.location_serves((select s from public.stores s where s.id = v_demo), 17.4483, 78.3915) then
    raise exception 'a customer reached the demo store';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.find_serving_location('dark_store', 17.4483, 78.3915)).id = v_demo then
    raise exception 'the owner reached the demo store without a reviewer login';
  end if;
  -- It never notifies the area waitlist.
  if public.location_serves((select s from public.stores s where s.id = v_demo), 17.4483, 78.3915) then
    raise exception 'the demo store serves an admin''s waitlist check';
  end if;
  -- Demo stock: listed items get the units asked for, as DEMO adjustment lines under the admin.
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_demo, v_dal, 0, true), (v_demo, v_milk, 3, true)
  on conflict (store_id, product_id) do update set listed = true;
  v_n := public.admin_demo_store_stock(v_demo, 40);
  if v_n < 2 or (select quantity from public.inventory where store_id = v_demo and product_id = v_dal) <> 40
     or (select quantity from public.inventory where store_id = v_demo and product_id = v_milk) <> 40 then
    raise exception 'demo stock not put on: % items', v_n;
  end if;
  if not exists (select 1 from public.stock_movements where store_id = v_demo and product_id = v_milk and kind = 'adjustment' and reference = 'DEMO' and quantity = 37 and actor_id = v_admin) then
    raise exception 'demo stock not recorded as a DEMO adjustment under the admin';
  end if;
  begin
    perform public.admin_demo_store_stock(v_central.id, 40);
    raise exception 'demo stock was put on a real store';
  exception when others then
    if sqlerrm <> 'NOT_A_DEMO_STORE' then raise; end if;
  end;
  -- The busy rule never pauses it (no real riders), while it pauses the others.
  update public.busy_rules set is_on = true;
  if (core.store_busy(v_demo)).state <> 'normal' then raise exception 'the busy rule paused the demo store'; end if;
  -- Payments: its orders and the store itself take Cashfree's test mode; a real store does not.
  if not public.store_test_mode(v_demo) or public.store_test_mode(v_central.id) then raise exception 'store_test_mode wrong'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- C. Reviewer logins
  -- ---------------------------------------------------------------------------------------------
  v_r := public.admin_reviewer_logins();
  if (v_r->>'is_on')::boolean or jsonb_array_length(v_r->'logins') <> 0 or jsonb_array_length(v_r->'demo_stores') <> 2 then
    raise exception 'reviewer logins should start off and empty, with the two demo stores: %', v_r;
  end if;
  begin
    perform public.admin_save_reviewer_login(null, '9000000001', 'customer', '111111', null, true);
    raise exception 'a weak code was accepted';
  exception when others then
    if sqlerrm <> 'WEAK_CODE' then raise; end if;
  end;
  begin
    perform public.admin_save_reviewer_login(null, '12345', 'customer', '480913', null, true);
    raise exception 'a bad phone was accepted';
  exception when others then
    if sqlerrm <> 'INVALID_PHONE' then raise; end if;
  end;
  v_cust_login := public.admin_save_reviewer_login(null, '90000 00001', 'customer', '480913', 'Google Play reviewer', true);
  v_rider_login := public.admin_save_reviewer_login(null, '9000000002', 'delivery', '771940', 'Delivery app reviewer', true);
  begin
    perform public.admin_save_reviewer_login(null, '9000000002', 'customer', '771941', null, true);
    raise exception 'a number was added twice';
  exception when others then
    if sqlerrm <> 'ALREADY_ADDED' then raise; end if;
  end;
  if exists (select 1 from public.reviewer_logins where code_hash like '%480913%' or code_salt like '%480913%')
     or exists (select 1 from public.admin_settings_log where setting = 'reviewer_logins' and (coalesce(before::text, '') || coalesce(after::text, '')) like '%480913%') then
    raise exception 'a plain code was stored or logged';
  end if;
  if (select count(*) from public.invites where phone in ('919000000001', '919000000002') and note = 'Reviewer login (app review)') <> 2 then
    raise exception 'the reviewer numbers were not invited';
  end if;
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_reviewer_logins();
    raise exception 'a customer read the reviewer logins';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  -- Off: even the right code is refused, and the try is logged.
  if (public.reviewer_login_check('9000000001', '480913', 'customer')->>'ok')::boolean then raise exception 'a reviewer login worked while off'; end if;
  if not exists (select 1 from public.reviewer_login_log where phone = '919000000001' and outcome = 'off') then raise exception 'the try while off was not logged'; end if;
  -- A number that is not a reviewer login: refused and never logged.
  if (public.reviewer_login_check('9999900001', '123456', 'customer')->>'ok')::boolean
     or exists (select 1 from public.reviewer_login_log where phone = '919999900001') then
    raise exception 'an ordinary number went through the reviewer check or was logged';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_reviewer_logins_on(true);
  if (select count(*) from public.admin_settings_log where setting = 'reviewer_logins' and after ? 'is_on') <> 1 then
    raise exception 'switching reviewer logins on was not logged';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  -- The wrong app is refused.
  if (public.reviewer_login_check('919000000002', '771940', 'customer')->>'ok')::boolean then raise exception 'the delivery login opened the customer app'; end if;
  -- Five wrong codes lock the number; then even the right one is refused for 15 minutes.
  for v_n in 1..5 loop
    if (public.reviewer_login_check('919000000001', '000001', 'customer')->>'ok')::boolean then raise exception 'a wrong code worked'; end if;
  end loop;
  if (select locked_until from public.reviewer_logins where id = v_cust_login) is null then raise exception 'five wrong codes did not lock the number'; end if;
  if (public.reviewer_login_check('919000000001', '480913', 'customer')->>'ok')::boolean then raise exception 'a locked number logged in'; end if;
  if (select count(*) from public.reviewer_login_log where login_id = v_cust_login and outcome = 'wrong_code') <> 5
     or not exists (select 1 from public.reviewer_login_log where login_id = v_cust_login and outcome = 'locked') then
    raise exception 'the wrong codes and the lock were not logged';
  end if;
  -- A new code from the Console clears the lock.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_save_reviewer_login(v_cust_login, null, null, '480914', 'Google Play reviewer', true);
  if not exists (select 1 from public.admin_settings_log where setting = 'reviewer_logins' and after->>'code' = 'changed') then
    raise exception 'the code change was not logged';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  v_r := public.reviewer_login_check('9000000001', '480914', 'customer');
  if not (v_r->>'ok')::boolean or v_r->>'user_id' is not null then raise exception 'the right code did not work (no login yet): %', v_r; end if;

  -- The edge function makes the logins; then they are linked.
  insert into auth.users (phone) values ('919000000001'), ('919000000002');
  v_cust_user := (select id from public.profiles where phone = '919000000001');
  v_rider_user := (select id from public.profiles where phone = '919000000002');
  if (public.reviewer_login_check('9000000001', '480914', 'customer')->>'user_id')::uuid is distinct from v_cust_user then
    raise exception 'the check did not find the login by its number';
  end if;
  v_r := public.reviewer_login_ready(v_cust_login, v_cust_user);
  if v_r->>'test_order' is not null then raise exception 'a customer reviewer got a test order'; end if;

  -- The customer reviewer: the demo store from anywhere (even New York), and nothing else.
  perform set_config('request.jwt.claim.sub', v_cust_user::text, true);
  if not public.is_reviewer() then raise exception 'is_reviewer is false for a reviewer login'; end if;
  if (public.find_serving_location('dark_store', 40.71, -74.0)).id is distinct from v_demo
     or (public.find_serving_location('dark_store', v_central.lat, v_central.lng)).id is distinct from v_demo
     or (public.find_serving_location('godown', v_central.lat, v_central.lng)).id is distinct from v_demo_godown then
    raise exception 'a reviewer did not get the demo store everywhere';
  end if;
  if (select count(*) from public.serving_locations(v_central.lat, v_central.lng) x where x.id in (v_demo, v_demo_godown)) <> 2 then
    raise exception 'serving_locations did not show the demo stores to a reviewer';
  end if;
  -- An order at the demo store from far away (place_order runs with the service key).
  insert into public.addresses (user_id, label, line1, city, state, pincode, lat, lng)
  values (v_cust_user, 'home', 'Somewhere far', 'Hyderabad', 'Telangana', '500081', 17.385, 78.4867) returning id into v_address;
  perform set_config('request.jwt.claim.sub', '', true);
  v_r := public.place_order(v_cust_user, v_demo, v_address, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod'::public.payment_method, null, 0, null, null, null, false);
  v_order_id := (v_r->>'order_id')::uuid;
  if not public.payment_test_mode(v_order_id) then raise exception 'a demo order does not take test mode'; end if;
  -- A customer cannot order there.
  insert into public.addresses (user_id, label, line1, city, state, pincode, lat, lng)
  values (v_customer, 'home', 'Next to the demo store', 'Hyderabad', 'Telangana', '500081', 17.4483, 78.3915) returning id into v_address;
  begin
    perform public.place_order(v_customer, v_demo, v_address, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod'::public.payment_method, null, 0, null, null, null, false);
    raise exception 'a customer ordered from the demo store';
  exception when others then
    if sqlerrm <> 'ADDRESS_NOT_SERVICEABLE' then raise; end if;
  end;

  -- The delivery reviewer: the demo dark store's partner, one test order waiting.
  insert into auth.users (phone) values ('919000000003');
  v_other_rider := (select id from public.profiles where phone = '919000000003');
  update public.profiles set role = 'rider' where id = v_other_rider;
  if public.rider_serves_store(v_other_rider, v_demo) or not public.rider_serves_store(v_other_rider, v_central.id) then
    raise exception 'a rider who is not the demo store''s own serves it (or no longer serves the others)';
  end if;
  v_r := public.reviewer_login_ready(v_rider_login, v_rider_user);
  v_order := v_r->>'test_order';
  if v_order is null then raise exception 'no test order for the delivery reviewer: %', v_r; end if;
  if (select role from public.profiles where id = v_rider_user) <> 'rider'
     or not exists (select 1 from public.store_members where store_id = v_demo and user_id = v_rider_user and role = 'delivery')
     or not public.rider_serves_store(v_rider_user, v_demo) or public.rider_serves_store(v_rider_user, v_central.id) then
    raise exception 'the delivery reviewer is not the demo store''s partner only';
  end if;
  select (o.status = 'ready' and o.rider_id = v_rider_user and o.store_id = v_demo and o.payment_method = 'cod'
          and o.user_id = v_cust_user and (select code from public.order_delivery_codes c where c.order_id = o.id) = '1234')
    into v_ok from public.orders o where o.order_number = v_order;
  if not coalesce(v_ok, false) then
    raise exception 'the test order is not ready for the reviewer with code 1234: %', (select to_jsonb(o) from public.orders o where o.order_number = v_order);
  end if;
  if public.reviewer_login_ready(v_rider_login, v_rider_user)->>'test_order' <> v_order
     or (select count(*) from public.orders where store_id = v_demo and rider_id = v_rider_user) <> 1 then
    raise exception 'a second login made a second test order';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (select l->>'test_order' from jsonb_array_elements(public.admin_reviewer_logins()->'logins') l where l->>'app' = 'delivery') <> v_order then
    raise exception 'the Console does not show the waiting test order';
  end if;

  -- No SMS to a reviewer number.
  if not public.reviewer_login_skips_sms('+919000000001') or not public.reviewer_login_skips_sms('9000000002')
     or public.reviewer_login_skips_sms('+919999900001') then
    raise exception 'reviewer_login_skips_sms wrong';
  end if;

  -- Switched off: reviewers are customers again (the demo store is gone for them).
  perform public.admin_set_reviewer_logins_on(false);
  perform set_config('request.jwt.claim.sub', v_cust_user::text, true);
  if public.is_reviewer() or (public.find_serving_location('dark_store', 40.71, -74.0)).id is not null then
    raise exception 'a reviewer login still worked after switching off';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_reviewer_logins_on(true);

  -- Removed: no invite, no demo membership, not a reviewer.
  perform public.admin_remove_reviewer_login(v_rider_login);
  perform public.admin_remove_reviewer_login(v_cust_login);
  if exists (select 1 from public.invites where phone in ('919000000001', '919000000002'))
     or exists (select 1 from public.store_members where store_id = v_demo and user_id = v_rider_user)
     or core.is_reviewer_user(v_cust_user) then
    raise exception 'removing a reviewer login left its invite, membership or access';
  end if;
  if (select count(*) from public.admin_settings_log where setting = 'reviewer_logins' and after is null) <> 2 then
    raise exception 'removals were not logged';
  end if;
end $$;
rollback;
