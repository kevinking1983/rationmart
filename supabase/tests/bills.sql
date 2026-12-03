-- Runs after smoke.sql (0077). The bill for every order: items (short picks, replacements, loose
-- weight), fees with GST at 18%, coupon, tip, how it was paid (UPI, cash on delivery, wallet + UPI),
-- refunds and credits ending in net paid, GST by rate (0%, 5%, 18%, rate not set) with CGST and SGST
-- adding up, IGST to a business in another state, the seller's details, the same figures as the CA's
-- sales register, and who may read a bill. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_addr uuid;
  p_rice uuid; p_dal uuid; p_soap uuid; p_soap2 uuid; p_greens uuid;
  v_coupon uuid;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid;
  v_line uuid;
  v_soap_line uuid;
  v_ticket uuid;
  v_bill jsonb;
  v_g jsonb;
  v_r record;
  v_n integer;
  v_err text;
  v_res jsonb;
begin
  if v_admin is null or v_user is null or v_staff is null or v_agent is null or v_other is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- A dark store of our own, far from the others, with fees we choose, its FSSAI licence and an
  -- address it serves.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount, fssai_number)
  values ('Bills Store', 'BIL1', '1 Bill Street', 25.5, 84.0, 3000, 2500, 10000000, 100, '12345678901234') returning id into v_store;
  -- pricing build (0141): this store keeps the fees these tests were written for (Pricing and margins overrides).
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '7 Bill Lane', 'Arrah', 'BR', '802301', 25.5, 84.0) returning id into v_addr;
  -- Items at 0% (with an HSN code), 5%, 18%, and one whose rate is not set (0%, no HSN code).
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Bill Rice', 'bill-rice', '1 kg', 11000, 10000, 0, '1006') returning id into p_rice;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Bill Dal', 'bill-dal', '1 kg', 12500, 12000, 5, '0713') returning id into p_dal;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Bill Soap', 'bill-soap', '100 g', 6000, 5900, 18, '3401') returning id into p_soap;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Bill Soap Mini', 'bill-soap-mini', '75 g', 5000, 5000, 18, '3401') returning id into p_soap2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values
    (v_cat, 'Bill Greens', 'bill-greens', '1 bunch', 3000, 3000) returning id into p_greens;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  foreach v_line in array array[p_rice, p_dal, p_soap, p_soap2, p_greens] loop
    perform public.staff_record_stock(v_store, v_line, 'intake', 50, 'bills test');
  end loop;
  update public.inventory set listed = true where store_id = v_store;
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.coupons (code, title, discount_type, discount_value, min_order_amount, per_user_limit, is_active)
  values ('BILLFIFTY', 'Bill test', 'flat', 5000, 0, 5, true) returning id into v_coupon;
  delete from public.customer_preferences where user_id = v_user;

  -- ================================================================ A. Delivered, paid by UPI
  -- 2 rice, 3 dal, 1 soap, 2 greens = ₹679; coupon ₹50; delivery ₹25; handling ₹5; tip ₹20.
  v_res := public.place_order(v_user, v_store, v_addr, jsonb_build_array(
             jsonb_build_object('product_id', p_rice, 'quantity', 2), jsonb_build_object('product_id', p_dal, 'quantity', 3),
             jsonb_build_object('product_id', p_soap, 'quantity', 1), jsonb_build_object('product_id', p_greens, 'quantity', 2)),
             'upi', 'BILLFIFTY', 2000);
  v_a := (v_res->>'order_id')::uuid;
  if (v_res->>'total')::bigint <> 67900 - 5000 + 2500 + 500 + 2000 then raise exception 'unexpected order A total: %', v_res; end if;
  perform public.attach_provider_order(v_a, 'RT_bill_a', 'cashfree');
  if public.confirm_payment(v_a, 'RT_bill_a', 'cf_bill_a', 'upi', null, 67900, 'cashfree') <> 'placed' then raise exception 'order A not paid'; end if;

  -- Before anything changes: the bill is the order as placed, paid by UPI.
  v_bill := public.order_bill(v_a);
  if (v_bill->>'total')::bigint <> 67900 or (v_bill->>'item_total')::bigint <> 67900 or (v_bill->>'discount')::bigint <> 5000
     or (v_bill->>'tip')::bigint <> 2000 or v_bill->>'coupon_code' <> 'BILLFIFTY' or (v_bill->>'paid')::bigint <> 67900
     or (v_bill->>'net_paid')::bigint <> 67900 or jsonb_array_length(v_bill->'after') <> 0 then
    raise exception 'order A as placed: %', v_bill;
  end if;
  if v_bill->'payments' <> jsonb_build_array(jsonb_build_object('provider', 'cashfree', 'method', 'upi', 'amount', 67900, 'state', 'paid', 'collected_via', null,
                                                                 'at', v_bill->'payments'->0->'at')) then
    raise exception 'order A payment: %', v_bill->'payments';
  end if;

  -- A short pick (dal: 2 of 3 found) and a cheaper replacement (soap → soap mini), both refunded to the UPI payment.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_a and product_id = p_dal), 2);
  -- The replacement as staff_substitute_item makes it (the original off, the replacement on, the difference back).
  v_soap_line := (select id from public.order_items where order_id = v_a and product_id = p_soap);
  update public.order_items set original_quantity = coalesce(original_quantity, quantity), change = 'removed' where id = v_soap_line;
  perform public.set_line_amounts(v_soap_line, 0);
  perform public.add_order_lines(v_a, jsonb_build_array(jsonb_build_object('product_id', p_soap2, 'quantity', 1, 'substitute_for', v_soap_line)));
  perform public.order_totals_follow_lines(v_a);
  perform public.refund_order_difference(v_a, 'cheaper_substitute', 'Bill Soap');
  -- The rice is a loose size: 500 g a pack.
  update public.order_items set basin_amount = 500, basin_unit = 'g' where order_id = v_a and product_id = p_rice;
  perform public.advance_order(v_a, 'delivered', null, null);
  -- After delivery: a help request refunded ₹30 to the wallet and ₹10 as a refund coupon.
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('BILL-T1', v_user, v_a, 'other', now()) returning id into v_ticket;
  perform public.pay_support_refund(v_ticket, 3000, 'wallet', '[]', null, null);
  perform public.pay_support_refund(v_ticket, 1000, 'coupon', '[]', null, null);
  perform set_config('request.jwt.claim.sub', '', true);

  v_bill := public.order_bill(v_a);
  -- Totals: lines 2 × 100 + 2 × 120 + 50 + 2 × 30 = ₹550; ₹550 - 50 + 25 + 5 + 20 = ₹550.
  if (v_bill->>'item_total')::bigint <> 55000 or (v_bill->>'total')::bigint <> 55000 or (v_bill->>'discount')::bigint <> 5000
     or (v_bill->>'tip')::bigint <> 2000 or (v_bill->>'free_delivery')::boolean then
    raise exception 'order A totals: %', v_bill;
  end if;
  -- pricing build (0141): the ₹5 is carry bags now (kind handling, so older apps still add it up).
  if v_bill->'fees' <> '[{"kind": "delivery", "part": null, "label": "Delivery fee", "amount": 2500, "gst_rate": 18, "taxable_value": 2119, "tax": 381},
                         {"kind": "handling", "part": "bags", "label": "Carry bags", "amount": 500, "gst_rate": 18, "taxable_value": 424, "tax": 76}]'::jsonb then
    raise exception 'order A fees: %', v_bill->'fees';
  end if;
  -- Every part adds up to the total.
  if (v_bill->>'item_total')::bigint + (select sum((f2->>'amount')::bigint) from jsonb_array_elements(v_bill->'fees') f2)
     - (v_bill->>'discount')::bigint + (v_bill->>'tip')::bigint <> (v_bill->>'total')::bigint then
    raise exception 'order A bill does not add up';
  end if;
  -- Items: ordered vs delivered.
  select count(*) into v_n from jsonb_array_elements(v_bill->'items') i where
       (i->>'name' = 'Bill Rice' and i->>'state' = 'ok' and (i->>'quantity')::int = 2 and (i->>'amount')::bigint = 20000
          and (i->>'packed_amount')::int = 1000 and i->>'packed_unit' = 'g' and (i->>'gst_rate')::numeric = 0 and i->>'hsn_code' = '1006')
    or (i->>'name' = 'Bill Dal' and i->>'state' = 'reduced' and (i->>'ordered')::int = 3 and (i->>'quantity')::int = 2
          and (i->>'unit_price')::bigint = 12000 and (i->>'amount')::bigint = 24000 and (i->>'gst_rate')::numeric = 5
          and (i->>'taxable_value')::bigint = 22857 and (i->>'tax')::bigint = 1143)
    or (i->>'name' = 'Bill Soap' and i->>'state' = 'replaced' and i->>'replaced_by' = 'Bill Soap Mini' and (i->>'quantity')::int = 0
          and (i->>'ordered')::int = 1 and (i->>'amount')::bigint = 0 and i->'packed_amount' = 'null'::jsonb)
    or (i->>'name' = 'Bill Soap Mini' and i->>'state' = 'substitute' and i->>'replaces' = 'Bill Soap' and (i->>'amount')::bigint = 5000
          and (i->>'taxable_value')::bigint = 4237 and (i->>'tax')::bigint = 763)
    or (i->>'name' = 'Bill Greens' and i->>'state' = 'ok' and i->'gst_rate' = 'null'::jsonb and (i->>'amount')::bigint = 6000);
  if v_n <> 5 or jsonb_array_length(v_bill->'items') <> 5 then raise exception 'order A items (% right): %', v_n, v_bill->'items'; end if;
  -- The replacement comes right after what it replaced.
  if (select array_agg(i->>'name' order by n) from jsonb_array_elements(v_bill->'items') with ordinality x(i, n))
     <> array['Bill Dal', 'Bill Greens', 'Bill Rice', 'Bill Soap', 'Bill Soap Mini'] then
    raise exception 'order A item order: %', v_bill->'items';
  end if;
  if (v_bill->>'mrp_savings')::bigint <> 2 * 1000 + 2 * 500 + 100 * 0 then raise exception 'order A MRP savings: %', v_bill->>'mrp_savings'; end if;

  -- GST: 0% ₹200; 5% on ₹228.57; 18% on the soap and both fees; ₹60 of greens with no rate set.
  v_g := v_bill->'gst';
  if (v_g->>'inter_state')::boolean or not (v_g->>'before_discount')::boolean then raise exception 'order A GST flags: %', v_g; end if;
  if v_g->'groups' <> '[
       {"rate": 0, "value": 20000, "taxable_value": 20000, "tax": 0, "cgst": 0, "sgst": 0, "igst": 0,
        "items_taxable_value": 20000, "items_tax": 0, "fees_taxable_value": 0, "fees_tax": 0},
       {"rate": 5, "value": 24000, "taxable_value": 22857, "tax": 1143, "cgst": 571, "sgst": 572, "igst": 0,
        "items_taxable_value": 22857, "items_tax": 1143, "fees_taxable_value": 0, "fees_tax": 0},
       {"rate": 18, "value": 8000, "taxable_value": 6780, "tax": 1220, "cgst": 609, "sgst": 611, "igst": 0,
        "items_taxable_value": 4237, "items_tax": 763, "fees_taxable_value": 2543, "fees_tax": 457}]'::jsonb then
    raise exception 'order A GST groups: %', v_g->'groups';
  end if;
  if v_g->'not_set' <> '{"value": 6000, "lines": 1}'::jsonb or (v_g->>'total_tax')::bigint <> 2363 then
    raise exception 'order A GST rate not set / total: %', v_g;
  end if;
  -- CGST + SGST add up to the tax in every group; taxable + tax = value.
  if exists (select 1 from jsonb_array_elements(v_g->'groups') g
              where (g->>'cgst')::bigint + (g->>'sgst')::bigint + (g->>'igst')::bigint <> (g->>'tax')::bigint
                 or (g->>'taxable_value')::bigint + (g->>'tax')::bigint <> (g->>'value')::bigint) then
    raise exception 'order A GST halves do not add up';
  end if;
  -- The groups and "not set" cover the items and fees (the tip has no GST).
  if (select sum((g->>'value')::bigint) from jsonb_array_elements(v_g->'groups') g) + (v_g->'not_set'->>'value')::bigint
     <> (v_bill->>'item_total')::bigint + 2500 + 500 then
    raise exception 'order A GST does not cover the items and fees';
  end if;

  -- Paid ₹679 by UPI; ₹120 and ₹9 back to the UPI payment (on their way), ₹30 to the wallet,
  -- a ₹10 refund coupon (shown, not in net paid): net paid ₹520.
  if (v_bill->>'paid')::bigint <> 67900 or (v_bill->>'refunded')::bigint <> 12000 + 900 + 3000 or (v_bill->>'charged')::bigint <> 0
     or (v_bill->>'net_paid')::bigint <> 52000 then
    raise exception 'order A net paid: %', v_bill;
  end if;
  select count(*) into v_n from jsonb_array_elements(v_bill->'after') a where
       (a->>'label' = 'Refund: Bill Dal was out of stock' and (a->>'amount')::bigint = 12000 and a->>'to' = 'original' and a->>'method' = 'upi'
          and a->>'state' = 'on_the_way' and (a->>'counts')::boolean and (a->>'sign')::int = -1)
    or (a->>'label' = 'Refund: Bill Soap was replaced with a cheaper item' and (a->>'amount')::bigint = 900 and a->>'to' = 'original' and (a->>'counts')::boolean)
    or (a->>'label' = 'Refund: help request #BILL-T1' and (a->>'amount')::bigint = 3000 and a->>'to' = 'wallet' and a->>'state' = 'done' and (a->>'counts')::boolean)
    or (a->>'label' like 'Refund coupon RF%: help request #BILL-T1' and (a->>'amount')::bigint = 1000 and a->>'to' = 'coupon' and not (a->>'counts')::boolean);
  if v_n <> 4 or jsonb_array_length(v_bill->'after') <> 4 then raise exception 'order A refunds (% right): %', v_n, v_bill->'after'; end if;
  -- Once the gateway has paid a refund, it is done.
  update public.refunds set status = 'processed', processed_at = now() where payment_id = (select id from public.payments where order_id = v_a);
  if exists (select 1 from jsonb_array_elements(public.order_bill(v_a)->'after') a where a->>'state' <> 'done') then raise exception 'processed refunds not done'; end if;

  -- Header and seller: India time, the store, a short address; no GSTIN line while none is set;
  -- the store's FSSAI number; the company's legal name.
  if v_bill->>'order_number' <> (select order_number from public.orders where id = v_a)
     or v_bill->>'placed_at_ist' <> to_char((select created_at from public.orders where id = v_a) at time zone 'Asia/Kolkata', 'DD Mon YYYY, FMHH12:MI AM')
     or v_bill->>'delivered_at_ist' is null or v_bill->'store'->>'name' <> 'Bills Store' or v_bill->>'deliver_to' <> '7 Bill Lane, Arrah, 802301'
     or v_bill->'buyer' <> 'null'::jsonb then
    raise exception 'order A header: %', v_bill;
  end if;
  if v_bill->'seller'->>'kind' <> 'ration' or v_bill->'seller'->'gstin' <> 'null'::jsonb or v_bill->'seller'->>'fssai' <> '12345678901234'
     or v_bill->'seller'->>'legal_name' is distinct from (select legal_name from core.legal_entities where id = (select legal_entity_id from public.orders where id = v_a)) then
    raise exception 'order A seller: %', v_bill->'seller';
  end if;

  -- The CA's sales register says the same: taxable value and GST per rate (items; its 0% is the
  -- bill's 0% plus "rate not set").
  for v_r in
    select l.gst_rate, sum(l.taxable_value) as taxable, sum(l.tax) as tax, sum(l.cgst) as cgst, sum(l.sgst) as sgst, sum(l.igst) as igst
      from public.books_sale_lines((now() at time zone 'Asia/Kolkata')::date, null, null, null) l where l.order_id = v_a group by l.gst_rate
  loop
    v_g := (select g from jsonb_array_elements(v_bill->'gst'->'groups') g where (g->>'rate')::numeric = v_r.gst_rate);
    v_n := (select (v_g->>'items_taxable_value')::bigint + (case when v_r.gst_rate = 0 then (v_bill->'gst'->'not_set'->>'value')::bigint else 0 end));
    if v_g is null or v_n <> v_r.taxable
       or (v_g->>'items_tax')::bigint <> v_r.tax then
      raise exception 'bill and sales register differ at %%%: register %, bill %', v_r.gst_rate, to_jsonb(v_r), v_g;
    end if;
    if v_r.gst_rate = 5 and ((v_g->>'cgst')::bigint <> v_r.cgst or (v_g->>'sgst')::bigint <> v_r.sgst) then
      raise exception 'bill and sales register split 5%% differently';
    end if;
  end loop;
  if not found then raise exception 'order A is not in the sales register'; end if;

  -- ================================================================ B. Cash on delivery
  v_b := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_b), 1);
  perform set_config('request.jwt.claim.sub', '', true);
  v_bill := public.order_bill(v_b);
  -- Before delivery: ₹130 to pay at the door; a short pick on a cash order is never a refund.
  if (v_bill->>'total')::bigint <> 13000 or (v_bill->>'paid')::bigint <> 0 or (v_bill->>'to_pay')::bigint <> 13000
     or v_bill->'payments'->0->>'state' <> 'to_pay' or v_bill->'payments'->0->>'method' <> 'cod' or jsonb_array_length(v_bill->'after') <> 0
     or v_bill->'items'->0->>'state' <> 'reduced' or (v_bill->>'discount')::bigint <> 0 then
    raise exception 'order B before delivery: %', v_bill;
  end if;
  perform public.record_collection(v_b, 'cash');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.advance_order(v_b, 'delivered', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  v_bill := public.order_bill(v_b);
  if (v_bill->>'paid')::bigint <> 13000 or (v_bill->>'to_pay')::bigint <> 0 or (v_bill->>'net_paid')::bigint <> 13000
     or v_bill->'payments'->0->>'state' <> 'paid' or v_bill->'payments'->0->>'collected_via' <> 'cash' then
    raise exception 'order B after delivery: %', v_bill;
  end if;
  if v_bill->'gst'->'groups' <> '[{"rate": 0, "value": 10000, "taxable_value": 10000, "tax": 0, "cgst": 0, "sgst": 0, "igst": 0,
                                   "items_taxable_value": 10000, "items_tax": 0, "fees_taxable_value": 0, "fees_tax": 0},
                                  {"rate": 18, "value": 3000, "taxable_value": 2543, "tax": 457, "cgst": 228, "sgst": 229, "igst": 0,
                                   "items_taxable_value": 0, "items_tax": 0, "fees_taxable_value": 2543, "fees_tax": 457}]'::jsonb
     or v_bill->'gst'->'not_set' <> 'null'::jsonb or (v_bill->'gst'->>'before_discount')::boolean then
    raise exception 'order B GST: %', v_bill->'gst';
  end if;

  -- ================================================================ C. RATION wallet + UPI
  v_c := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_dal, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  -- ₹50 from the wallet and the rest by UPI (Razorpay), as a split checkout records it.
  delete from public.payments where order_id = v_c;
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_user, -5000, 'order_debit', v_c, 'Order payment');
  insert into public.payments (order_id, provider, method, amount, status) values (v_c, 'wallet', 'ration_wallet', 5000, 'captured');
  insert into public.payments (order_id, provider, method, amount, status, provider_payment_id) values (v_c, 'razorpay', 'upi', 10000, 'captured', 'pay_bill_c');
  update public.orders set status = 'placed' where id = v_c;
  v_bill := public.order_bill(v_c);
  if (v_bill->>'total')::bigint <> 15000 or (v_bill->>'paid')::bigint <> 15000 or (v_bill->>'net_paid')::bigint <> 15000 or (v_bill->>'to_pay')::bigint <> 0
     or jsonb_array_length(v_bill->'payments') <> 2
     or (select array_agg((p->>'method') || ':' || (p->>'amount') order by p->>'method') from jsonb_array_elements(v_bill->'payments') p)
        <> array['ration_wallet:5000', 'upi:10000']
     or jsonb_array_length(v_bill->'after') <> 0 then
    raise exception 'order C wallet + UPI: %', v_bill;
  end if;

  -- ================================================================ D. A business with a GSTIN
  v_d := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set business_snapshot = '{"business_name": "Bill Traders", "gstin": "29AAACB1234C1Z5"}' where id = v_d;
  -- No company GSTIN yet: no state to compare, so CGST and SGST (as the sales register).
  if (public.order_bill(v_d)->'gst'->>'inter_state')::boolean then raise exception 'inter-state without a company GSTIN'; end if;
  insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from)
  values ((select legal_entity_id from public.orders where id = v_d), 'gstin', '36AABCZ1234A1Z5', '36', current_date - 30);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.advance_order(v_d, 'delivered', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  v_bill := public.order_bill(v_d);
  if v_bill->'buyer' <> '{"business_name": "Bill Traders", "gstin": "29AAACB1234C1Z5"}'::jsonb or v_bill->'seller'->>'gstin' <> '36AABCZ1234A1Z5' then
    raise exception 'order D buyer and seller: %', v_bill;
  end if;
  -- A buyer in Karnataka, the company in Telangana: IGST in full.
  if not (v_bill->'gst'->>'inter_state')::boolean or v_bill->'gst'->'groups' <> '[
       {"rate": 5, "value": 12000, "taxable_value": 11429, "tax": 571, "cgst": 0, "sgst": 0, "igst": 571,
        "items_taxable_value": 11429, "items_tax": 571, "fees_taxable_value": 0, "fees_tax": 0},
       {"rate": 18, "value": 3000, "taxable_value": 2543, "tax": 457, "cgst": 0, "sgst": 0, "igst": 457,
        "items_taxable_value": 0, "items_tax": 0, "fees_taxable_value": 2543, "fees_tax": 457}]'::jsonb then
    raise exception 'order D IGST: %', v_bill->'gst';
  end if;
  select l.igst, l.taxable_value into v_r from public.books_sale_lines((now() at time zone 'Asia/Kolkata')::date, null, null, null) l where l.order_id = v_d;
  if v_r.igst <> 571 or v_r.taxable_value <> 11429 then raise exception 'order D: the sales register differs: %', to_jsonb(v_r); end if;
  -- A buyer in the same state: CGST and SGST.
  update public.orders set business_snapshot = '{"business_name": "Bill Traders", "gstin": "36AAACB1234C1Z5"}' where id = v_d;
  v_g := public.order_bill(v_d)->'gst';
  if (v_g->>'inter_state')::boolean or (v_g->'groups'->0->>'cgst')::bigint <> 285 or (v_g->'groups'->0->>'sgst')::bigint <> 286
     or (v_g->'groups'->0->>'igst')::bigint <> 0 then
    raise exception 'order D same state: %', v_g;
  end if;
  -- Order A now carries the company's GSTIN too (in force on its date).
  if public.order_bill(v_a)->'seller'->>'gstin' <> '36AABCZ1234A1Z5' then raise exception 'GSTIN not on the bill once set'; end if;

  -- ================================================================ Who may read a bill
  -- The customer, the location's people, support and admins; nobody else.
  foreach v_line in array array[v_user, v_agent, v_admin] loop
    perform set_config('request.jwt.claim.sub', v_line::text, true);
    if public.order_bill(v_a)->>'order_id' <> v_a::text then raise exception '% could not read the bill', v_line; end if;
  end loop;
  foreach v_line in array array[v_other, v_staff, v_rider, v_partner] loop
    perform set_config('request.jwt.claim.sub', v_line::text, true);
    begin
      perform public.order_bill(v_a);
      raise exception '% read someone else''s bill', v_line;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;
  -- Staff of the order's own location may.
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if public.order_bill(v_a)->>'order_id' <> v_a::text then raise exception 'the location''s staff could not read the bill'; end if;
  begin
    perform public.order_bill(gen_random_uuid());
    raise exception 'a bill for no order';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  -- Never without a login.
  if has_function_privilege('anon', 'public.order_bill(uuid)', 'execute') then raise exception 'anon may call order_bill'; end if;
  if not has_function_privilege('authenticated', 'public.order_bill(uuid)', 'execute') then raise exception 'logged-in users may not call order_bill'; end if;

  raise notice 'bills ok';
end;
$$;
rollback;
