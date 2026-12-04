-- Runs after smoke.sql (build "money", 0161: the scheduled money fixes of the 4 Dec 2026 code check).
-- Each block names its TODO label. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- Two customers of our own (a referrer and a friend for R40/R75).
insert into auth.users (phone) select x from unnest(array['919999916101', '919999916102']) x
 where not exists (select 1 from auth.users u where u.phone = x);

-- ============================================================ R49: a free-delivery coupon and a line change
-- A prepaid order with a free-delivery coupon loses an item (short pick): only the item comes back,
-- not the waived fee again. A cash order gets a cheaper replacement: the amount to collect is items
-- only. The bill shows free delivery and no discount. (A morning order carries no coupon: morning_book
-- takes none, so its missing-item path, which runs the same order_totals_follow_lines, is covered here.)
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999916101');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid; v_addr uuid; p_a uuid; p_b uuid; p_c uuid;
  v_o uuid; v jsonb; v_bill jsonb;
begin
  if v_admin is null or v_user is null or v_cat is null then raise exception 'test data missing (run after smoke.sql)'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  -- ₹30 delivery below ₹1,000, no small cart fee; no bags on these orders.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Fix Money Store', 'FXM1', '1 Fix Street', 24.91, 79.61, 3000, 3000, 100000, 0) returning id into v_store;
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '1 Fix Lane', 'Chhatarpur', 'Madhya Pradesh', '471001', 24.91, 79.61) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Fix Rice', 'fixm-rice', '1 kg', 10000, 10000, 0, '1006') returning id into p_a;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Fix Dal', 'fixm-dal', '1 kg', 8000, 8000, 0, '0713') returning id into p_b;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Fix Dal Other', 'fixm-dal2', '1 kg', 5000, 5000, 0, '0713') returning id into p_c;
  insert into public.inventory (store_id, product_id, quantity, listed) select v_store, x, 50, true from unnest(array[p_a, p_b, p_c]) x;
  insert into public.coupons (code, title, discount_type, discount_value, per_user_limit) values ('FIXFREE', 'Free delivery', 'free_delivery', 0, 10);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_link_products(p_b, p_c, 'equivalent');
  perform set_config('request.jwt.claim.sub', '', true);

  -- Prepaid: ₹180 of items, delivery waived, paid ₹180; the ₹80 dal is missing: ₹80 back, total ₹100.
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1), jsonb_build_object('product_id', p_b, 'quantity', 1)),
                          'upi', 'FIXFREE', 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  if (v->>'total')::bigint <> 18000 or (v->>'delivery_fee')::bigint <> 0 or (v->>'discount')::bigint <> 3000 then raise exception 'R49 setup: %', v; end if;
  perform public.attach_provider_order(v_o, 'FXM_cf_1', 'cashfree');
  perform public.confirm_payment(v_o, 'FXM_cf_1', 'fxm_pay_1', 'upi', null, 18000, 'cashfree');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.staff_short_pick((select id from public.order_items where order_id = v_o and product_id = p_b), 0);
  if (v->>'refunded')::bigint <> 8000 or (v->>'total')::bigint <> 10000 then
    raise exception 'R49 short pick: the free delivery came off again: %', v;
  end if;
  v_bill := public.order_bill(v_o);
  if (v_bill->>'discount')::bigint <> 0 or (v_bill->>'free_delivery')::boolean is not true then raise exception 'R49 bill after short pick: %', v_bill; end if;

  -- Cash: ₹180, the dal replaced with the ₹50 one: ₹150 to collect.
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1), jsonb_build_object('product_id', p_b, 'quantity', 1)),
                          'cod', 'FIXFREE', 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_substitute_item((select id from public.order_items where order_id = v_o and product_id = p_b), p_c, true);
  if (select total from public.orders where id = v_o) <> 15000 or (select amount from public.payments where order_id = v_o and provider = 'cod') <> 15000 then
    raise exception 'R49 swap: cash to collect % (want 15000)', (select total from public.orders where id = v_o);
  end if;
  if (public.order_bill(v_o)->>'discount')::bigint <> 0 then raise exception 'R49 bill after swap shows a discount'; end if;

  -- A flat coupon still comes off the items after a change (unchanged).
  insert into public.coupons (code, title, discount_type, discount_value, per_user_limit) values ('FIXFLAT', 'Flat', 'flat', 2000, 10);
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1), jsonb_build_object('product_id', p_b, 'quantity', 1)),
                          'cod', 'FIXFLAT', 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_o and product_id = p_b), 0);
  if (select total from public.orders where id = v_o) <> 10000 - 2000 + 3000 then raise exception 'R49 flat coupon total %', (select total from public.orders where id = v_o); end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

rollback;
