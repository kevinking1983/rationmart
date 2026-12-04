-- Runs after smoke.sql (0083). Explore without logging in: a visitor sees whether a store is open;
-- "Buy again" lists only the caller's own products from orders that went through, and never
-- without a login; a refund the gateway confirmed carries the time it was confirmed on the bill;
-- orders placed at once (cash on delivery) reach notify-order. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_addr uuid;
  p_milk uuid; p_bread uuid; p_eggs uuid;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid;
  v_pay uuid;
  v_refund uuid;
  v_res jsonb;
  v_bill jsonb;
  v_line jsonb;
  v_r record;
  v_n integer;
  v_err text;
  v_def text;
begin
  if v_admin is null or v_user is null or v_other is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Custa Store', 'CUA1', '1 Custa Street', 26.5, 85.0, 3000, 0, 0, 0) returning id into v_store;
  -- pricing build (0141): this store keeps the fees these tests were written for (Pricing and margins overrides).
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '9 Custa Lane', 'Patna', 'BR', '800001', 26.5, 85.0) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Custa Milk', 'custa-milk', '500 ml', 3000, 2800) returning id into p_milk;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Custa Bread', 'custa-bread', '400 g', 5000, 4500) returning id into p_bread;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Custa Eggs', 'custa-eggs', '6 pcs', 6000, 5400) returning id into p_eggs;
  -- Customers see products with a photo only (0108): "Buy again" too.
  update public.products set images = array['https://img.test/' || slug || '.jpg'] where id in (p_milk, p_bread, p_eggs);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, p_milk, 'intake', 50, 'custa test');
  perform public.staff_record_stock(v_store, p_bread, 'intake', 50, 'custa test');
  perform public.staff_record_stock(v_store, p_eggs, 'intake', 50, 'custa test');
  update public.inventory set listed = true where store_id = v_store;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_preferences where user_id = v_user;

  -- ============================================================ 1. A visitor sees the store's state
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  execute 'set local role anon';
  select count(*) into v_n from public.store_open_states(array[v_store]) s where s.id = v_store and s.state in ('open', 'closed_hours', 'closed_now');
  execute 'reset role';
  if v_n <> 1 then raise exception 'a visitor could not see whether the store is open'; end if;
  -- "Buy again" is never open without a login.
  execute 'set local role anon';
  begin
    perform public.customer_buy_again(10);
    execute 'reset role';
    raise exception 'customer_buy_again ran without a login';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);

  -- ============================================================ 2. Orders: cash, cash again, waiting for payment, cancelled
  -- A: milk ×2 and bread (cash on delivery: placed at once).
  v_res := public.place_order(v_user, v_store, v_addr, jsonb_build_array(
             jsonb_build_object('product_id', p_milk, 'quantity', 2), jsonb_build_object('product_id', p_bread, 'quantity', 1)), 'cod', null, 0);
  v_a := (v_res->>'order_id')::uuid;
  if (select status from public.orders where id = v_a) <> 'placed' then raise exception 'cash order A not placed at once'; end if;
  update public.orders set created_at = now() - interval '3 days' where id = v_a;
  -- B: milk ×3 (later).
  v_res := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_milk, 'quantity', 3)), 'cod', null, 0);
  v_b := (v_res->>'order_id')::uuid;
  update public.orders set created_at = now() - interval '1 day' where id = v_b;
  -- C: eggs, online and never paid (pending_payment): not "ordered before".
  v_res := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_eggs, 'quantity', 1)), 'upi', null, 0);
  v_c := (v_res->>'order_id')::uuid;
  if (select status from public.orders where id = v_c) <> 'pending_payment' then raise exception 'online order C is not waiting for payment'; end if;
  -- D: someone else's bread.
  delete from public.customer_preferences where user_id = v_other;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_other, '10 Custa Lane', 'Patna', 'BR', '800001', 26.5, 85.0);
  v_res := public.place_order(v_other, v_store, (select id from public.addresses where user_id = v_other and line1 = '10 Custa Lane'),
             jsonb_build_array(jsonb_build_object('product_id', p_eggs, 'quantity', 4)), 'cod', null, 0);
  v_d := (v_res->>'order_id')::uuid;

  -- ============================================================ 3. Buy again: own orders that went through
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  select array_agg(b.product_id order by b.last_ordered_at desc) filter (where b.product_id in (p_milk, p_bread, p_eggs)) into v_def
    from public.customer_buy_again(200) b;
  execute 'reset role';
  if v_def is distinct from array[p_milk, p_bread]::text then
    raise exception 'buy again: expected milk then bread (eggs never paid, someone else''s not shown), got %', v_def;
  end if;
  execute 'set local role authenticated';
  select * into v_r from public.customer_buy_again(200) b where b.product_id = p_milk;
  execute 'reset role';
  if v_r.times_ordered <> 2 or v_r.last_quantity <> 3 or v_r.name <> 'Custa Milk' or v_r.unit_label <> '500 ml' then
    raise exception 'buy again milk: % (expected Custa Milk 500 ml, ordered 2 times, last quantity 3)', v_r;
  end if;
  -- A cancelled order no longer counts.
  update public.orders set status = 'cancelled' where id = v_b;
  execute 'set local role authenticated';
  select * into v_r from public.customer_buy_again(200) b where b.product_id = p_milk;
  execute 'reset role';
  if v_r.times_ordered <> 1 or v_r.last_quantity <> 2 then
    raise exception 'buy again after cancelling B: ordered % times, last quantity %', v_r.times_ordered, v_r.last_quantity;
  end if;
  -- The other customer sees only their own.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.customer_buy_again(200) b where b.product_id in (p_milk, p_bread);
  execute 'reset role';
  if v_n <> 0 then raise exception 'another customer saw this customer''s products in buy again'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 4. The bill: a confirmed refund carries when it was confirmed
  perform public.attach_provider_order(v_c, 'RT_custa_c', 'cashfree');
  -- build pay (0160): a payment must cover what is due (the item's price alone was short of the total).
  if public.confirm_payment(v_c, 'RT_custa_c', 'cf_custa_c', 'upi', null, public.order_amount_due(v_c), 'cashfree') <> 'placed' then raise exception 'order C not paid'; end if;
  v_pay := (select id from public.payments where order_id = v_c and status = 'captured');
  v_refund := public.queue_refund(v_pay, 2000, 'Custa test refund');
  update public.refunds set created_at = '2026-11-20 10:00+05:30' where id = v_refund;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_bill := public.order_bill(v_c);
  v_line := (select a from jsonb_array_elements(v_bill->'after') a where (a->>'amount')::bigint = 2000);
  if v_line->>'state' <> 'on_the_way' or (v_line->>'at')::timestamptz <> '2026-11-20 10:00+05:30'::timestamptz then
    raise exception 'a refund on its way: %', v_line;
  end if;
  update public.refunds set status = 'processed', processed_at = '2026-11-24 15:30+05:30' where id = v_refund;
  v_bill := public.order_bill(v_c);
  v_line := (select a from jsonb_array_elements(v_bill->'after') a where (a->>'amount')::bigint = 2000);
  if v_line->>'state' <> 'done' or (v_line->>'at')::timestamptz <> '2026-11-24 15:30+05:30'::timestamptz then
    raise exception 'a confirmed refund should carry when it was confirmed: %', v_line;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 5. Orders placed at once reach notify-order
  select pg_get_triggerdef(t.oid) into v_def from pg_trigger t where t.tgrelid = 'public.orders'::regclass and t.tgname = 'orders_notify_insert';
  if v_def is null or v_def !~ '''placed''' or v_def ~ 'business_snapshot' then
    raise exception 'orders_notify_insert does not fire for every order placed at once: %', v_def;
  end if;

  raise notice 'custa: visitors see store states; buy again; refund dates on the bill; cash orders notified';
end $$;
rollback;
