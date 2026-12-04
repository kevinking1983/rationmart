-- Runs after smoke.sql (build "pay", 0160). Payments and the AI record:
--   H1  a gateway order opened for one order never pays another (the notes trick);
--   M1  a payment short of what is due places nothing, is refunded in full, the checkout row stays, alert;
--   R2  a morning booking paid twice, or with another amount: recorded, refunded, alert (no error);
--   R17 dues paid twice, or beyond what was owed: the extra is refunded, alert;
--   R61 a paid gateway order with no RATION order here: held for a person, alert;
--   the extra refunds' worker functions and the refund webhook; Seen closes the alert;
--   M2  ai_record_recommendation through the API needs the AI functions' key; bad costs refused.
-- Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900071');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid; v_dawn uuid;
  v_addr uuid;
  p_rice uuid; v_milk uuid;
  v_items jsonb;
  v_a uuid; v_b uuid; v_c uuid;
  v_due bigint;
  r jsonb;
  v_pay uuid; v_pay2 uuid; v_amt bigint; v_amt2 bigint;
  v_dues uuid; v_dues2 uuid;
  v_extra public.extra_payments%rowtype;
  v_alerts integer;
  v_text text;
  v_id uuid;
  v_ok boolean;
begin
  if v_admin is null or v_staff is null or v_user is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Pay Store', 'PAY1', '1 Pay Street', 26.6, 85.1, 3000, 0, 0, 100) returning id into v_store;
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '9 Pay Lane', 'Muzaffarpur', 'BR', '842001', 26.6, 85.1) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Pay Rice', 'pay-rice', '1 kg', 11000, 10000, 0, '1006') returning id into p_rice;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, p_rice, 'intake', 500, 'pay test');
  update public.inventory set listed = true where store_id = v_store;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_preferences where user_id = v_user;
  update public.profiles set wallet_balance = 0 where id = v_user;

  -- ================================================================ H1: the notes trick
  v_a := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 20)), 'upi', null, 0, null, null, null, true)->>'order_id')::uuid;
  v_b := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 1)), 'upi', null, 0, null, null, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_a, 'PAY_rzp_a', 'razorpay');
  perform public.attach_provider_order(v_b, 'PAY_rzp_b', 'razorpay');
  begin
    -- B's Razorpay order, paid with B's small amount, claimed for A (notes.order_id = A).
    perform public.confirm_payment(v_a, 'PAY_rzp_b', 'pay_h1', 'upi', null, public.order_amount_due(v_b), 'razorpay');
    raise exception 'H1: expected ORDER_MISMATCH';
  exception when others then
    if sqlerrm <> 'ORDER_MISMATCH' then raise; end if;
  end;
  if (select status from public.orders where id = v_a) <> 'pending_payment'
     or exists (select 1 from public.payments where provider_payment_id = 'pay_h1') then
    raise exception 'H1: order A was paid by B''s checkout';
  end if;
  -- B's own payment still places B.
  if public.confirm_payment(v_b, 'PAY_rzp_b', 'pay_h1', 'upi', null, public.order_amount_due(v_b), 'razorpay') <> 'placed' then
    raise exception 'H1: B not placed by its own payment';
  end if;

  -- ================================================================ M1: a short payment
  v_c := v_a;
  perform public.attach_provider_order(v_c, 'PAY_cf_c2', 'cashfree');
  v_due := public.order_amount_due(v_c);
  v_alerts := (select count(*) from public.console_alerts where kind = 'extra_payment');
  -- A late payment on the old, smaller checkout (PAY_cf_c1, no longer attached): ₹100 less.
  if public.confirm_payment(v_c, 'PAY_cf_c1', 'cf_short', 'upi', null, v_due - 10000, 'cashfree') <> 'pending_payment' then
    raise exception 'M1: a short payment placed the order';
  end if;
  if (select status from public.orders where id = v_c) <> 'pending_payment'
     or not exists (select 1 from public.refunds f join public.payments p on p.id = f.payment_id
                     where p.provider_payment_id = 'cf_short' and f.amount = v_due - 10000 and f.status = 'pending')
     or not exists (select 1 from public.payments where order_id = v_c and status = 'created' and provider_order_id = 'PAY_cf_c2')
     or public.order_amount_due(v_c) <> v_due
     or (select count(*) from public.console_alerts where kind = 'extra_payment' and details->>'what' = 'order_short' and (details->>'order_id')::uuid = v_c) <> 1 then
    raise exception 'M1: the short payment was not recorded, refunded and alerted: %',
      (select jsonb_agg(to_jsonb(p)) from public.payments p where order_id = v_c);
  end if;
  -- The same short payment reported again: nothing new.
  perform public.confirm_payment(v_c, 'PAY_cf_c1', 'cf_short', 'upi', null, v_due - 10000, 'cashfree');
  if (select count(*) from public.refunds f join public.payments p on p.id = f.payment_id where p.provider_payment_id = 'cf_short') <> 1 then
    raise exception 'M1: refunded twice';
  end if;
  -- The full payment on the open checkout places it.
  if public.confirm_payment(v_c, 'PAY_cf_c2', 'cf_full', 'upi', null, v_due, 'cashfree') <> 'placed' then
    raise exception 'M1: the full payment did not place the order';
  end if;

  -- ================================================================ R2: morning deliveries
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Pay Dawn', 'PAYM', '9 Early Lane', 23.6, 88.6, 5000, '09:00', '10:00') returning id into v_dawn;
  update public.morning_settings set store_ids = array[v_dawn];
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Pay milk', 'pay-milk', '500 ml', 2800, 2800, array['https://img.test/pay1.jpg']) returning id into v_milk;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_dawn, v_milk, 40, true);
  delete from public.morning_items;
  insert into public.morning_items (product_id, name, sort) values (v_milk, 'Pay milk', 10);
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng, recipient_name)
  values (v_user, 'Flat 9', 'Early Towers', 'Dawn', 'TS', '500081', 23.6, 88.601, 'Asha') returning id into v_addr;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 10, '{1,2,3,4,5,6,7}', null, null);
  v_pay := (r->>'payment_id')::uuid;
  v_amt := (r->>'amount')::bigint;
  perform set_config('request.jwt.claim.sub', '', true);
  -- Two checkouts (UPI left pending, then card), both paid.
  perform public.attach_morning_payment(v_pay, 'MORN-pay-1', v_amt);
  perform public.attach_morning_payment(v_pay, 'MORN-pay-2', v_amt);
  if public.confirm_morning_payment('MORN-pay-1', 'cfm-1', v_amt, 'upi', null) <> 'captured' then raise exception 'R2: first not captured'; end if;
  if public.confirm_morning_payment('MORN-pay-2', 'cfm-2', v_amt, 'card', null) <> 'already_paid' then raise exception 'R2: second not already_paid'; end if;
  select * into v_extra from public.extra_payments where provider_payment_id = 'cfm-2';
  if v_extra.id is null or v_extra.source <> 'morning' or v_extra.refund_amount <> v_amt or v_extra.status <> 'pending'
     or v_extra.provider_order_id <> 'MORN-pay-2' or v_extra.morning_payment_id <> v_pay
     or not exists (select 1 from public.console_alerts where kind = 'extra_payment' and details->>'what' = 'morning_twice' and (details->>'extra_payment_id')::uuid = v_extra.id) then
    raise exception 'R2: the second payment was not recorded for a refund: %', to_jsonb(v_extra);
  end if;
  -- Reported again (the webhook and the checkout's check): one record, one alert.
  perform public.confirm_morning_payment('MORN-pay-2', 'cfm-2', v_amt, 'card', null);
  if (select count(*) from public.extra_payments where provider_payment_id = 'cfm-2') <> 1
     or (select count(*) from public.console_alerts where kind = 'extra_payment' and details->>'extra_payment_id' = v_extra.id::text) <> 1 then
    raise exception 'R2: recorded twice';
  end if;
  -- Another booking paid with another amount: no error (the webhook answered 500 before), refunded, still payable.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2)), 10, '{1,2,3,4,5,6,7}', null, null);
  v_pay2 := (r->>'payment_id')::uuid;
  v_amt2 := (r->>'amount')::bigint;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.attach_morning_payment(v_pay2, 'MORN-pay-3', v_amt2);
  if public.confirm_morning_payment('MORN-pay-3', 'cfm-3', v_amt2 + 500, 'upi', null) <> 'amount_mismatch' then
    raise exception 'R2: another amount';
  end if;
  if (select status from public.morning_payments where id = v_pay2) <> 'created'
     or not exists (select 1 from public.extra_payments where provider_payment_id = 'cfm-3' and refund_amount = v_amt2 + 500 and status = 'pending') then
    raise exception 'R2: another amount was not refunded';
  end if;

  -- ================================================================ R17: dues
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status)
  values (v_user, v_a, (select order_number from public.orders where id = v_a), 'refused', 5000, '{}', 0, 5000, 'open') returning id into v_dues;
  perform public.attach_dues_payment(v_dues, 'DUES-pay-1', 5000);
  perform public.attach_dues_payment(v_dues, 'DUES-pay-2', 5000);
  if public.confirm_dues_payment('DUES-pay-1', 'cfd-1', 5000, null) <> 'paid' then raise exception 'R17: first did not pay the dues'; end if;
  perform public.confirm_dues_payment('DUES-pay-2', 'cfd-2', 5000, null);
  if not exists (select 1 from public.extra_payments where provider_payment_id = 'cfd-2' and source = 'dues' and dues_id = v_dues and refund_amount = 5000 and status = 'pending')
     or exists (select 1 from public.extra_payments where provider_payment_id = 'cfd-1') then
    raise exception 'R17: dues paid twice kept the money';
  end if;
  -- Beyond what was owed: ₹30 of an old checkout, then ₹50 of the new one: ₹30 goes back.
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status)
  values (v_user, v_b, (select order_number from public.orders where id = v_b), 'refused', 5000, '{}', 0, 5000, 'open') returning id into v_dues2;
  perform public.attach_dues_payment(v_dues2, 'DUES-pay-3', 3000);
  perform public.attach_dues_payment(v_dues2, 'DUES-pay-4', 5000);
  if public.confirm_dues_payment('DUES-pay-3', 'cfd-3', 3000, null) <> 'open' then raise exception 'R17: part payment'; end if;
  if public.confirm_dues_payment('DUES-pay-4', 'cfd-4', 5000, null) <> 'paid' then raise exception 'R17: second part'; end if;
  if not exists (select 1 from public.extra_payments where provider_payment_id = 'cfd-4' and paid = 5000 and refund_amount = 3000) then
    raise exception 'R17: the extra beyond what was owed';
  end if;

  -- ================================================================ R61: a payment with no order here
  perform public.record_unmatched_payment('cashfree', 'RM-lost-1', 'cf-lost-1', 25000, gen_random_uuid()::text);
  perform public.record_unmatched_payment('cashfree', 'RM-lost-1', 'cf-lost-1', 25000, null);
  if (select count(*) from public.extra_payments where provider_payment_id = 'cf-lost-1' and source = 'no_order' and status = 'held' and refund_amount = 0) <> 1
     or (select count(*) from public.console_alerts a join public.extra_payments e on e.id = (a.details->>'extra_payment_id')::uuid
          where e.provider_payment_id = 'cf-lost-1' and a.details->>'what' = 'no_order') <> 1 then
    raise exception 'R61: not held and alerted once';
  end if;
  -- A payment recorded against an order is not held.
  perform public.record_unmatched_payment('cashfree', 'PAY_cf_c2', 'cf_full', 1, null);
  if exists (select 1 from public.extra_payments where provider_payment_id = 'cf_full') then raise exception 'R61: held a recorded payment'; end if;

  -- ================================================================ The worker and the webhook
  update public.extra_payments set next_attempt_at = now() - interval '1 minute' where status = 'pending';
  if (select count(*) from public.claim_extra_refunds(50) c where c.provider_payment_id in ('cfm-2', 'cfm-3', 'cfd-2', 'cfd-4')) <> 4 then
    raise exception 'claim: the four extra refunds';
  end if;
  if exists (select 1 from public.claim_extra_refunds(50) c where c.provider_payment_id = 'cf-lost-1') then raise exception 'claim: held one claimed'; end if;
  if public.record_extra_refund_attempt(v_extra.id, 'cfr-1', 'pending', null) <> 'submitted' then raise exception 'attempt: submitted'; end if;
  perform public.record_refund_event('cfr-1', v_extra.id, true, null);
  if (select status from public.extra_payments where id = v_extra.id) <> 'processed' then raise exception 'webhook: extra refund processed'; end if;
  -- An error goes back to pending with a wait; the sixth fails and alerts.
  select id into v_id from public.extra_payments where provider_payment_id = 'cfd-2';
  if public.record_extra_refund_attempt(v_id, null, null, 'Cashfree down') <> 'pending' then raise exception 'attempt: retry'; end if;
  update public.extra_payments set status = 'processing', attempts = 6 where id = v_id;
  if public.record_extra_refund_attempt(v_id, null, null, 'Cashfree down') <> 'failed' then raise exception 'attempt: the sixth error fails'; end if;
  if not exists (select 1 from public.console_alerts where details->>'what' = 'refund_failed' and details->>'extra_payment_id' = v_id::text) then
    raise exception 'attempt: the sixth error fails and alerts';
  end if;

  -- ================================================================ Seen closes a payment alert (admins only)
  select id into v_id from public.console_alerts where kind = 'extra_payment' and closed_at is null limit 1;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.console_alert_seen(v_id);
    raise exception 'seen: expected FORBIDDEN for store staff';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.console_alert_seen(v_id);
  if (select closed_at is null or close_reason <> 'seen' from public.console_alerts where id = v_id) then raise exception 'seen: not closed'; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ================================================================ M2: only the AI functions record
  update public.ai_features set mode = 'on', monthly_budget_usd = 10 where key = 'ask_data';
  create schema if not exists vault;
  create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);
  delete from vault.decrypted_secrets where name = 'ration_service_role_key';
  insert into vault.decrypted_secrets values ('ration_service_role_key', 'pay-test-service-key');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  -- An API request (PostgREST sets the method and the headers) with only the AI header: refused.
  perform set_config('request.method', 'POST', true);
  perform set_config('request.headers', '{"x-ration-service": "ai"}', true);
  execute 'set local role ai_service';
  begin
    perform public.ai_record_recommendation('ask_data', null, null, null, '{}', null, 'x', 'pending', null, 1, 1, 1, -999999);
    raise exception 'M2: expected FORBIDDEN without the key';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  -- A wrong key: refused.
  perform set_config('request.headers', '{"x-ration-service": "ai", "x-ration-ai-key": "0000"}', true);
  execute 'set local role ai_service';
  begin
    perform public.ai_record_recommendation('ask_data', null, null, null, '{}', null, 'x', 'pending', null, 1, 1, 1, 0.01);
    raise exception 'M2: expected FORBIDDEN with a wrong key';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  -- The AI functions' key (as aiRecordKey in _shared/serviceKey.ts works it out): recorded; a negative cost is refused.
  perform set_config('request.headers', jsonb_build_object('x-ration-service', 'ai',
    'x-ration-ai-key', encode(sha256(convert_to('pay-test-service-key:ai-record', 'UTF8')), 'hex'))::text, true);
  execute 'set local role ai_service';
  v_id := public.ai_record_recommendation('ask_data', null, null, null, '{}', null, 'x', 'pending', null, 1, 1, 1, 0.01);
  begin
    perform public.ai_record_recommendation('ask_data', null, null, null, '{}', null, 'x', 'pending', null, 1, 1, 1, -999999);
    raise exception 'M2: expected BAD_REQUEST for a negative cost';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.ai_record_recommendation('ask_data', null, null, null, '{}', null, 'x', 'pending', null, 1, -5, 1, 0);
    raise exception 'M2: expected BAD_REQUEST for negative tokens';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  execute 'reset role';
  if v_id is null or (select cost_usd from public.ai_recommendations where id = v_id) <> 0.01 then raise exception 'M2: the keyed record'; end if;
  perform set_config('request.method', '', true);
  perform set_config('request.headers', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
