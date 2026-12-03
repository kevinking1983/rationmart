-- Runs after smoke.sql (0089). The RATION wallet plus UPI, card or cash: the wallet pays what it
-- can and the rest is paid online or at the door. Wallet + UPI paid (the gateway's order is the
-- rest only); a short pick and help-request refunds go back whole, as the customer chose (0093:
-- all to UPI up to what it holds, only the rest back to the wallet, never shared in proportion);
-- the bill and the CA's books agree; an online payment that failed, never completed or
-- came late (the wallet part always comes back); cancelled before delivery after a short pick (no
-- money back twice); the customer's choice of wallet refunds; a wallet that covers everything; cash
-- on delivery with a wallet part (the rider collects only the rest: next stop, today's cash, the
-- summary, the delivery code's cash threshold); a short pick below the wallet part. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_user uuid := (select id from public.profiles where phone = '919999900071');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_addr uuid;
  p_rice uuid;
  v_items5 jsonb;
  v_res jsonb;
  v_a uuid; v_b uuid; v_b2 uuid; v_c uuid; v_d uuid; v_d2 uuid; v_d3 uuid; v_e uuid; v_h uuid; v_i uuid;
  v_ticket uuid;
  v_bill jsonb;
  v jsonb;
  v_n bigint;
  v_before jsonb;
  v_reserved integer;
  v_cash_before bigint;
  v_summary_before bigint;
begin
  if v_admin is null or v_rider is null or v_user is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- A dark store of our own with no delivery fee (every total is items + ₹5 handling), its address,
  -- and one product at ₹100.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Split Store', 'SPL1', '1 Split Street', 26.5, 85.0, 3000, 0, 0, 100) returning id into v_store;
  -- pricing build (0141): this store keeps the fees these tests were written for (Pricing and margins overrides).
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '9 Split Lane', 'Muzaffarpur', 'BR', '842001', 26.5, 85.0) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Split Rice', 'split-rice', '1 kg', 11000, 10000, 0, '1006') returning id into p_rice;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, p_rice, 'intake', 200, 'wallet split test');
  update public.inventory set listed = true where store_id = v_store;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_preferences where user_id = v_user;
  v_items5 := jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 5));   -- ₹500 + ₹5 = ₹505

  -- ================================================================ A. Wallet ₹300 + UPI ₹205, paid
  update public.profiles set wallet_balance = 30000 where id = v_user;
  v_res := public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, 50500, null, true);
  v_a := (v_res->>'order_id')::uuid;
  if v_res->>'status' <> 'pending_payment' or v_res->>'payment_method' <> 'upi' or (v_res->>'total')::bigint <> 50500
     or (v_res->>'wallet_paid')::bigint <> 30000 or (v_res->>'to_pay')::bigint <> 20500 then
    raise exception 'A placed: %', v_res;
  end if;
  if (select wallet_balance from public.profiles where id = v_user) <> 0
     or (select wallet_paid from public.orders where id = v_a) <> 30000
     or public.order_amount_due(v_a) <> 20500
     or (select array_agg(provider || ':' || status || ':' || amount order by provider) from public.payments where order_id = v_a)
        <> array['razorpay:created:20500', 'wallet:captured:30000']
     or (select amount from public.wallet_transactions where order_id = v_a and kind = 'order_debit') <> -30000 then
    raise exception 'A: the wallet part or the rest is wrong';
  end if;
  -- Once the online part is paid the customer cannot close it any more.
  perform public.attach_provider_order(v_a, 'RT_split_a', 'cashfree');
  if public.confirm_payment(v_a, 'RT_split_a', 'cf_split_a', 'upi', null, 20500, 'cashfree') <> 'placed' then raise exception 'A not placed'; end if;
  begin
    perform public.cancel_order(v_a, v_user, 'Payment cancelled', true);
    raise exception 'expected ORDER_CANNOT_BE_CANCELLED';
  exception when others then
    if sqlerrm <> 'ORDER_CANNOT_BE_CANCELLED' then raise; end if;
  end;
  if public.order_amount_due(v_a) <> 0 then raise exception 'A still shows something due'; end if;

  -- A short pick (4 of 5): ₹100 back, all of it to UPI (0093; 0089 shared it ₹59.40 wallet, ₹40.60 UPI).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.staff_short_pick((select id from public.order_items where order_id = v_a), 4);
  if (v->>'refunded')::bigint <> 10000 or (v->>'total')::bigint <> 40500 then raise exception 'A short pick: %', v; end if;
  if (select wallet_balance from public.profiles where id = v_user) <> 0
     or (select r.amount from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_a) <> 10000
     or (select back_to_wallet || ':' || status from public.payments where order_id = v_a and provider = 'wallet') <> '0:captured'
     or (select wallet_paid from public.orders where id = v_a) <> 30000
     or (select array_agg(destination || ':' || amount || ':' || to_wallet order by destination) from public.order_adjustments where order_id = v_a)
        <> array['original:10000:0']
     or not exists (select 1 from public.order_events where order_id = v_a
                     and note = '₹100 refunded: Split Rice was out of stock (to your original payment)') then
    raise exception 'A short pick not refunded whole to UPI';
  end if;
  -- Called again with nothing changed, nothing more goes back.
  if public.refund_order_difference(v_a, 'short_pick', 'Split Rice') <> 0 then raise exception 'A refunded twice'; end if;

  -- Delivered; a help request refunds ₹20 "to the original payment": all ₹20 to UPI (0089: ₹11.88
  -- wallet, ₹8.12 UPI).
  perform public.advance_order(v_a, 'delivered', null, null);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('SPLIT-T1', v_user, v_a, 'other', now()) returning id into v_ticket;
  perform public.pay_support_refund(v_ticket, 2000, 'original', '[]', null, null);
  if (select wallet_balance from public.profiles where id = v_user) <> 0
     or (select f.amount from public.support_refunds s join public.refunds f on f.id = s.refund_id where s.ticket_id = v_ticket) <> 2000
     or (select to_wallet from public.support_refunds where ticket_id = v_ticket) <> 0
     or exists (select 1 from public.wallet_transactions where order_id = v_a and note = 'Support SPLIT-T1')
     or (select back_to_wallet from public.payments where order_id = v_a and provider = 'wallet') <> 0 then
    raise exception 'A help-request refund not whole to UPI';
  end if;
  -- ₹100 more "to the original payment": UPI holds only ₹85 now, so ₹85 to UPI and the ₹15 left
  -- back to the wallet, where it came from (one refund, one line).
  perform public.pay_support_refund(v_ticket, 10000, 'original', '[]', null, null);
  if (select wallet_balance from public.profiles where id = v_user) <> 1500
     or (select f.amount || ':' || s.to_wallet from public.support_refunds s join public.refunds f on f.id = s.refund_id where s.ticket_id = v_ticket and s.amount = 10000) <> '8500:1500'
     or (select w.split_refund_id from public.wallet_transactions w where w.order_id = v_a and w.note = 'Support SPLIT-T1')
        is distinct from (select refund_id from public.support_refunds where ticket_id = v_ticket and amount = 10000)
     or (select back_to_wallet from public.payments where order_id = v_a and provider = 'wallet') <> 1500
     or (select wallet_paid from public.orders where id = v_a) <> 28500 then
    raise exception 'A help-request refund beyond UPI: the rest not back to the wallet';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- The bill: two payments adding up to the total paid, every refund listed (the split one as one
  -- line carrying its wallet part), net paid = ₹405 - ₹20 - ₹100.
  v_bill := public.order_bill(v_a);
  if (v_bill->>'total')::bigint <> 40500 or (v_bill->>'paid')::bigint <> 50500 or (v_bill->>'to_pay')::bigint <> 0
     or (v_bill->>'refunded')::bigint <> 22000 or (v_bill->>'net_paid')::bigint <> 28500
     or (select array_agg((p->>'method') || ':' || (p->>'amount') || ':' || (p->>'state') order by p->>'method') from jsonb_array_elements(v_bill->'payments') p)
        <> array['ration_wallet:30000:paid', 'upi:20500:paid']
     or (select array_agg((a->>'to') || ':' || (a->>'amount') || ':' || (a->>'wallet_part') order by a->>'to', (a->>'amount')::bigint, (a->>'wallet_part')::bigint) from jsonb_array_elements(v_bill->'after') a)
        <> array['original:2000:0', 'original:10000:0', 'original:10000:1500'] then
    raise exception 'A bill: %', v_bill;
  end if;
  -- The CA's books agree: the payments (online + wallet = paid), the refunds to the wallet, and
  -- the sales register's order total = the bill's total.
  v := public.books_payments(current_date, null, null, array[v_a]);
  if (v->'totals'->>'online')::bigint <> 20500 or (v->'totals'->>'wallet_payments')::bigint <> 30000
     or (v->'totals'->>'online')::bigint + (v->'totals'->>'wallet_payments')::bigint <> (v_bill->>'paid')::bigint
     or (v->'totals'->>'refunds_to_wallet')::bigint <> 1500 then
    raise exception 'A books payments: %', v->'totals';
  end if;
  v := public.books_sales_register(current_date, null, null, array[v_a]);
  if jsonb_array_length(v->'orders') <> 1 or (v->'orders'->0->>'total')::bigint <> (v_bill->>'total')::bigint
     or (v->'totals'->>'line_total')::bigint <> (v_bill->>'item_total')::bigint then
    raise exception 'A sales register: %', v;
  end if;

  -- ================================================================ B. The online part fails
  update public.profiles set wallet_balance = 30000 where id = v_user;
  v_reserved := (select reserved from public.inventory where store_id = v_store and product_id = p_rice);
  v_b := (public.place_order(v_user, v_store, v_addr, v_items5, 'card', null, 0, null, null, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_b, 'RT_split_b', 'cashfree');
  if (select wallet_balance from public.profiles where id = v_user) <> 0 then raise exception 'B wallet part not taken'; end if;
  -- The checkout failed: the customer closes it (the wallet part does not stop them) and gets it back at once.
  v := public.cancel_order(v_b, v_user, 'Payment failed', true);
  if (v->>'refund_wallet')::bigint <> 30000 or (v->>'refund_online')::bigint <> 0
     or (select wallet_balance from public.profiles where id = v_user) <> 30000
     or (select status from public.orders where id = v_b) <> 'cancelled'
     or (select wallet_paid from public.orders where id = v_b) <> 0
     or (select array_agg(provider || ':' || status order by provider) from public.payments where order_id = v_b) <> array['cashfree:failed', 'wallet:refunded']
     or (select note from public.wallet_transactions where order_id = v_b and kind = 'refund') <> 'Payment not completed'
     or (select reserved from public.inventory where store_id = v_store and product_id = p_rice) <> v_reserved then
    raise exception 'B: the wallet part did not come back: %', v;
  end if;
  v_bill := public.order_bill(v_b);
  if (v_bill->>'net_paid')::bigint <> 0 or (v_bill->>'to_pay')::bigint <> 0 then raise exception 'B bill: %', v_bill; end if;
  -- The payment went through after all, late: it goes back in full; nothing is lost either way.
  perform public.confirm_payment(v_b, 'RT_split_b', 'cf_split_b', 'card', null, 20500, 'cashfree');
  if (select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_b) <> 20500
     or (select status from public.orders where id = v_b) <> 'cancelled' then
    raise exception 'B late payment not refunded';
  end if;
  -- Never paid: the unpaid-order sweep closes it and the wallet part comes back.
  v_b2 := (public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true)->>'order_id')::uuid;
  if not public.expire_unpaid_order(v_b2) then raise exception 'B2 not expired'; end if;
  if (select wallet_balance from public.profiles where id = v_user) <> 30000 then
    raise exception 'B2: expiry kept the wallet part';
  end if;

  -- ================================================================ C. Cancelled after a short pick
  v_c := (public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_c, 'RT_split_c', 'razorpay');
  perform public.confirm_payment(v_c, 'RT_split_c', 'pay_split_c', null, null, null, 'razorpay');
  if (select amount from public.payments where order_id = v_c and provider = 'razorpay') <> 20500 then raise exception 'C online part wrong'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_c), 3);   -- ₹200 back, all to UPI (0089: ₹118.81 wallet)
  if (select wallet_balance from public.profiles where id = v_user) <> 0
     or (select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_c) <> 20000 then
    raise exception 'C short pick not whole to UPI';
  end if;
  v := public.cancel_order(v_c, v_admin, 'Store could not pack the order', false);
  -- What is left of each part, never the first refund again: UPI 205 - 200, the wallet's 300 back to the wallet.
  if (v->>'refund_wallet')::bigint <> 30000 or (v->>'refund_online')::bigint <> 500
     or (select wallet_balance from public.profiles where id = v_user) <> 30000
     or (select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_c) <> 20500
     -- one refund, one line on the bill: ₹5 back to UPI · ₹300 back to the wallet
     or (select array_agg((a->>'amount') || ':' || (a->>'wallet_part') order by (a->>'amount')::bigint, a::text) from jsonb_array_elements(public.order_bill(v_c)->'after') a)
        <> array['20000:0', '30500:30000'] then
    raise exception 'C cancellation gave back the wrong amounts: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ================================================================ H. The customer chose wallet refunds
  insert into public.customer_preferences (user_id, refund_to) values (v_user, 'wallet');
  v_h := (public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_h, 'RT_split_h', 'cashfree');
  perform public.confirm_payment(v_h, 'RT_split_h', 'cf_split_h', 'upi', null, 20500, 'cashfree');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_h), 4);   -- ₹100, all to the wallet, off its wallet part
  if (select wallet_balance from public.profiles where id = v_user) <> 10000
     or (select array_agg(destination || ':' || amount) from public.order_adjustments where order_id = v_h) <> array['wallet:10000']
     or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_h)
     or (select back_to_wallet from public.payments where order_id = v_h and provider = 'wallet') <> 10000
     or (select back_to_wallet from public.payments where order_id = v_h and provider = 'cashfree') <> 0 then
    raise exception 'H wallet refunds';
  end if;
  -- Cancelled: the wallet choice takes the whole refund, the UPI part too (0089 sent ₹164.40 to UPI).
  v := public.cancel_order(v_h, v_admin, 'Customer asked us to cancel', false);
  if (v->>'refund_wallet')::bigint <> 40500 or (v->>'refund_online')::bigint <> 0
     or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_h)
     or (select wallet_balance from public.profiles where id = v_user) <> 50500 then
    raise exception 'H cancellation: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_preferences where user_id = v_user;

  -- ================================================================ I. Wallet only: short pick, then cancelled
  update public.profiles set wallet_balance = 50500 where id = v_user;
  v_i := (public.place_order(v_user, v_store, v_addr, v_items5, 'ration_wallet')->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_i), 4);
  v := public.cancel_order(v_i, v_admin, 'Store closed early', false);
  perform set_config('request.jwt.claim.sub', '', true);
  if (v->>'refund_wallet')::bigint <> 40500 or (select wallet_balance from public.profiles where id = v_user) <> 50500 then
    raise exception 'I: a wallet order refunded twice: %', v;
  end if;

  -- ================================================================ E. The wallet covers everything
  update public.profiles set wallet_balance = 100000 where id = v_user;
  v_res := public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true);
  v_e := (v_res->>'order_id')::uuid;
  if v_res->>'payment_method' <> 'ration_wallet' or v_res->>'status' <> 'placed' or (v_res->>'to_pay')::bigint <> 0
     or (v_res->>'wallet_paid')::bigint <> 50500 or (select wallet_balance from public.profiles where id = v_user) <> 49500
     or (select count(*) from public.payments where order_id = v_e) <> 1 or (select wallet_paid from public.orders where id = v_e) <> 50500 then
    raise exception 'E: %', v_res;
  end if;
  -- An empty wallet: an ordinary order.
  update public.profiles set wallet_balance = 0 where id = v_user;
  v_res := public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true);
  if (v_res->>'wallet_paid')::bigint <> 0 or (v_res->>'to_pay')::bigint <> 50500
     or (select count(*) from public.payments where order_id = (v_res->>'order_id')::uuid) <> 1 then
    raise exception 'E empty wallet: %', v_res;
  end if;

  -- ================================================================ D. Cash on delivery with a wallet part
  -- 15 kg = ₹1,505: ₹800 from the wallet, ₹705 at the door. Cash under ₹1,000: no delivery code,
  -- although the same order all in cash needs one.
  update public.profiles set wallet_balance = 80000 where id = v_user;
  v_res := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 15)), 'cod', null, 0, null, 150500, null, true);
  v_d := (v_res->>'order_id')::uuid;
  if v_res->>'status' <> 'placed' or v_res->>'payment_method' <> 'cod' or (v_res->>'to_pay')::bigint <> 70500
     or public.order_cash_to_collect(v_d) <> 70500 or public.order_amount_due(v_d) <> 70500
     or (select core.door_code_required(o) from public.orders o where o.id = v_d) then
    raise exception 'D placed: %', v_res;
  end if;
  v_d2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 15)), 'cod')->>'order_id')::uuid;
  if public.order_cash_to_collect(v_d2) <> 150500 or not (select core.door_code_required(o) from public.orders o where o.id = v_d2) then
    raise exception 'D2: an all-cash order over ₹1,000 needs the code';
  end if;
  -- A short pick before delivery: the cash to collect comes down, nothing goes back to the wallet.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.staff_short_pick((select id from public.order_items where order_id = v_d), 14);
  if (v->>'refunded')::bigint <> 0 or public.order_cash_to_collect(v_d) <> 60500 or (select wallet_paid from public.orders where id = v_d) <> 80000 then
    raise exception 'D short pick: %', v;
  end if;
  -- An admin edit that sets the open payment to the total: it stays the rest.
  update public.payments p set amount = o.total from public.orders o where o.id = v_d and p.order_id = v_d and p.status = 'created';
  if public.order_cash_to_collect(v_d) <> 60500 then raise exception 'D open payment lost the wallet part'; end if;
  update public.orders set rider_id = v_rider where id = v_d;
  perform public.advance_order(v_d, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v_before := public.rider_cash_today();
  v_summary_before := (public.rider_summary()->>'cod_collected_today')::bigint;
  if (public.rider_next_stop(v_d)->>'cash_to_collect')::bigint <> 60500 then raise exception 'D next stop cash'; end if;
  perform public.rider_update_location(26.5002, 85.0);
  v := public.rider_deliver(v_d, 'cash', null, null, null);
  if not (v->>'delivered')::boolean then raise exception 'D not delivered without a code: %', v; end if;
  v := public.rider_cash_today();
  if (v->>'collected_cash')::bigint - (v_before->>'collected_cash')::bigint <> 60500
     or (v_before->>'to_collect')::bigint - (v->>'to_collect')::bigint <> 60500
     or (public.rider_summary()->>'cod_collected_today')::bigint - v_summary_before <> 60500 then
    raise exception 'D rider cash: before % after %', v_before, v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  v_bill := public.order_bill(v_d);
  if (v_bill->>'total')::bigint <> 140500 or (v_bill->>'paid')::bigint <> 140500 or (v_bill->>'to_pay')::bigint <> 0
     or (select array_agg((p->>'method') || ':' || (p->>'amount') || ':' || coalesce(p->>'collected_via', '-') order by p->>'method') from jsonb_array_elements(v_bill->'payments') p)
        <> array['cod:60500:cash', 'ration_wallet:80000:-'] then
    raise exception 'D bill: %', v_bill;
  end if;

  -- D3. A short pick below the wallet part: nothing to collect, the excess back to the wallet.
  update public.profiles set wallet_balance = 20000 where id = v_user;
  v_d3 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 3)), 'cod', null, 0, null, null, null, true)->>'order_id')::uuid;
  if public.order_cash_to_collect(v_d3) <> 10500 then raise exception 'D3 cash'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.staff_short_pick((select id from public.order_items where order_id = v_d3), 1);   -- total ₹105, wallet paid ₹200
  if (v->>'refunded')::bigint <> 9500 or public.order_cash_to_collect(v_d3) <> 0 or (select wallet_balance from public.profiles where id = v_user) <> 9500
     or (select wallet_paid from public.orders where id = v_d3) <> 10500 then
    raise exception 'D3 short pick: %', v;
  end if;
  update public.orders set rider_id = v_rider where id = v_d3;
  perform public.advance_order(v_d3, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v_n := (public.rider_cash_today()->>'to_collect_orders')::bigint;
  if exists (select 1 from public.orders o where o.id = v_d3 and public.order_cash_to_collect(o.id) > 0) then raise exception 'D3 still to collect'; end if;
  v := public.rider_deliver(v_d3, null, null, null, null);   -- nothing to collect: no cash or UPI asked
  if not (v->>'delivered')::boolean or (public.rider_cash_today()->>'to_collect_orders')::bigint <> v_n then raise exception 'D3 delivery: %', v; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ================================================================ Where a refund comes from (0093)
  -- Whole: "original" takes UPI first, then the wallet part; "wallet" the wallet part first; nothing
  -- beyond what is left.
  v_res := public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, false);
  begin
    perform * from core.refund_whole((v_res->>'order_id')::uuid, 100, 'original');   -- nothing paid yet
    raise exception 'expected REFUND_EXCEEDS_PAYMENT';
  exception when others then
    if sqlerrm <> 'REFUND_EXCEEDS_PAYMENT' then raise; end if;
  end;
  update public.profiles set wallet_balance = 30000 where id = v_user;
  v_res := public.place_order(v_user, v_store, v_addr, v_items5, 'upi', null, 0, null, null, null, true);
  perform public.attach_provider_order((v_res->>'order_id')::uuid, 'RT_split_s', 'cashfree');
  perform public.confirm_payment((v_res->>'order_id')::uuid, 'RT_split_s', 'cf_split_s', 'upi', null, 20500, 'cashfree');
  if (select array_agg(provider || ':' || share) from core.refund_whole((v_res->>'order_id')::uuid, 100, 'original')) <> array['cashfree:100']
     or (select array_agg(provider || ':' || share) from core.refund_whole((v_res->>'order_id')::uuid, 100, 'wallet')) <> array['wallet:100']
     or (select array_agg(provider || ':' || share) from core.refund_whole((v_res->>'order_id')::uuid, 25000, 'original')) <> array['cashfree:20500', 'wallet:4500']
     or (select sum(share) from core.refund_whole((v_res->>'order_id')::uuid, 50500, 'wallet')) <> 50500 then
    raise exception 'refund whole wrong';
  end if;
  begin
    perform * from core.refund_whole((v_res->>'order_id')::uuid, 50501, 'original');
    raise exception 'expected REFUND_EXCEEDS_PAYMENT';
  exception when others then
    if sqlerrm <> 'REFUND_EXCEEDS_PAYMENT' then raise; end if;
  end;

  -- Nobody but the service calls the new money functions.
  if has_function_privilege('authenticated', 'public.order_amount_due(uuid)', 'execute')
     or has_function_privilege('anon', 'public.order_amount_due(uuid)', 'execute')
     or has_function_privilege('authenticated', 'core.refund_whole(uuid, bigint, text)', 'execute')
     or to_regprocedure('core.refund_split(uuid, bigint)') is not null then
    raise exception 'wallet split functions are open to the apps';
  end if;
end;
$$;
rollback;
