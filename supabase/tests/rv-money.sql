-- Runs after smoke.sql (reviewer rv-money, 0145). The money and stock paths of morning deliveries:
-- a missing item at packing is the store's short pick (the line comes down, the stock held for it is
-- released, the difference goes back to the booking's payment; never after the round has left, so
-- never around support's limits); its refund shows to the customer, on the pick list and in the
-- Console's count; true profit and the stock taken out at the door follow the line; morning doors
-- stay out of the riders' Available pool; a booking ends when a cancelled morning is all that is left.
-- Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_milk uuid; v_curd uuid;
  v_addr uuid;
  v_open date := core.morning_open_from(now());
  r jsonb;
  v_bk uuid; v_pay uuid;
  v_order uuid; v_order2 uuid;
  v_curd_item uuid; v_milk_item uuid;
  v_before integer;
  v_qty integer;
begin
  if v_staff is null or v_user is null or v_rider is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ Setup: a dark store, its morning list, a paid booking
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Review Dawn', 'RVM1', '9 Early Lane', 23.5, 88.5, 5000, '09:00', '10:00') returning id into v_store;
  update public.morning_settings set store_ids = array[v_store];
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Review milk', 'rv-money-milk', '500 ml', 2800, 2800, array['https://img.test/rv1.jpg']) returning id into v_milk;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Review curd', 'rv-money-curd', '400 g', 4000, 4000, array['https://img.test/rv2.jpg']) returning id into v_curd;
  insert into public.inventory (store_id, product_id, quantity, listed) select v_store, x, 40, true from unnest(array[v_milk, v_curd]) x;
  insert into public.inventory_costs (store_id, product_id, last_unit_cost)
  select v_store, p.id, p.price * 3 / 4 from public.products p where p.id in (v_milk, v_curd);
  delete from public.morning_items;
  insert into public.morning_items (product_id, name, sort) select id, name, 10 from public.products where id in (v_milk, v_curd);
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng, recipient_name)
  values (v_user, 'Flat 9', 'Early Towers', 'Dawn', 'TS', '500081', 23.5, 88.501, 'Asha') returning id into v_addr;

  -- 2 milk and a curd every day, 10 mornings (allowed for a first booking or a later one).
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_curd, 'quantity', 1)),
                           10, '{1,2,3,4,5,6,7}', null, null);
  v_bk := (r->>'booking_id')::uuid;
  v_pay := (r->>'payment_id')::uuid;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.attach_morning_payment(v_pay, 'MORN-rv-1', (r->>'amount')::bigint);
  perform public.confirm_morning_payment('MORN-rv-1', 'cfpay-rv-1', (r->>'amount')::bigint, 'upi', null);
  if core.morning_make_orders(v_open) <> 1 then raise exception 'setup: one morning made'; end if;
  select order_id into v_order from public.morning_days where booking_id = v_bk and on_date = v_open;
  select id into v_curd_item from public.order_items where order_id = v_order and product_id = v_curd;
  select id into v_milk_item from public.order_items where order_id = v_order and product_id = v_milk;
  if (select (subtotal, total) from public.orders where id = v_order) is distinct from (9600::bigint, 9600::bigint + (select delivery_fee from public.orders where id = v_order)) then
    raise exception 'setup: the morning order %', (select to_jsonb(o) from public.orders o where id = v_order);
  end if;

  -- ============================================================ 1. Missing at packing: the store's short pick
  v_before := (select reserved from public.inventory where store_id = v_store and product_id = v_curd);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  r := public.staff_morning_missing(v_curd_item, 1);
  -- The line comes down (stock and true profit follow it), the hold is released, the total follows.
  if (r->>'amount')::bigint <> 4000
     or (select (quantity, original_quantity, line_total) from public.order_items where id = v_curd_item) is distinct from (0, 1, 0::bigint)
     or (select reserved from public.inventory where store_id = v_store and product_id = v_curd) <> v_before - 1
     or (select subtotal from public.orders where id = v_order) <> 5600
     or (select total from public.orders where id = v_order) <> 5600 + (select delivery_fee from public.orders where id = v_order) then
    raise exception 'missing curd: the line and the total: % / %', r, (select to_jsonb(i) from public.order_items i where id = v_curd_item);
  end if;
  -- The difference goes back to the booking's Cashfree payment (its share on this order), as a short pick.
  if not exists (select 1 from public.refunds f join public.payments p on p.id = f.payment_id
                  where p.order_id = v_order and p.provider = 'cashfree' and p.provider_order_id = 'MORN-rv-1' and f.amount = 4000)
     or (select (kind, amount, destination) from public.order_adjustments where order_id = v_order) is distinct from ('short_pick'::text, 4000::bigint, 'original'::text) then
    raise exception 'missing curd: the refund to source';
  end if;
  -- No help request and no support refund: nothing was paid around support's limits.
  if exists (select 1 from public.support_refunds where order_id = v_order) or exists (select 1 from public.support_tickets where order_id = v_order) then
    raise exception 'missing curd: no support refund';
  end if;
  begin
    perform public.staff_morning_missing(v_curd_item, 1);
    raise exception 'expected ITEM_ALREADY_REFUNDED';
  exception when others then if sqlerrm <> 'ITEM_ALREADY_REFUNDED' then raise; end if;
  end;
  -- True profit counts what is in the bag.
  if (select items from core.order_true_profit(array[v_order])) <> 5600 then
    raise exception 'true profit: items %', (select items from core.order_true_profit(array[v_order]));
  end if;
  -- The pick list: the curd as booked, refunded; the Console's 7-day count.
  r := public.staff_morning_pick_list(v_open, v_store);
  if (select (i->>'quantity')::int * 10 + (i->>'refunded')::int from jsonb_array_elements(r->'rounds'->0->'doors'->0->'items') i where i->>'order_item_id' = v_curd_item::text) <> 11
     or (select (t->>'to_pack')::int from jsonb_array_elements(r->'totals') t where t->>'product_id' = v_curd::text) <> 0 then
    raise exception 'pick list: %', r->'rounds';
  end if;
  r := public.admin_morning_view(v_store);
  if (r->'stats'->>'refunds_7d')::int <> 1 or (r->'stats'->>'refunds_7d_amount')::bigint <> 4000 then
    raise exception 'Console count: %', r->'stats';
  end if;
  -- The customer sees it on that morning.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := (select d from jsonb_array_elements(public.morning_my_bookings()->'bookings'->0->'days') d where (d->>'order_id')::uuid = v_order);
  if jsonb_array_length(r->'refunds') <> 1 or (r->'refunds'->0->>'amount')::bigint <> 4000 or r->'refunds'->0->>'items' <> 'Review curd' then
    raise exception 'the customer sees the refund: %', r;
  end if;

  -- ============================================================ 2. Not after the round has left
  update public.morning_days set on_date = core.ist_today() where order_id = v_order;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_take_morning_round(v_store, core.ist_today(), (select round from public.morning_days where order_id = v_order));
  perform public.rider_start_morning_round(v_store, core.ist_today(), (select round from public.morning_days where order_id = v_order));
  if (select status from public.orders where id = v_order) <> 'out_for_delivery' then raise exception 'setup: on its way'; end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.staff_morning_missing(v_milk_item, 1);
    raise exception 'expected INVALID_TRANSITION on its way';
  exception when others then if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  -- Delivered: the door takes out what is in the bag (2 milk, no curd).
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v_before := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);
  v_qty := (select quantity from public.inventory where store_id = v_store and product_id = v_curd);
  perform public.rider_morning_door(v_order, v_order::text || '/door.jpg');
  if (select status from public.orders where id = v_order) <> 'delivered'
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_before - 2
     or (select quantity from public.inventory where store_id = v_store and product_id = v_curd) <> v_qty then
    raise exception 'stock out at the door follows the line';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.staff_morning_missing(v_milk_item, 1);
    raise exception 'expected INVALID_TRANSITION once delivered (a missing item is then the customer''s Help, through support)';
  exception when others then if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  if exists (select 1 from public.support_refunds where order_id = v_order) then raise exception 'no refund after delivery'; end if;

  -- ============================================================ 3. Morning doors stay out of the Available pool
  perform set_config('request.jwt.claim.sub', '', true);
  if core.morning_make_orders(v_open + 1) <> 1 then raise exception 'setup: the second morning'; end if;
  select order_id into v_order2 from public.morning_days where booking_id = v_bk and on_date = v_open + 1;
  update public.orders set status = 'ready' where id = v_order2;   -- staff moved it on while packing
  if (select rider_id from public.orders where id = v_order2) is not null then raise exception 'never assigned one by one'; end if;
  insert into public.rider_locations (rider_id, lat, lng, is_online, updated_at) values (v_rider, 23.5, 88.5, true, now())
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, is_online = true, updated_at = now();
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  r := public.rider_pool();
  if exists (select 1 from jsonb_array_elements(r->'orders') x where x->>'id' = v_order2::text) then
    raise exception 'a morning door in the Available pool: %', r;
  end if;
  begin
    perform public.rider_claim_order(v_order2);
    raise exception 'expected ORDER_ALREADY_TAKEN';
  exception when others then if sqlerrm <> 'ORDER_ALREADY_TAKEN' then raise; end if;
  end;
  if (select rider_id from public.orders where id = v_order2) is not null then raise exception 'taken from the pool'; end if;

  -- ============================================================ 4. A cancelled morning does not keep the booking open
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform public.staff_cancel_order(v_order2, 'Nothing to pack');
  if (select status from public.orders where id = v_order2) <> 'cancelled' then raise exception 'setup: cancelled'; end if;
  -- Every other morning done.
  update public.morning_days set status = 'delivered' where booking_id = v_bk and status = 'planned';
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (public.morning_my_bookings()->'bookings'->0->>'to_come')::int <> 0 then
    raise exception 'to come: %', public.morning_my_bookings()->'bookings'->0->'to_come';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform core.run_morning_jobs(now());
  if (select status from public.morning_bookings where id = v_bk) <> 'ended' then
    raise exception 'the booking ends: %', (select status from public.morning_bookings where id = v_bk);
  end if;
end $$;
rollback;
