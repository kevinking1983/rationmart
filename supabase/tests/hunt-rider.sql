-- hunt-rider (0134): the delivery reviewer walks the whole test delivery, and real orders still need
-- Check items before pickup. Runs after the other tests; everything here is rolled back.
--
-- 1. The delivery reviewer's test order (0116) at the demo dark store: picked up, out for delivery
--    and delivered with cash and the code 1234, without anyone checking its items (nobody works at
--    the demo store). Before 0134 the pickup was refused with ITEMS_NOT_CHECKED.
-- 2. A real 10-minute order at RATION Central is still refused at pickup until its items are checked.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_central public.stores%rowtype := (select s from public.stores s where s.code = 'RC01');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_demo uuid;
  v_login uuid;
  v_user uuid;
  v_number text;
  v_order uuid;
  v_r jsonb;
  v_real uuid;
  v_address uuid;
begin
  if v_admin is null or v_central.id is null or v_rider is null or v_dal is null or v_milk is null then
    raise exception 'test people, stores or products missing (run after smoke.sql and the seeds)';
  end if;

  -- 1. The demo store with stock, a delivery reviewer login, its test order.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, is_demo, opens_at, closes_at)
  values ('RationMart Demo (hunt-rider)', 'DEMOHR', 'Registered office, Hyderabad 500081', 17.4483, 78.3915, 3000, true, '00:00', '00:00')
  returning id into v_demo;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_demo, v_dal, 0, true), (v_demo, v_milk, 0, true)
  on conflict (store_id, product_id) do update set listed = true;
  perform public.admin_demo_store_stock(v_demo, 20);
  perform public.admin_set_reviewer_logins_on(true);
  v_login := public.admin_save_reviewer_login(null, '9000000072', 'delivery', '771972', 'hunt-rider delivery reviewer', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into auth.users (phone) values ('919000000072');
  v_user := (select id from public.profiles where phone = '919000000072');
  v_number := public.reviewer_login_ready(v_login, v_user)->>'test_order';
  if v_number is null then raise exception 'no test order for the delivery reviewer'; end if;
  v_order := (select id from public.orders where order_number = v_number);
  if core.order_check_required(v_order) then raise exception 'the demo store''s test order still needs Check items'; end if;

  -- The reviewer, in the delivery app: picks up, starts, delivers (away from the pin: reason and code).
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_user, 12.9716, 77.5946, true)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, is_online = true, updated_at = now();
  perform public.rider_advance_order(v_order, 'picked_up');
  perform public.rider_advance_order(v_order, 'out_for_delivery');
  v_r := public.rider_deliver(v_order, 'cash', null, '1234', 'App review: test delivery');
  if not coalesce((v_r->>'delivered')::boolean, false) or (select status from public.orders where id = v_order) <> 'delivered' then
    raise exception 'the reviewer could not deliver the test order: %', v_r;
  end if;

  -- 2. A real order still needs its items checked before pickup.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.addresses (user_id, label, line1, city, state, pincode, lat, lng)
  values ((select id from public.profiles where phone = '919999900001'), 'other', 'hunt-rider test address', 'Bengaluru', 'Karnataka', '560001',
          v_central.lat, v_central.lng)
  returning id into v_address;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_central.id, v_dal, 50, true)
  on conflict (store_id, product_id) do update set quantity = greatest(public.inventory.quantity, 50), listed = true;
  v_real := (public.place_order((select id from public.profiles where phone = '919999900001'), v_central.id, v_address,
                                jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod'::public.payment_method,
                                null, 0, null, null, null, false)->>'order_id')::uuid;
  perform public.advance_order(v_real, 'ready', null, 'hunt-rider');
  update public.orders set rider_id = v_rider where id = v_real;
  if not core.order_check_required(v_real) then raise exception 'a real 10-minute order no longer needs Check items'; end if;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.rider_advance_order(v_real, 'picked_up');
    raise exception 'a real order was picked up without Check items';
  exception when others then
    if sqlerrm <> 'ITEMS_NOT_CHECKED' then raise; end if;
  end;
  raise notice 'hunt-rider: ok';
end $$;
rollback;
