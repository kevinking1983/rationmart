-- Runs after smoke.sql (build "money", 0161: the scheduled money fixes of the 4 Dec 2026 code check).
-- Each block names its TODO label. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- Two customers of our own (a referrer and a friend for R40/R75).
insert into auth.users (phone) select x from unnest(array['919999916101', '919999916102', '919999916103', '919999916104', '919999916105', '919999916106']) x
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

-- ============================================================ R50: a failed refund is listed, alerts, and is settled by a person
-- R39: the bill's GSTIN is the one of the delivery's state, else the home state's, not the newest.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999916101');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_addr uuid := (select id from public.addresses where line1 = '1 Fix Lane');
  p_a uuid := (select id from public.products where slug = 'fixm-rice');
  v_o uuid; v_pay uuid; v_r uuid; v jsonb; v_line jsonb; v_entity uuid;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 2)), 'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'FXM_cf_50', 'cashfree');
  perform public.confirm_payment(v_o, 'FXM_cf_50', 'fxm_pay_50', 'upi', null, (v->>'total')::bigint, 'cashfree');
  select id into v_pay from public.payments where order_id = v_o and provider = 'cashfree';
  v_r := public.queue_refund(v_pay, 5000, 'Test refund');

  -- The sixth error: failed, an alert opens and rings for admins, the list has it, the bill keeps it as failed.
  update public.refunds set attempts = 6, status = 'processing' where id = v_r;
  if public.record_refund_attempt(v_r, null, null, 'gateway down') <> 'failed' then raise exception 'R50 setup: not failed'; end if;
  if not exists (select 1 from public.console_alerts where kind = 'refund_failed' and closed_at is null and details->>'refund_id' = v_r::text) then
    raise exception 'R50: no Console alert for a failed refund';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) a where a->'details'->>'refund_id' = v_r::text) then raise exception 'R50: the alert does not ring'; end if;
  v := public.admin_failed_refunds();
  if not exists (select 1 from jsonb_array_elements(v->'failed') x where x->>'id' = v_r::text and (x->>'can_retry')::boolean) then raise exception 'R50: not listed: %', v; end if;
  select x into v_line from jsonb_array_elements(public.order_bill(v_o)->'after') x where x->>'kind' = 'refund';
  if v_line is null or v_line->>'state' <> 'failed' or (v_line->>'counts')::boolean or (public.order_bill(v_o)->>'refunded')::bigint <> 0 then
    raise exception 'R50: the bill lost or counted the failed refund: %', public.order_bill(v_o)->'after';
  end if;

  -- Only admins settle it.
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.admin_refund_retry(v_r);
    raise exception 'R50: support could retry';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- Tried again: back in the queue with fresh tries, the alert closed, logged under the admin.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_refund_retry(v_r);
  if (select (status, attempts, resolved_by) from public.refunds where id = v_r) is distinct from ('pending'::text, 0, v_admin)
     or not exists (select 1 from public.console_alerts where kind = 'refund_failed' and details->>'refund_id' = v_r::text and close_reason = 'refund_retried')
     or not exists (select 1 from public.order_events where order_id = v_o and note = 'Refund of ₹50 tried again' and actor_id = v_admin) then
    raise exception 'R50: retry not done or not logged: %', (select to_jsonb(r) from public.refunds r where id = v_r);
  end if;

  -- The gateway cancels it: failed again, a new alert; paid by transfer needs a reference.
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.record_refund_event(null, v_r, false, 'Refund cancelled at Cashfree');
  if (select count(*) from public.console_alerts where kind = 'refund_failed' and closed_at is null and details->>'refund_id' = v_r::text) <> 1 then
    raise exception 'R50: no new alert after the gateway cancelled it';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_refund_paid_outside(v_r, ' ');
    raise exception 'R50: paid without a reference';
  exception when others then if sqlerrm <> 'REFERENCE_REQUIRED' then raise; end if;
  end;
  perform public.admin_refund_paid_outside(v_r, 'UPI 4512 7781', 'Sent to the customer''s UPI');
  if (select status from public.refunds where id = v_r) <> 'paid_outside'
     or not exists (select 1 from public.console_alerts where kind = 'refund_failed' and details->>'refund_id' = v_r::text and close_reason = 'refund_paid')
     or exists (select 1 from public.console_alerts where kind = 'refund_failed' and closed_at is null and details->>'refund_id' = v_r::text)
     or public.refundable_amount(v_pay) <> (select amount from public.payments where id = v_pay) - 5000 then
    raise exception 'R50: paid another way not recorded, or the money is refundable again';
  end if;
  select x into v_line from jsonb_array_elements(public.order_bill(v_o)->'after') x where x->>'kind' = 'refund';
  if v_line->>'state' <> 'done' or v_line->>'to' <> 'manual' or not (v_line->>'counts')::boolean or (public.order_bill(v_o)->>'refunded')::bigint <> 5000 then
    raise exception 'R50: the bill after a transfer: %', v_line;
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_failed_refunds()->'settled') x where x->>'id' = v_r::text and x->>'paid_reference' = 'UPI 4512 7781') then
    raise exception 'R50: settled list';
  end if;

  -- R39: home state Telangana (36); GSTINs for Madhya Pradesh (23, older) and Karnataka (29, newest).
  select legal_entity_id into v_entity from public.orders where id = v_o;
  update core.legal_entities set state_code = '36' where id = v_entity;
  insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from) values
    (v_entity, 'gstin', '36AAACR0000A1Z1', '36', current_date - 30),
    (v_entity, 'gstin', '23AAACR0000A1Z2', '23', current_date - 20),
    (v_entity, 'gstin', '29AAACR0000A1Z3', null, current_date - 1);
  if public.order_bill(v_o)->'seller'->>'gstin' <> '23AAACR0000A1Z2' then
    raise exception 'R39: the bill took % for a Madhya Pradesh delivery', public.order_bill(v_o)->'seller'->>'gstin';
  end if;
  update public.orders set address_snapshot = address_snapshot || '{"state": "Goa"}' where id = v_o;
  if public.order_bill(v_o)->'seller'->>'gstin' <> '36AAACR0000A1Z1' then raise exception 'R39: no GSTIN for the state: the home state''s, not the newest'; end if;
  update public.orders set address_snapshot = address_snapshot || '{"state": "29"}' where id = v_o;
  if public.order_bill(v_o)->'seller'->>'gstin' <> '29AAACR0000A1Z3' then raise exception 'R39: a state code on the address'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ r3: refunds left "submitted"; payment grace from when paying started
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999916101');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_addr uuid := (select id from public.addresses where line1 = '1 Fix Lane');
  p_a uuid := (select id from public.products where slug = 'fixm-rice');
  v_o uuid; v_pay uuid; v_r uuid; v jsonb; v_n integer;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1)), 'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'FXM_cf_r3', 'cashfree');
  perform public.confirm_payment(v_o, 'FXM_cf_r3', 'fxm_pay_r3', 'upi', null, (v->>'total')::bigint, 'cashfree');
  select id into v_pay from public.payments where order_id = v_o and provider = 'cashfree';
  v_r := public.queue_refund(v_pay, 1000, 'Test');
  perform public.record_refund_attempt(v_r, 'cf_ref_r3', 'pending');
  if (select status from public.refunds where id = v_r) <> 'submitted' then raise exception 'r3 setup'; end if;
  -- Not yet 6 hours: not asked. 7 hours: handed once, then not again until 6 more hours pass.
  if exists (select 1 from public.claim_submitted_refunds(6, 50) c where c.refund_id = v_r) then raise exception 'r3: asked too early'; end if;
  alter table public.refunds disable trigger refunds_set_updated_at;
  update public.refunds set updated_at = now() - interval '7 hours' where id = v_r;
  alter table public.refunds enable trigger refunds_set_updated_at;
  select count(*) into v_n from public.claim_submitted_refunds(6, 50) c where c.refund_id = v_r and c.provider = 'cashfree' and c.provider_order_id = 'FXM_cf_r3' and c.provider_refund_id = 'cf_ref_r3';
  if v_n <> 1 then raise exception 'r3: the stuck refund was not handed to the worker'; end if;
  if exists (select 1 from public.claim_submitted_refunds(6, 50) c where c.refund_id = v_r) then raise exception 'r3: asked twice in a row'; end if;

  -- An unpaid order made 12 hours ago whose payment started now: the grace counts from now.
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_a, 'quantity', 1)), 'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  update public.orders set created_at = now() - interval '12 hours' where id = v_o;
  perform public.attach_provider_order(v_o, 'FXM_cf_late', 'cashfree');
  if not exists (select 1 from public.stale_unpaid_orders(30, 1000) s where s.order_id = v_o and s.payment_started_at > now() - interval '1 minute'
                                                                       and s.created_at < now() - interval '11 hours') then
    raise exception 'r3: payment_started_at is not when paying started: %', (select jsonb_agg(to_jsonb(s)) from public.stale_unpaid_orders(30, 1000) s where s.order_id = v_o);
  end if;
end $$;

-- ============================================================ R4: true profit, the What-if's margin and the morning break-even without GST
-- b1: the What-if input never carries a phone number as the name of who changed an assumption.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_friend uuid := (select id from public.profiles where phone = '919999916102');
  v_user uuid := (select id from public.profiles where phone = '919999916101');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_addr uuid := (select id from public.addresses where line1 = '1 Fix Lane');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  p_soap uuid; v_o uuid; v jsonb; b jsonb;
begin
  -- A ₹118 soap at 18 % GST (₹18 of it GST) that cost ₹59 (₹9 of it GST), ₹30 delivery (₹4.58 GST).
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values
    (v_cat, 'Fix Soap', 'fixm-soap', '100 g', 11800, 11800, 18, '3401') returning id into p_soap;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, p_soap, 20, true);
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_store, p_soap, 5900);
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', p_soap, 'quantity', 1)), 'cod', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_order_profit(v_o);
  -- 118 + 30 - (18 + 4.58) - (59 - 9) = 75.42 (it was 89, with the GST counted as profit).
  if (v->>'sale_gst')::bigint <> 1800 + 458 or (v->>'cost_gst')::bigint <> 900 or (v->>'profit')::bigint <> 7542 then
    raise exception 'R4: true profit with GST in it: %', v;
  end if;
  if (v->>'items')::bigint + (v->>'fees')::bigint - (v->>'sale_gst')::bigint + (v->>'cost_gst')::bigint - (v->>'item_cost')::bigint
     - (v->>'delivery_cost')::bigint - (v->>'bag_cost')::bigint <> (v->>'profit')::bigint then
    raise exception 'R4: the card does not add up: %', v;
  end if;

  -- The morning break-even's margin: (118 - 59) less their GST = ₹50 of ₹118 (it was ₹59).
  delete from public.morning_items;
  insert into public.morning_items (product_id, name) values (p_soap, 'Fix Soap');
  delete from public.pricing_values where key = 'morning.break_even_override';
  b := core.morning_break_even(v_store);
  if b->>'source' <> 'costs' or (b->>'rate')::numeric not between 0.4236 and 0.4238 then raise exception 'R4: morning break-even rate %', b; end if;

  -- b1: who changed an assumption, by name only (no name: "An admin", never the phone).
  update public.profiles set full_name = null where id = v_friend;
  update public.whatif_assumptions set updated_by = v_friend where key = (select min(key) from public.whatif_assumptions);
  v := public.admin_whatif_inputs();
  if v::text like '%919999916102%' or not exists (select 1 from jsonb_array_elements(v->'assumptions') a where a->>'updated_by_name' = 'An admin') then
    raise exception 'b1: a phone number in the What-if input';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ P7: cash reconciliation by the India day's start and end
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_rider uuid := (select id from public.profiles where phone = '919999916102');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_pay uuid := (select g.id from public.payments g join public.orders o on o.id = g.order_id
                  where o.user_id = (select id from public.profiles where phone = '919999916101') and g.provider = 'cod' order by o.created_at desc limit 1);
  r record;
begin
  -- 00:10 IST on 1 Nov is in the day; the handover at 23:59 on 1 Nov in, the one at 00:00 on 2 Nov out.
  update public.payments set collected_via = 'cash', collected_by = v_rider, collected_at = '2026-10-31 18:40:00+00' where id = v_pay;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, created_at) values
    (v_store, v_rider, 1000, v_admin, '2026-11-01 18:29:59+00'), (v_store, v_rider, 700, v_admin, '2026-11-01 18:30:00+00'),
    (v_store, v_rider, 300, v_admin, '2026-10-31 18:29:59+00');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select * into r from public.cash_reconciliation('2026-11-01', v_store) c where c.rider_id = v_rider;
  if r.orders <> 1 or r.cash_collected <> (select amount from public.payments where id = v_pay) or r.cash_handed_over <> 1000 then
    raise exception 'P7: 1 Nov %', r;
  end if;
  select * into r from public.cash_reconciliation('2026-11-02', v_store) c where c.rider_id = v_rider;
  if r.orders <> 0 or r.cash_handed_over <> 700 then raise exception 'P7: 2 Nov %', r; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ b1: the notifier's AI sees a search only when 3 people made it
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v jsonb;
begin
  insert into public.analytics_events (session_id, app, event, query, user_id)
  select 'fixm-s' || n, 'app', 'search', q, null
    from generate_series(1, 3) n, unnest(array['fixm alone', 'fixm three', '98765 43210']) q
   where q <> 'fixm alone';
  insert into public.analytics_events (session_id, app, event, query) select 'fixm-one', 'app', 'search', 'fixm alone' from generate_series(1, 5);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.ai_notify_context();
  if not exists (select 1 from jsonb_array_elements(v->'searches') q where q->>'query' = 'fixm three') then raise exception 'b1: 3 people searched: %', v->'searches'; end if;
  if exists (select 1 from jsonb_array_elements(v->'searches') q where q->>'query' in ('fixm alone', '98765 43210')) then
    raise exception 'b1: one person''s search or a number went to the AI: %', v->'searches';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ R40, R75: the referral reward is a setting, owed while the wallet is Off
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_referrer uuid := (select id from public.profiles where phone = '919999916102');
  v_friend uuid := (select id from public.profiles where phone = '919999916104');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_addr uuid;
  v_o uuid;
  v jsonb;
  v_before bigint := (select wallet_balance from public.profiles where id = v_referrer);
begin
  insert into public.addresses select (jsonb_populate_record(null::public.addresses,
    to_jsonb(a) || jsonb_build_object('id', gen_random_uuid(), 'user_id', v_friend))).* from public.addresses a where a.line1 = '1 Fix Lane' limit 1
  returning id into v_addr;
  update public.profiles set referred_by = v_referrer, role = 'customer' where id = v_friend;
  update public.wallet_settings set is_on = false where id;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_update_referral_reward(200000);
    raise exception 'R40: a reward above ₹1,000 was taken';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v := public.admin_update_referral_reward(3000);
  if (v->>'referral_reward')::bigint <> 3000 or public.referral_reward() <> 3000 then raise exception 'R40: setting %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'wallet' and admin_id = v_admin and after->>'referral_reward' = '3000') then
    raise exception 'R40: the change is not logged';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_friend, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', (select id from public.products where slug = 'fixm-rice'), 'quantity', 1)),
                          'cod', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  -- The wallet is Off: nothing paid, the reward kept owed at the amount of the day.
  if exists (select 1 from public.wallet_transactions where order_id = v_o and kind = 'referral')
     or (select amount from public.referral_rewards_owed where order_id = v_o and paid_at is null) is distinct from 3000::bigint then
    raise exception 'R75: the reward is not kept owed';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_referral_reward(5000);
  v := public.admin_update_wallet_settings(true);
  perform set_config('request.jwt.claim.sub', '', true);
  if (select count(*) from public.wallet_transactions where order_id = v_o and kind = 'referral' and amount = 3000) <> 2
     or (select paid_at from public.referral_rewards_owed where order_id = v_o) is null
     or (select wallet_balance from public.profiles where id = v_referrer) <> v_before + 3000 then
    raise exception 'R75: the owed reward was not paid when the wallet came On';
  end if;
  -- Off and On again pays nothing twice.
  update public.wallet_settings set is_on = false where id;
  update public.wallet_settings set is_on = true where id;
  if (select count(*) from public.wallet_transactions where order_id = v_o and kind = 'referral') <> 2 then raise exception 'R75: paid twice'; end if;
  update public.wallet_settings set is_on = false where id;
end $$;

-- ============================================================ R1, R9, R18, R19: deleting an account
-- A stand-in for the Vault (the test database has none), dropped with the rollback.
do $$
begin
  if to_regclass('vault.decrypted_secrets') is null then
    execute 'create schema vault';
    execute 'create table vault.decrypted_secrets (name text primary key, decrypted_secret text not null)';
    execute $f$create function vault.create_secret(p_secret text, p_name text, p_description text default null) returns uuid
                language sql as 'insert into vault.decrypted_secrets values (p_name, p_secret) returning gen_random_uuid()'$f$;
  end if;
end $$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_c uuid := (select id from public.profiles where phone = '919999916103');
  v_store uuid := (select id from public.stores where code = 'FXM1');
  v_addr uuid;
  v_o uuid;
  v_del uuid;
  v jsonb;
  d public.account_deletions%rowtype;
begin
  -- HMAC-SHA256: RFC 4231, test case 2.
  if encode(core.hmac_sha256(convert_to('Jefe', 'UTF8'), convert_to('what do ya want for nothing?', 'UTF8')), 'hex')
     <> '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843' then
    raise exception 'R18: HMAC-SHA256 is wrong';
  end if;
  insert into public.addresses select (jsonb_populate_record(null::public.addresses,
    to_jsonb(a) || jsonb_build_object('id', gen_random_uuid(), 'user_id', v_c))).* from public.addresses a where a.line1 = '1 Fix Lane' limit 1
  returning id into v_addr;
  update public.profiles set role = 'customer' where id = v_c;
  v := public.place_order(v_c, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', (select id from public.products where slug = 'fixm-rice'), 'quantity', 1)),
                          'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  update public.payments set raw = '{"payment_method": {"upi": {"upi_id": "fixm@upi"}}}' where order_id = v_o;
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status)
  select v_c, v_o, o.order_number, 'refused', 3000, '{}'::jsonb, 0, 3000, 'open' from public.orders o where o.id = v_o;
  insert into public.ai_reports (feature, reporter_id, surface, reason, note, answer)
  values ((select key from public.ai_features order by key limit 1), v_c, 'app', 'wrong', 'Call me on 9999916103', 'An answer');
  insert into public.account_deletions (user_id, kind, source, requested_by, erase_after)
  values (v_c, 'customer', 'app', v_c, now() - interval '1 minute') returning id into v_del;

  -- R19: people read every payment column but the gateway's record.
  if has_column_privilege('authenticated', 'public.payments', 'raw', 'select') or not has_column_privilege('authenticated', 'public.payments', 'amount', 'select')
     or has_column_privilege('anon', 'public.payments', 'amount', 'select') then
    raise exception 'R19: payments.raw is readable';
  end if;

  -- R1: open dues hold the erase.
  if core.account_open_work(v_c) is distinct from 'dues' then raise exception 'R1: open work %', core.account_open_work(v_c); end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_erase_account_now(v_del);
    raise exception 'R1: erased with dues open';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'OPEN_DUES' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_account_deletions();
  select * into d from public.account_deletions where id = v_del;
  if d.status <> 'waiting' or d.waiting_for <> 'dues' then raise exception 'R1: the timed erase did not wait: %', to_jsonb(d); end if;

  -- Paid or waived: the erase goes ahead.
  update public.customer_dues set status = 'waived', settled_at = now() where order_id = v_o;
  perform public.run_account_deletions();
  select * into d from public.account_deletions where id = v_del;
  if d.status <> 'done' then raise exception 'R1: not erased after the dues were settled: %', to_jsonb(d); end if;

  -- R18: a keyed code, not the plain SHA-256; the "came back" check still matches the number.
  if d.phone_hash !~ '^k1:[0-9a-f]{64}$' or d.phone_hash = core.phone_one_way('919999916103')
     or d.phone_hash <> core.phone_keyed_code(core.phone_one_way('919999916103')) then
    raise exception 'R18: phone code %', d.phone_hash;
  end if;
  if not core.phone_deleted_before('+91 99999 16103') or not core.phone_deleted_before('09999916103') or core.phone_deleted_before('9999916104') then
    raise exception 'R18: the came-back check does not match';
  end if;

  -- R9: the AI report's note goes and no longer points to the person.
  if exists (select 1 from public.ai_reports where reporter_id = v_c or note like '%9999916103%') then raise exception 'R9: the AI report kept the note'; end if;
  -- R19: the gateway's record is emptied.
  if exists (select 1 from public.payments where order_id = v_o and raw is not null) then raise exception 'R19: payments.raw kept'; end if;
  if not (d.summary->'erased' ? 'ai_reports' and d.summary->'erased' ? 'payment_records') then raise exception 'R9/R19: summary %', d.summary; end if;
end $$;

rollback;
