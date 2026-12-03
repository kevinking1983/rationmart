-- Runs after smoke.sql (0093). Refunds of a wallet + UPI order go back whole, where the customer
-- chose, and a failed delivery uses what the order's parts still hold:
--   1. Wallet ₹100 + UPI ₹200, a ₹30 item missing, refunds "back to how I paid": all ₹30 to UPI;
--      then the delivery fails: the penalty is kept from what UPI and the wallet still hold, nothing
--      goes back twice, and the bill and the CA's books agree.
--   2. The same with "to my RATION wallet": the ₹30 off the wallet part; the failed delivery sends
--      the rest (UPI too) to the wallet, less the penalty; bill and books agree.
--   3. A refund bigger than what UPI holds: UPI gets what it holds, the rest goes back to the
--      wallet, recorded as one refund ("₹30 back to your UPI · ₹235 back to your wallet (it came
--      from your wallet)").
--   4. "Arrived cold?" when an agent records stock from a help ticket: asked for frozen goods in,
--      No refuses the stock and notes why on the ticket, Yes enters it.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_user uuid := (select id from public.profiles where phone = '919999900071');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_addr uuid;
  p_curd uuid;
  p_ghee uuid;
  p_peas uuid;
  v_items jsonb;
  v_res jsonb;
  v_o uuid;
  v_t uuid;
  v_pen jsonb;
  v_expect bigint;
  v_from_online bigint;
  v_from_wallet bigint;
  v_bill jsonb;
  v_books jsonb;
  v jsonb;
  v_n integer;
  v_round integer;
  v_pref text;
begin
  if v_admin is null or v_agent is null or v_staff is null or v_rider is null or v_user is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- A dark store with no delivery fee (every total is items + ₹5 handling), its address, a ₹30
  -- curd, a ₹265 ghee (together ₹300) and frozen peas.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Money2 Store', 'MNY2', '2 Money Street', 26.6, 85.1, 3000, 0, 0, 100) returning id into v_store;
  -- pricing build (0141): this store keeps the fees these tests were written for (Pricing and margins overrides).
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '2 Money Lane', 'Muzaffarpur', 'BR', '842001', 26.6, 85.1) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Money Curd', 'money2-curd', '400 g', 3000, 3000, 0, '0403') returning id into p_curd;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Money Ghee', 'money2-ghee', '500 ml', 26500, 26500, 0, '0405') returning id into p_ghee;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code, cold_chain)
  values (v_cat, 'Money Peas', 'money2-peas', '500 g', 9000, 9000, 0, '0710', 'frozen') returning id into p_peas;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, p_curd, 'intake', 50, 'money2 test');
  perform public.staff_record_stock(v_store, p_ghee, 'intake', 50, 'money2 test');
  update public.inventory set listed = true where store_id = v_store;
  perform set_config('request.jwt.claim.sub', '', true);
  v_items := jsonb_build_array(jsonb_build_object('product_id', p_curd, 'quantity', 1), jsonb_build_object('product_id', p_ghee, 'quantity', 1));

  -- ============================================================ 1 and 2. A missing item, then a failed delivery
  for v_round in 1 .. 2 loop
    v_pref := case v_round when 1 then 'original' else 'wallet' end;
    delete from public.customer_preferences where user_id = v_user;
    insert into public.customer_preferences (user_id, refund_to) values (v_user, v_pref);
    delete from public.customer_dues where user_id = v_user;

    -- Wallet ₹100 + UPI ₹200, paid.
    update public.profiles set wallet_balance = 10000 where id = v_user;
    v_res := public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 30000, null, true);
    v_o := (v_res->>'order_id')::uuid;
    if (v_res->>'wallet_paid')::bigint <> 10000 or (v_res->>'to_pay')::bigint <> 20000 then raise exception '% placed: %', v_pref, v_res; end if;
    perform public.attach_provider_order(v_o, 'RT_m2_' || v_round, 'cashfree');
    if public.confirm_payment(v_o, 'RT_m2_' || v_round, 'cf_m2_' || v_round, 'upi', null, 20000, 'cashfree') <> 'placed' then raise exception '% not paid', v_pref; end if;

    -- The ₹30 curd is missing.
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    v := public.staff_short_pick((select id from public.order_items where order_id = v_o and product_id = p_curd), 0);
    if (v->>'refunded')::bigint <> 3000 or (v->>'total')::bigint <> 27000 then raise exception '% short pick: %', v_pref, v; end if;
    if v_pref = 'original' then
      -- All ₹30 back to UPI; the wallet part untouched.
      if (select wallet_balance from public.profiles where id = v_user) <> 0
         or (select array_agg(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o) <> array[3000::bigint]
         or (select back_to_wallet from public.payments where order_id = v_o and provider = 'wallet') <> 0
         or (select wallet_paid from public.orders where id = v_o) <> 10000
         or (select array_agg(destination || ':' || amount || ':' || to_wallet) from public.order_adjustments where order_id = v_o) <> array['original:3000:0']
         or not exists (select 1 from public.order_events where order_id = v_o and note = '₹30 refunded: Money Curd was out of stock (to your original payment)') then
        raise exception 'original: the missing item did not go back whole to UPI';
      end if;
    else
      -- All ₹30 to the wallet, off the wallet part (UPI untouched).
      if (select wallet_balance from public.profiles where id = v_user) <> 3000
         or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o)
         or (select back_to_wallet from public.payments where order_id = v_o and provider = 'wallet') <> 3000
         or (select back_to_wallet from public.payments where order_id = v_o and provider = 'cashfree') <> 0
         or (select wallet_paid from public.orders where id = v_o) <> 7000
         or (select array_agg(destination || ':' || amount || ':' || to_wallet) from public.order_adjustments where order_id = v_o) <> array['wallet:3000:0']
         or not exists (select 1 from public.order_events where order_id = v_o and note = '₹30 refunded: Money Curd was out of stock (to your RATION wallet)') then
        raise exception 'wallet: the missing item did not go back whole to the wallet';
      end if;
    end if;

    -- Out for delivery; the rider waited and called, the customer did not answer.
    update public.orders set rider_id = v_rider where id = v_o;
    perform public.advance_order(v_o, 'out_for_delivery', v_admin, null);
    insert into public.order_door (order_id, rider_id, arrived_at, gave_up_at, gave_up_kind, wait_min, calls_needed, calls_made)
    values (v_o, v_rider, now() - interval '20 minutes', now(), 'not_answering', 15, 7, 7)
    on conflict (order_id) do update set arrived_at = excluded.arrived_at, gave_up_at = excluded.gave_up_at, gave_up_kind = excluded.gave_up_kind,
                                         wait_min = 15, calls_needed = 7, calls_made = 7, mock_at = null;

    -- What could be kept is what UPI and the wallet still hold (₹270), not what was first paid
    -- (₹300). The penalty: handling ₹5 + the rider's trip + packing + 2% of the ₹200 paid online.
    v_pen := core.door_penalty(v_o, 'customer_not_responding');
    v_expect := 500 + core.door_rider_pay(v_o) + (select packing_cost from public.door_rules) + round(20000 * (select gateway_fee_pct from public.door_rules) / 100)::bigint;
    if not (v_pen->>'applies')::boolean or (v_pen->>'prepaid')::bigint <> 27000 or (v_pen->>'total')::bigint <> v_expect
       or (v_pen->>'from_refund')::bigint <> least(v_expect, 27000) or v_expect <= 0 or v_expect > 17000 then
      raise exception '% penalty: % (expected total %)', v_pref, v_pen, v_expect;
    end if;
    insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
    values ('M2-FD' || v_round, v_user, v_o, 'other', now()) returning id into v_t;
    v := public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock', null);
    if v->>'status' <> 'done' or (v->>'penalty')::bigint <> v_expect or (v->>'owed')::bigint <> 0
       or ((select details from public.support_approvals where id = (v->>'approval_id')::uuid)->>'prepaid')::bigint <> 27000 then
      raise exception '% failed delivery: %', v_pref, v;
    end if;
    perform set_config('request.jwt.claim.sub', '', true);

    if v_pref = 'original' then
      -- UPI gets back what it still holds (₹170) less the penalty; the wallet part (₹100) back to the wallet.
      v_from_online := v_expect;
      v_from_wallet := 0;
      if (select refund_online || '/' || refund_wallet || '/' || penalty || '/' || penalty_from_refund from public.failed_deliveries where order_id = v_o)
         <> (17000 - v_expect) || '/10000/' || v_expect || '/' || v_expect
         or (select wallet_balance from public.profiles where id = v_user) <> 10000
         or (select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o and r.status <> 'failed') <> 3000 + 17000 - v_expect
         -- the wallet line goes with the UPI refund of the cancellation: one refund, one line
         or (select w.split_refund_id from public.wallet_transactions w where w.order_id = v_o and w.kind = 'refund') is null then
        raise exception 'original: failed delivery money: %', (select to_jsonb(f) from public.failed_deliveries f where f.order_id = v_o);
      end if;
    else
      -- Everything still held (UPI ₹200 + wallet ₹70) to the wallet, less the penalty; no UPI refund.
      v_from_online := 0;
      v_from_wallet := v_expect;
      if (select refund_online || '/' || refund_wallet || '/' || penalty || '/' || penalty_from_refund from public.failed_deliveries where order_id = v_o)
         <> '0/' || (27000 - v_expect) || '/' || v_expect || '/' || v_expect
         or (select wallet_balance from public.profiles where id = v_user) <> 30000 - v_expect
         or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o) then
        raise exception 'wallet: failed delivery money: % (balance %)', (select to_jsonb(f) from public.failed_deliveries f where f.order_id = v_o),
          (select wallet_balance from public.profiles where id = v_user);
      end if;
    end if;
    -- Nothing went back twice: what came back (UPI refunds + wallet credits less the penalty taken
    -- from the wallet) is what was paid less the penalty.
    if (select coalesce(sum(r.amount), 0) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o and r.status <> 'failed')
       + (select coalesce(sum(amount), 0) from public.wallet_transactions where order_id = v_o and kind <> 'order_debit') <> 30000 - v_expect then
      raise exception '% money back twice', v_pref;
    end if;
    if (select status || '/' || owed || '/' || from_refund from public.customer_dues where order_id = v_o) <> 'paid/0/' || v_expect then
      raise exception '% dues: %', v_pref, (select to_jsonb(d) from public.customer_dues d where d.order_id = v_o);
    end if;

    -- The bill: ₹300 paid; refunds and the penalty; net paid = the penalty.
    v_bill := public.order_bill(v_o);
    if (v_bill->>'paid')::bigint <> 30000 or (v_bill->>'to_pay')::bigint <> 0 or (v_bill->>'net_paid')::bigint <> v_expect
       or (v_bill->>'refunded')::bigint - (v_bill->>'charged')::bigint <> 30000 - v_expect then
      raise exception '% bill: %', v_pref, v_bill;
    end if;
    if v_pref = 'original' then
      if (select array_agg((a->>'kind') || ':' || (a->>'to') || ':' || (a->>'amount') || ':' || (a->>'wallet_part') order by (a->>'amount')::bigint, a::text)
            from jsonb_array_elements(v_bill->'after') a where (a->>'counts')::boolean)
         <> array['refund:original:3000:0', 'refund:original:' || (27000 - v_expect) || ':10000'] then
        raise exception 'original bill lines: %', v_bill->'after';
      end if;
    elsif (select array_agg((a->>'kind') || ':' || coalesce(a->>'to', '-') || ':' || (a->>'amount') order by (a->>'amount')::bigint, a::text)
             from jsonb_array_elements(v_bill->'after') a where (a->>'counts')::boolean)
          <> (select array_agg(x order by n) from (values ('refund:wallet:3000', 3000::bigint), ('charge:wallet:' || v_expect, v_expect), ('refund:wallet:27000', 27000::bigint)) t(x, n)) then
      raise exception 'wallet bill lines: %', v_bill->'after';
    end if;

    -- The CA's books agree with the bill once the gateway has confirmed the refunds: paid online +
    -- paid from the wallet - refunds sent - refunds to the wallet + the penalty taken from the
    -- wallet = net paid. A cancelled order is no sale.
    update public.refunds r set status = 'processed', processed_at = now() from public.payments p where p.id = r.payment_id and p.order_id = v_o;
    v_books := public.books_payments(current_date, null, null, array[v_o]);
    if (v_books->'totals'->>'online')::bigint <> 20000 or (v_books->'totals'->>'wallet_payments')::bigint <> 10000
       or (v_books->'totals'->>'refunds')::bigint <> (case v_pref when 'original' then 3000 + 17000 - v_expect else 0 end)
       or (v_books->'totals'->>'refunds_to_wallet')::bigint <> (case v_pref when 'original' then 10000 else 30000 end)
       or (v_books->'totals'->>'online')::bigint + (v_books->'totals'->>'wallet_payments')::bigint - (v_books->'totals'->>'refunds')::bigint
          - (v_books->'totals'->>'refunds_to_wallet')::bigint
          + coalesce((select sum((w->>'amount')::bigint) from jsonb_array_elements(v_books->'wallet') w where w->>'kind' = 'penalty' and w->>'direction' = 'debit'), 0)
          <> (public.order_bill(v_o)->>'net_paid')::bigint then
      raise exception '% books: %', v_pref, v_books->'totals';
    end if;
    if jsonb_array_length(public.books_sales_register(current_date, null, null, array[v_o])->'orders') <> 0 then
      raise exception '% a failed delivery is in the sales register', v_pref;
    end if;
  end loop;

  -- ============================================================ 3. More back than UPI holds
  -- Wallet ₹270 + UPI ₹30; the ₹265 ghee is missing; "back to how I paid": ₹30 to UPI, ₹235 back
  -- to the wallet (it came from there), recorded as one refund.
  delete from public.customer_preferences where user_id = v_user;
  update public.profiles set wallet_balance = 27000 where id = v_user;
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 30000, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'RT_m2_3', 'cashfree');
  perform public.confirm_payment(v_o, 'RT_m2_3', 'cf_m2_3', 'upi', null, 3000, 'cashfree');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.staff_short_pick((select id from public.order_items where order_id = v_o and product_id = p_ghee), 0);
  perform set_config('request.jwt.claim.sub', '', true);
  if (v->>'refunded')::bigint <> 26500
     or (select wallet_balance from public.profiles where id = v_user) <> 23500
     or (select array_agg(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o) <> array[3000::bigint]
     or (select array_agg(destination || ':' || amount || ':' || to_wallet) from public.order_adjustments where order_id = v_o) <> array['original:26500:23500']
     or (select w.split_refund_id from public.wallet_transactions w where w.order_id = v_o and w.kind = 'refund')
        is distinct from (select refund_id from public.order_adjustments where order_id = v_o)
     or not exists (select 1 from public.order_events where order_id = v_o
                     and note = '₹265 refunded: Money Ghee was out of stock. ₹30 back to your UPI · ₹235 back to your wallet (it came from your wallet)') then
    raise exception 'more than UPI holds: %', (select jsonb_agg(note) from public.order_events where order_id = v_o);
  end if;
  v_bill := public.order_bill(v_o);
  if (select array_agg((a->>'to') || ':' || (a->>'amount') || ':' || (a->>'wallet_part') || ':' || (a->>'label')) from jsonb_array_elements(v_bill->'after') a)
     <> array['original:26500:23500:Refund: Money Ghee was out of stock'] or (v_bill->>'net_paid')::bigint <> 3500 then
    raise exception 'more than UPI holds: bill %', v_bill->'after';
  end if;

  -- A help request paid ₹50 to the wallet before delivery, then the order is cancelled: the ₹50
  -- came off the wallet part, so the cancellation gives back ₹200 to UPI and only ₹50 more to the
  -- wallet (₹300 in all, never ₹350).
  update public.profiles set wallet_balance = 10000 where id = v_user;
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 30000, null, true)->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'RT_m2_4', 'cashfree');
  perform public.confirm_payment(v_o, 'RT_m2_4', 'cf_m2_4', 'upi', null, 20000, 'cashfree');
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('M2-W1', v_user, v_o, 'other', now()) returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.pay_support_refund(v_t, 5000, 'wallet', '[]', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  if (select back_to_wallet from public.payments where order_id = v_o and provider = 'wallet') <> 5000
     or (select wallet_paid from public.orders where id = v_o) <> 5000 or core.order_prepaid(v_o) <> 25000 then
    raise exception 'a help-request refund to the wallet did not come off the order';
  end if;
  v := public.cancel_order(v_o, v_admin, 'Store could not pack the order', false);
  if (v->>'refund_online')::bigint <> 20000 or (v->>'refund_wallet')::bigint <> 5000
     or (select wallet_balance from public.profiles where id = v_user) <> 10000 then
    raise exception 'help-request refund then cancelled: %', v;
  end if;

  -- ============================================================ 4. "Arrived cold?" on a help ticket
  insert into public.support_tickets (ticket_number, user_id, store_id, kind, category, first_response_due, assignee_id)
  values ('M2-ST1', v_staff, v_store, 'store', 'stock_received', now(), v_agent) returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  -- Frozen goods in: the agent must say whether they arrived cold.
  begin
    perform public.support_stock_change(v_t, p_peas, 'intake', 12, 'Delivery from Frosty Foods');
    raise exception 'expected ARRIVED_COLD_ASK';
  exception when others then
    if sqlerrm <> 'ARRIVED_COLD_ASK' then raise; end if;
  end;
  -- No: refused, nothing enters stock, the ticket says why.
  if public.support_stock_change(p_ticket_id => v_t, p_product_id => p_peas, p_kind => 'intake', p_quantity => 12,
                                 p_note => 'Delivery from Frosty Foods', p_reference => 'FF-778', p_arrived_cold => false) <> 0 then
    raise exception 'refused cold stock: wrong stock answered';
  end if;
  if coalesce((select quantity from public.inventory where store_id = v_store and product_id = p_peas), 0) <> 0
     or exists (select 1 from public.stock_movements where store_id = v_store and product_id = p_peas)
     or (select arrived_cold::text || '/' || source || '/' || quantity || '/' || reference || '/' || checked_by::text
           from public.cold_intake_checks where store_id = v_store and product_id = p_peas) <> 'false/ticket/12/M2-ST1 · FF-778/' || v_agent::text
     or (select details->>'why' || '/' || (details->>'quantity') from public.support_actions where ticket_id = v_t and kind = 'stock_refused') <> 'not_cold/12'
     or (select count(*) from public.support_messages where ticket_id = v_t and internal
           and body = 'Stock refused: 12 × Money Peas 500 g did not arrive cold (frozen item), so nothing entered stock (Delivery from Frosty Foods). Stock still 0. Ask the supplier to replace it.') <> 1 then
    raise exception 'refused cold stock not noted: %', (select jsonb_agg(body) from public.support_messages where ticket_id = v_t);
  end if;
  -- Yes: it enters stock, and the answer is kept.
  if public.support_stock_change(v_t, p_peas, 'intake', 10, 'Replacement from Frosty Foods', null, null, null, false, true) <> 10 then
    raise exception 'cold stock that arrived cold not entered';
  end if;
  if (select count(*) from public.cold_intake_checks where store_id = v_store and product_id = p_peas and arrived_cold and source = 'ticket') <> 1
     or (select (details->>'arrived_cold')::boolean from public.support_actions where ticket_id = v_t and kind = 'stock_change') is not true
     or not exists (select 1 from public.support_messages where ticket_id = v_t and internal and body like 'Stock intake: 10 × Money Peas 500 g (Replacement from Frosty Foods, arrived cold). Stock now 10.') then
    raise exception 'cold stock that arrived cold not recorded';
  end if;
  -- Only goods in ask it: a damaged frozen pack goes out without the question; a product that is
  -- not cold comes in without it.
  v_n := (select quantity from public.inventory where store_id = v_store and product_id = p_ghee);
  if public.support_stock_change(v_t, p_peas, 'damage', 1, 'Torn pack') <> 9
     or public.support_stock_change(v_t, p_ghee, 'intake', 5, 'Delivery from Sri Traders') <> v_n + 5 then
    raise exception 'stock without the cold question';
  end if;
  select count(*) into v_n from public.cold_intake_checks where store_id = v_store;
  if v_n <> 2 then raise exception 'cold checks kept for goods that are not cold goods in: %', v_n; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- Who may call it: agents and admins through their login, never without one.
  if has_function_privilege('anon', 'public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean)', 'execute')
     or has_function_privilege('authenticated', 'core.refund_whole(uuid, bigint, text)', 'execute')
     or to_regprocedure('core.refund_split(uuid, bigint)') is not null then
    raise exception 'money functions open to the wrong callers';
  end if;
end;
$$;
rollback;
