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

rollback;
