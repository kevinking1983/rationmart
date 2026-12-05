-- Runs after smoke.sql (fixer rvmoney, 0167: the review of the payments and money code).
--   1  a refund paid by transfer stays so: a late failure changes nothing, a late success alerts once;
--   2  a Cashfree refund Cashfree cancelled: failed at once with its id, no Try again, GATEWAY_CANCELLED;
--   3  an extra payment's refund the gateway cancels alerts; one left submitted is handed to the worker;
--   4  a failed refund holds the account's deletion;
--   6  a morning checkout paid with another amount is closed, so a new one can be opened and paid.
-- Rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (phone) select x from unnest(array['919999916701', '919999916702']) x
 where not exists (select 1 from auth.users u where u.phone = x);

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999916701');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid; v_addr uuid; p_a uuid;
  v_o uuid; v_pay uuid; v_r uuid; v jsonb; v_x jsonb;
  v_r2 uuid; v_r3 uuid; v_o2 uuid; v_pay2 uuid; v_r4 uuid;
  v_dues uuid; v_extra public.extra_payments%rowtype; v_n integer;
begin
  if v_admin is null or v_user is null or v_cat is null then raise exception 'test data missing (run after smoke.sql)'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Review Money Store', 'RVM1', '1 Review Street', 24.91, 79.61, 3000, 0, 0, 0) returning id into v_store;
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '1 Review Lane', 'Chhatarpur', 'Madhya Pradesh', '471001', 24.91, 79.61) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Review Rice', 'rvm-rice', '1 kg', 10000, 10000, 0, '1006') returning id into p_a;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, p_a, 50, true);

  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 3)), 'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'RVM_cf_1', 'cashfree');
  perform public.confirm_payment(v_o, 'RVM_cf_1', 'rvm_pay_1', 'upi', null, (v->>'total')::bigint, 'cashfree');
  select id into v_pay from public.payments where order_id = v_o and provider = 'cashfree';

  -- ============================================================ 4: a failed refund holds the deletion
  -- The order is done (delivered), so only the refund is open work.
  update public.orders set status = 'delivered' where id = v_o;
  v_r := public.queue_refund(v_pay, 5000, 'Review refund');
  update public.refunds set attempts = 6, status = 'processing' where id = v_r;
  if public.record_refund_attempt(v_r, null, null, 'gateway down') <> 'failed' then raise exception '4 setup: not failed'; end if;
  if core.account_open_work(v_user) is distinct from 'refunds' then
    raise exception '4: a failed refund (still owed) did not hold the deletion: %', core.account_open_work(v_user);
  end if;

  -- ============================================================ 1: paid by transfer stays paid by transfer
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_refund_paid_outside(v_r, 'UPI 1111 2222');
  perform set_config('request.jwt.claim.sub', '', true);
  if core.account_open_work(v_user) is not null then raise exception '4: a refund paid by transfer still holds the deletion'; end if;
  -- A late failure (the gateway's cancel, delivered late): nothing changes.
  perform public.record_refund_event('cf_late_1', v_r, false, 'Refund cancelled at Cashfree');
  if (select status from public.refunds where id = v_r) <> 'paid_outside'
     or exists (select 1 from public.console_alerts where kind = 'refund_failed' and closed_at is null and details->>'refund_id' = v_r::text)
     or public.refundable_amount(v_pay) <> (select amount from public.payments where id = v_pay) - 5000 then
    raise exception '1: a late failure turned a refund paid by transfer back to failed: %', (select to_jsonb(r) from public.refunds r where id = v_r);
  end if;
  -- A late success: the customer got it twice. It stays paid by transfer, and one alert says so.
  perform public.record_refund_event('cf_late_1', v_r, true, null);
  perform public.record_refund_event('cf_late_1', v_r, true, null);
  if (select status from public.refunds where id = v_r) <> 'paid_outside' then raise exception '1: a late success changed the refund'; end if;
  if (select count(*) from public.console_alerts where kind = 'extra_payment' and details->>'what' = 'refund_twice' and details->>'refund_id' = v_r::text
                                                    and (details->>'paid')::bigint = 5000 and closed_at is null) <> 1 then
    raise exception '1: no single alert for a refund paid twice: %', (select jsonb_agg(details) from public.console_alerts where kind = 'extra_payment');
  end if;

  -- ============================================================ 2: a refund Cashfree cancelled
  -- The worker's call answered CANCELLED (sendRefund: an error with Cashfree's refund id): failed at once, id kept.
  v_r2 := public.queue_refund(v_pay, 3000, 'Review refund 2');
  update public.refunds set attempts = 1, status = 'processing' where id = v_r2;
  perform public.record_refund_attempt(v_r2, '7001', null, 'Refund cancelled at Cashfree');
  if (select status from public.refunds where id = v_r2) <> 'failed'
     or (select provider_refund_id from public.refunds where id = v_r2) is distinct from '7001' then
    raise exception '2: a refund Cashfree cancelled is tried again under the same id: %', (select to_jsonb(r) from public.refunds r where id = v_r2);
  end if;
  -- A network error (no refund id) is still retried.
  v_r3 := public.queue_refund(v_pay, 1000, 'Review refund 3');
  update public.refunds set attempts = 1, status = 'processing' where id = v_r3;
  if public.record_refund_attempt(v_r3, null, null, 'timeout') <> 'pending' then raise exception '2: a network error is no longer retried'; end if;
  update public.refunds set attempts = 6, status = 'processing' where id = v_r3;
  perform public.record_refund_attempt(v_r3, null, null, 'timeout');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_failed_refunds();
  select x into v_x from jsonb_array_elements(v->'failed') x where x->>'id' = v_r2::text;
  if v_x is null or (v_x->>'can_retry')::boolean or v_x->>'no_retry' is distinct from 'gateway_cancelled' then
    raise exception '2: Try again offered for a refund Cashfree cancelled: %', v_x;
  end if;
  select x into v_x from jsonb_array_elements(v->'failed') x where x->>'id' = v_r3::text;
  if v_x is null or not (v_x->>'can_retry')::boolean or v_x->>'no_retry' is not null then
    raise exception '2: a Cashfree refund that never reached Cashfree cannot be tried again: %', v_x;
  end if;
  begin
    perform public.admin_refund_retry(v_r2);
    raise exception '2: retry of a refund Cashfree cancelled was accepted';
  exception when others then if sqlerrm <> 'GATEWAY_CANCELLED' then raise; end if;
  end;
  -- Cancelled by the webhook (record_refund_event keeps Cashfree's id): the same.
  perform public.admin_refund_retry(v_r3);
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.record_refund_attempt(v_r3, '7003', 'pending', null);
  perform public.record_refund_event('7003', v_r3, false, 'Refund rejected at Cashfree');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_refund_retry(v_r3);
    raise exception '2: retry of a refund Cashfree rejected was accepted';
  exception when others then if sqlerrm <> 'GATEWAY_CANCELLED' then raise; end if;
  end;
  perform public.admin_refund_paid_outside(v_r2, 'UPI 3333 4444');
  perform set_config('request.jwt.claim.sub', '', true);

  -- Razorpay is unchanged: a failed Razorpay refund with Razorpay's id can be tried again.
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1)), 'upi', null, 0, null, null, null, false, false);
  v_o2 := (v->>'order_id')::uuid;
  perform public.attach_provider_order(v_o2, 'order_rvm_2', 'razorpay');
  perform public.confirm_payment(v_o2, 'order_rvm_2', 'pay_rvm_2', 'upi', null, (v->>'total')::bigint, 'razorpay');
  select id into v_pay2 from public.payments where order_id = v_o2 and provider = 'razorpay';
  v_r4 := public.queue_refund(v_pay2, 2000, 'Review refund 4');
  perform public.record_refund_attempt(v_r4, 'rfnd_rvm_4', 'pending', null);
  perform public.record_refund_event('rfnd_rvm_4', v_r4, false, 'Refund failed at Razorpay');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not (core.failed_refund_json((select r from public.refunds r where id = v_r4))->>'can_retry')::boolean then raise exception '2: Razorpay retry hidden'; end if;
  perform public.admin_refund_retry(v_r4);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 3: an extra payment's refund
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status)
  values (v_user, v_o, (select order_number from public.orders where id = v_o), 'refused', 4000, '{}', 0, 4000, 'open') returning id into v_dues;
  perform public.attach_dues_payment(v_dues, 'DUES-rvm-1', 4000);
  perform public.attach_dues_payment(v_dues, 'DUES-rvm-2', 4000);
  perform public.confirm_dues_payment('DUES-rvm-1', 'cfd-rvm-1', 4000, null);
  perform public.confirm_dues_payment('DUES-rvm-2', 'cfd-rvm-2', 4000, null);
  select * into v_extra from public.extra_payments where provider_payment_id = 'cfd-rvm-2';
  if v_extra.status <> 'pending' then raise exception '3 setup: %', to_jsonb(v_extra); end if;
  update public.extra_payments set status = 'processing', attempts = 1 where id = v_extra.id;
  if public.record_extra_refund_attempt(v_extra.id, 'cfx-rvm-1', 'pending', null) <> 'submitted' then raise exception '3 setup: not submitted'; end if;
  -- The gateway cancels it: failed, and an alert (nothing tries it again).
  perform public.record_refund_event('cfx-rvm-1', v_extra.id, false, 'Refund cancelled at Cashfree');
  if (select status from public.extra_payments where id = v_extra.id) <> 'failed'
     or (select count(*) from public.console_alerts where kind = 'extra_payment' and details->>'what' = 'refund_failed' and details->>'extra_payment_id' = v_extra.id::text) <> 1 then
    raise exception '3: an extra refund the gateway cancelled failed without an alert';
  end if;
  -- The same event again: no second alert.
  perform public.record_refund_event('cfx-rvm-1', v_extra.id, false, 'Refund cancelled at Cashfree');
  if (select count(*) from public.console_alerts where kind = 'extra_payment' and details->>'what' = 'refund_failed' and details->>'extra_payment_id' = v_extra.id::text) <> 1 then
    raise exception '3: alerted twice';
  end if;
  -- One left submitted (its webhook lost): handed to the worker after 6 hours, once per 6 hours.
  update public.extra_payments set status = 'submitted', provider_refund_id = 'cfx-rvm-2', updated_at = now() where id = v_extra.id;
  if exists (select 1 from public.claim_submitted_extra_refunds(6, 50) c where c.id = v_extra.id) then raise exception '3: asked too early'; end if;
  update public.extra_payments set updated_at = now() - interval '7 hours' where id = v_extra.id;
  select count(*) into v_n from public.claim_submitted_extra_refunds(6, 50) c
   where c.id = v_extra.id and c.provider = 'cashfree' and c.provider_order_id = 'DUES-rvm-2' and c.provider_refund_id = 'cfx-rvm-2' and c.amount = 4000;
  if v_n <> 1 then raise exception '3: the stuck extra refund was not handed to the worker'; end if;
  if exists (select 1 from public.claim_submitted_extra_refunds(6, 50) c where c.id = v_extra.id) then raise exception '3: asked twice in a row'; end if;
  perform public.record_refund_event('cfx-rvm-2', v_extra.id, true, null);
  if (select status from public.extra_payments where id = v_extra.id) <> 'processed' then raise exception '3: the answer was not recorded'; end if;
  -- Only the worker (service role) may claim them.
  if has_function_privilege('authenticated', 'public.claim_submitted_extra_refunds(integer, integer)', 'execute')
     or has_function_privilege('anon', 'public.claim_submitted_extra_refunds(integer, integer)', 'execute')
     or not has_function_privilege('service_role', 'public.claim_submitted_extra_refunds(integer, integer)', 'execute') then
    raise exception '3: grants';
  end if;
end $$;

-- ============================================================ 6: a morning checkout paid with another amount
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999916702');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_dawn uuid; v_milk uuid; v_addr uuid; r jsonb; v_pay uuid; v_amt bigint;
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Review Dawn', 'RVMM', '9 Review Early Lane', 23.6, 88.6, 5000, '09:00', '10:00') returning id into v_dawn;
  update public.morning_settings set store_ids = array[v_dawn];
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Review milk', 'rvm-milk', '500 ml', 2800, 2800, array['https://img.test/rvm1.jpg']) returning id into v_milk;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_dawn, v_milk, 40, true);
  delete from public.morning_items;
  insert into public.morning_items (product_id, name, sort) values (v_milk, 'Review milk', 10);
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng, recipient_name)
  values (v_user, 'Flat 7', 'Review Towers', 'Dawn', 'TS', '500081', 23.6, 88.601, 'Ravi') returning id into v_addr;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 10, '{1,2,3,4,5,6,7}', null, null);
  v_pay := (r->>'payment_id')::uuid;
  v_amt := (r->>'amount')::bigint;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.attach_morning_payment(v_pay, 'MORN-rvm-1', v_amt);
  if public.confirm_morning_payment('MORN-rvm-1', 'cfm-rvm-1', v_amt + 500, 'upi', null) <> 'amount_mismatch' then raise exception '6 setup'; end if;
  -- That checkout is closed: morning-pay finds no open one and opens a new checkout.
  if exists (select 1 from jsonb_array_elements(public.morning_payment_checkout(v_pay, v_user)->'attempts') a where a->>'status' = 'created') then
    raise exception '6: the checkout paid with another amount is still the open one: %', public.morning_payment_checkout(v_pay, v_user);
  end if;
  -- Reported again (the checkout's check): still amount_mismatch, nothing new.
  if public.confirm_morning_payment('MORN-rvm-1', 'cfm-rvm-1', v_amt + 500, 'upi', null) <> 'amount_mismatch'
     or (select count(*) from public.extra_payments where provider_payment_id = 'cfm-rvm-1') <> 1 then
    raise exception '6: the repeat';
  end if;
  perform public.attach_morning_payment(v_pay, 'MORN-rvm-2', v_amt);
  if public.confirm_morning_payment('MORN-rvm-2', 'cfm-rvm-2', v_amt, 'upi', null) <> 'captured' then
    raise exception '6: the new checkout''s payment was not captured';
  end if;
  if (select status from public.morning_payments where id = v_pay) <> 'captured' then
    raise exception '6: the booking could not be paid after a payment with another amount';
  end if;
end $$;

rollback;
