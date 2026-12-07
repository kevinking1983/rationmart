-- rv-money3 (0198): fixes from the review of this pause's money code. Runs after smoke.sql; everything is rolled back.
-- 1. The rider's "Cash today" counts a redelivery fee on an order paid ahead (twoday, 0194) in "to collect", as the
--    order itself does (order_cash_to_collect).
-- 2. Small refunds in minutes (0195): a refund put back by Console 2's restore (ration.restoring) keeps its speed
--    (none); a new refund while the rule is On still gets one.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else json_build_object('role', 'authenticated')::text end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create temp table rvm3 (k text primary key, id uuid);

-- ============================================================ Setup: an online order at RC01
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_addr uuid;
  v jsonb;
  v_o uuid;
begin
  if v_admin is null or v_user is null or v_rider is null or v_store is null or v_milk is null then
    raise exception 'test people or RC01 missing (run after smoke.sql)';
  end if;
  update public.stores set is_open = false where kind = 'dark_store' and id <> v_store;
  update public.stores set is_open = true where id = v_store;
  perform pg_temp.act(v_admin);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 200, 'rv-money3 test');
  perform pg_temp.act(null);
  update public.inventory set listed = true where store_id = v_store and product_id = v_milk;
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng)
  values (v_user, 'Flat 7, Money Court', 'Rv Street', 'Bengaluru', 'Karnataka', '560001', 12.9800, 77.5946) returning id into v_addr;
  perform set_config('ration.any_hours', 'on', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'upi', null);
  v_o := (v->>'order_id')::uuid;
  perform public.confirm_payment(v_o, 'rvm3_o1', 'pay_rvm3_o1', 'upi', null, (v->>'total')::bigint);
  if (select status from public.orders where id = v_o) <> 'placed' then raise exception 'setup: order not placed'; end if;
  insert into rvm3 values ('admin', v_admin), ('user', v_user), ('rider', v_rider), ('store', v_store), ('order', v_o), ('addr', v_addr);
end $$;

-- ============================================================ 1. Cash today: a redelivery fee on an order paid ahead
do $$
declare
  v_o uuid := (select id from rvm3 where k = 'order');
  v_rider uuid := (select id from rvm3 where k = 'rider');
  v jsonb;
  v_want bigint;
  v_n integer;
begin
  -- The order as order_redeliver leaves it on an order paid ahead (0194): the fee in the delivery fee and the total,
  -- a cash part to collect; here already with its rider, on the way.
  update public.orders set rider_id = v_rider, status = 'out_for_delivery', redelivery_fee = 4000,
                           delivery_fee = delivery_fee + 4000, total = total + 4000 where id = v_o;
  insert into public.payments (order_id, provider, method, amount, status) values (v_o, 'cod', 'cod', 4000, 'created');
  if public.order_cash_to_collect(v_o) <> 4000 then raise exception 'setup: % to collect', public.order_cash_to_collect(v_o); end if;
  select coalesce(sum(public.order_cash_to_collect(o.id)), 0), count(*) filter (where public.order_cash_to_collect(o.id) > 0)
    into v_want, v_n
    from public.orders o where o.rider_id = v_rider and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  perform pg_temp.act(v_rider);
  v := public.rider_cash_today();
  perform pg_temp.act(null);
  if (v->>'to_collect')::bigint <> v_want or (v->>'to_collect_orders')::int <> v_n or v_want < 4000 then
    raise exception 'Cash today leaves out the redelivery fee: % (want % on % orders)', v, v_want, v_n;
  end if;
end $$;

-- ============================================================ 2. Small refunds in minutes: a restored refund keeps its speed
do $$
declare
  v_admin uuid := (select id from rvm3 where k = 'admin');
  v_o uuid := (select id from rvm3 where k = 'order');
  v_pay uuid;
  r public.refunds%rowtype;
begin
  select id into v_pay from public.payments where order_id = v_o and provider_payment_id = 'pay_rvm3_o1';
  perform pg_temp.act(v_admin);
  perform public.admin_set_instant_refunds('{"is_on": true, "max_paise": 50000, "fee_paise": 300}');
  perform pg_temp.act(null);
  -- Console 2 puts back a voided order's refund, sent at standard speed while the rule was Off.
  perform set_config('ration.restoring', 'on', true);
  insert into public.refunds (payment_id, amount, reason, status) values (v_pay, 100, 'restored', 'processed') returning * into r;
  perform set_config('ration.restoring', '', true);
  if r.speed is not null or r.instant_fee is not null then
    raise exception 'a restored refund was given a speed: % fee %', r.speed, r.instant_fee;
  end if;
  -- A new refund while the rule is On: instant, with the fee.
  insert into public.refunds (payment_id, amount, reason) values (v_pay, 100, 'new') returning * into r;
  if r.speed is distinct from 'instant' or r.instant_fee is distinct from 300::bigint then
    raise exception 'a new small refund is not instant: % fee %', r.speed, r.instant_fee;
  end if;
end $$;

rollback;
