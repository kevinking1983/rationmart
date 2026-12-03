-- Runs after the other tests (0065, 0070). Cashfree beside Razorpay (confirmation, duplicates,
-- refunds, the unpaid sweep), refund coupons, the agent limits (goodwill ₹50 an order, refunds ₹200
-- a ticket), the problem-report windows and photos, and money back for short picks and cheaper
-- replacements. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where role = 'customer' and phone <> '919999900001' order by created_at limit 1);
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid := (select s.id from public.addresses a, public.find_serving_store(a.lat, a.lng) s where a.id = v_addr);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_alt uuid := (select id from public.products where slug = 'amul-toned-milk-500ml');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk_price bigint;
  v_dal_price bigint;
  v_o uuid;
  v_o2 uuid;
  v_line uuid;
  v_dal_line uuid;
  v_t uuid;
  v_t2 uuid;
  v_res jsonb;
  v_r record;
  v_coupon public.coupons%rowtype;
  v_wallet bigint;
  v_total bigint;
begin
  if v_user is null or v_admin is null or v_agent is null or v_store is null or v_addr is null or v_milk is null or v_dal is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 40, 'money test');
  perform public.staff_record_stock(v_store, v_dal, 'intake', 40, 'money test');
  perform public.staff_record_stock(v_store, v_alt, 'intake', 40, 'money test');
  update public.inventory set listed = true where store_id = v_store and product_id in (v_milk, v_dal, v_alt);
  v_milk_price := (select coalesce(i.price_override, p.price) from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store where p.id = v_milk);
  v_dal_price := (select coalesce(i.price_override, p.price) from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store where p.id = v_dal);
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_preferences where user_id = v_user;

  -- ------------------------------------------------------------------ Cashfree
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3), jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'upi')->>'order_id')::uuid;
  v_total := (select total from public.orders where id = v_o);
  -- The default substitution choice for a customer who never set one: call me
  if (select substitution_pref->>'mode' from public.orders where id = v_o) <> 'call_me' then raise exception 'default substitution choice should be call_me'; end if;
  perform public.attach_provider_order(v_o, 'RT_cf_1', 'cashfree');
  if (select provider || '/' || provider_order_id from public.payments where order_id = v_o) <> 'cashfree/RT_cf_1' then raise exception 'cashfree order not attached'; end if;
  begin
    perform public.attach_provider_order(v_o, 'x', 'paypal');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  if not exists (select 1 from public.stale_unpaid_orders(-1, 100) s where s.order_id = v_o and s.provider = 'cashfree' and s.provider_order_id = 'RT_cf_1') then
    raise exception 'the unpaid sweep should name the gateway';
  end if;
  -- the checkout return and the webhook both report the payment: recorded once
  if public.confirm_payment(v_o, 'RT_cf_1', '5114910001', 'upi', '{"payment_status":"SUCCESS"}', v_total, 'cashfree') <> 'placed' then raise exception 'cashfree payment should place the order'; end if;
  perform public.confirm_payment(v_o, 'RT_cf_1', '5114910001', 'upi', null, v_total, 'cashfree');
  if (select count(*) from public.payments where order_id = v_o) <> 1 or (select status from public.payments where order_id = v_o) <> 'captured' then
    raise exception 'the same payment must be recorded once';
  end if;
  -- a second payment on a paid order (another UPI app that went through too): refunded in full
  perform public.confirm_payment(v_o, 'RT_cf_1', '5114910002', 'upi', null, v_total, 'cashfree');
  if not exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.provider_payment_id = '5114910002' and p.provider = 'cashfree' and r.amount = v_total) then
    raise exception 'duplicate cashfree payment not refunded';
  end if;
  update public.refunds set next_attempt_at = now() + interval '1 hour' where status = 'pending';
  update public.refunds set next_attempt_at = now() where payment_id = (select id from public.payments where provider_payment_id = '5114910002');
  select * into v_r from public.claim_due_refunds(10);
  if v_r.provider <> 'cashfree' or v_r.provider_order_id <> 'RT_cf_1' or v_r.provider_payment_id <> '5114910002' then raise exception 'claim should name the gateway: %', to_jsonb(v_r); end if;
  perform public.record_refund_attempt(v_r.refund_id, 'cf_refund_1', 'processed', null);
  if (select status from public.payments where provider_payment_id = '5114910002') <> 'refunded' then raise exception 'cashfree refund not recorded'; end if;

  -- ------------------------------------------------------------------ Short picks (prepaid)
  v_dal_line := (select id from public.order_items where order_id = v_o and product_id = v_dal);
  v_line := (select id from public.order_items where order_id = v_o and product_id = v_milk);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.staff_short_pick(v_dal_line, 1);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.staff_short_pick(v_dal_line, 2);   -- one of three found missing
  if (v_res->>'refunded')::bigint <> v_dal_price or (select total from public.orders where id = v_o) <> v_total - v_dal_price then
    raise exception 'short pick not refunded: %', v_res;
  end if;
  if not exists (select 1 from public.order_adjustments a join public.refunds r on r.id = a.refund_id
                  where a.order_id = v_o and a.kind = 'short_pick' and a.destination = 'original' and a.amount = v_dal_price
                    and a.note = format('₹%s refunded: %s was out of stock', public.rupees_text(v_dal_price), (select name from public.products where id = v_dal))) then
    raise exception 'short pick refund not recorded on the order: %', (select jsonb_agg(to_jsonb(a)) from public.order_adjustments a where a.order_id = v_o);
  end if;
  begin
    perform public.staff_short_pick(v_dal_line, 2);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- the customer prefers wallet refunds: the next difference goes to the wallet at once
  insert into public.customer_preferences (user_id, refund_to) values (v_user, 'wallet');
  v_wallet := (select wallet_balance from public.profiles where id = v_user);
  perform public.staff_short_pick(v_line, 0);
  if (select wallet_balance from public.profiles where id = v_user) <> v_wallet + 2 * v_milk_price
     or not exists (select 1 from public.order_adjustments where order_id = v_o and destination = 'wallet' and amount = 2 * v_milk_price)
     or not exists (select 1 from public.wallet_transactions where order_id = v_o and kind = 'refund' and amount = 2 * v_milk_price) then
    raise exception 'wallet refund for a short pick not made';
  end if;
  if (select change from public.order_items where id = v_line) <> 'removed' then raise exception 'a line with nothing found should be removed'; end if;
  -- nothing more is due: the same difference is never paid twice
  if public.refund_order_difference(v_o, 'short_pick', 'x') <> 0 then raise exception 'difference refunded twice'; end if;
  -- profit by location: the order's total already fell, so its short-pick refund is no cost
  update public.refunds set status = 'processed', processed_at = now() where id = (select refund_id from public.order_adjustments where order_id = v_o and destination = 'original');
  perform public.advance_order(v_o, 'delivered', null, null);
  if exists (select 1 from jsonb_array_elements(public.report_admin_margin_report_core(current_date, current_date, v_store, null, array[v_o])->'stores') s
              where (s->>'refunds')::bigint <> v_total) then   -- only the duplicate payment's refund
    raise exception 'short-pick refunds counted as a cost: %', public.report_admin_margin_report_core(current_date, current_date, v_store, null, array[v_o]);
  end if;
  delete from public.customer_preferences where user_id = v_user;

  -- ------------------------------------------------------------------ Cash orders and replacements
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.staff_short_pick((select id from public.order_items where order_id = v_o2), 1);
  if (select amount from public.payments where order_id = v_o2) <> (select total from public.orders where id = v_o2)
     or exists (select 1 from public.order_adjustments where order_id = v_o2) then
    raise exception 'a cash order pays only for what is delivered, with no refund';
  end if;
  -- a dearer replacement costs no more than the original line, on a cash order too
  perform public.admin_link_products(v_milk, v_alt, 'equivalent');
  update public.inventory set price_override = least(v_milk_price + 500, (select mrp from public.products where id = v_alt)) where store_id = v_store and product_id = v_alt;
  if (select price_override from public.inventory where store_id = v_store and product_id = v_alt) > v_milk_price then
    v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
    v_res := public.staff_substitute_item((select id from public.order_items where order_id = v_o2), v_alt, true);
    if (v_res->>'unit_price')::bigint <> v_milk_price then raise exception 'replacement charged more than the original: %', v_res; end if;
  end if;
  -- a cheaper replacement on a prepaid order: the difference back at once
  update public.inventory set price_override = greatest(v_milk_price - 300, 100) where store_id = v_store and product_id = v_alt;
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  perform public.attach_provider_order(v_o2, 'RT_cf_2', 'cashfree');
  perform public.confirm_payment(v_o2, 'RT_cf_2', '5114910003', 'upi', null, null, 'cashfree');
  v_res := public.staff_substitute_item((select id from public.order_items where order_id = v_o2 and product_id = v_milk), v_alt, true);
  if (v_res->>'refunded')::bigint <> v_milk_price - greatest(v_milk_price - 300, 100)
     or not exists (select 1 from public.order_adjustments where order_id = v_o2 and kind = 'cheaper_substitute' and note like '%was replaced with a cheaper item') then
    raise exception 'cheaper replacement not refunded: %', v_res;
  end if;

  -- ------------------------------------------------------------------ Problem reports
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2), jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'delivered', null, null);
  update public.orders set delivered_at = now() - interval '30 hours' where id = v_o2;
  v_dal_line := (select id from public.order_items where order_id = v_o2 and product_id = v_dal);
  v_line := (select id from public.order_items where order_id = v_o2 and product_id = v_milk);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (select hours from public.customer_complaint_windows(v_o2) where order_item_id = v_line) <> 24
     or (select hours from public.customer_complaint_windows(v_o2) where order_item_id = v_dal_line) <> 48 then
    raise exception 'windows: fresh 24 hours, the rest 48';
  end if;
  begin
    perform public.create_support_ticket(v_o2, 'damaged_item', 'Milk leaking', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), array[v_user::text || '/a.jpg']);
    raise exception 'expected COMPLAINT_WINDOW_CLOSED:24';
  exception when others then
    if sqlerrm <> 'COMPLAINT_WINDOW_CLOSED:24' then raise; end if;
  end;
  begin
    perform public.create_support_ticket(v_o2, 'missing_item', 'One dal missing', jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)));
    raise exception 'expected PHOTO_REQUIRED';
  exception when others then
    if sqlerrm <> 'PHOTO_REQUIRED' then raise; end if;
  end;
  begin
    perform public.create_support_ticket(v_o2, 'missing_item', 'One dal missing', jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)), array[v_user::text || '/a.jpg'], 'gift_card');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_t := public.create_support_ticket(v_o2, 'missing_item', 'One dal missing', jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)), array[v_user::text || '/a.jpg'], 'coupon');
  if (select refund_preference from public.support_tickets where id = v_t) <> 'coupon' then raise exception 'coupon preference not kept'; end if;

  -- ------------------------------------------------------------------ Coupon refunds and limits
  update public.support_settings set repeat_claims = 100;   -- earlier tests' claims by this customer do not count here
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  -- refunds for items: within ₹200 on the ticket an agent pays alone
  v_res := public.support_refund(v_t, least(v_dal_price, 20000), 'coupon', jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)));
  if v_res->>'status' <> 'paid' then raise exception 'refund within ₹200 should be paid: %', v_res; end if;
  select c.* into v_coupon from public.coupons c join public.support_refunds r on r.coupon_id = c.id where r.ticket_id = v_t;
  if v_coupon.id is null or v_coupon.user_id <> v_user or v_coupon.discount_type <> 'flat' or v_coupon.discount_value <> least(v_dal_price, 20000)
     or v_coupon.min_order_amount <> 0 or v_coupon.total_limit <> 1 or v_coupon.per_user_limit <> 1
     or v_coupon.ends_at < now() + interval '89 days' or v_coupon.ends_at > now() + interval '91 days' then
    raise exception 'refund coupon wrong: %', to_jsonb(v_coupon);
  end if;
  if not exists (select 1 from public.support_messages where ticket_id = v_t and author_kind = 'system' and not internal and body like '%' || v_coupon.code || '%') then
    raise exception 'the customer is not told the coupon code';
  end if;
  -- goodwill (no items): up to ₹50 an order alone, then an admin
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_t2 := public.create_support_ticket(v_o2, 'late_delivery', 'It came an hour late');
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_res := public.support_refund(v_t2, 5000, 'wallet');
  if v_res->>'status' <> 'paid' then raise exception 'goodwill within ₹50 should be paid: %', v_res; end if;
  v_res := public.support_refund(v_t2, 100, 'wallet');
  if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'goodwill_limit' then raise exception 'goodwill above ₹50 an order should wait: %', v_res; end if;
  -- refunds above ₹200 on one ticket wait for an admin
  v_res := public.support_refund(v_t, greatest(20001 - (select sum(amount) from public.support_refunds where ticket_id = v_t), 1)::bigint, 'wallet', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), false, null, null);
  if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'above_amount' then raise exception 'refunds above ₹200 a ticket should wait: %', v_res; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- the coupon is the customer's own: nobody else sees or redeems it
  if v_other is not null then
    perform set_config('request.jwt.claim.sub', v_other::text, true);
    grant select on public.coupons to authenticated;
    perform set_config('role', 'authenticated', true);
    if exists (select 1 from public.coupons where id = v_coupon.id) then raise exception 'another customer sees a refund coupon'; end if;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    perform set_config('role', 'authenticated', true);
    if not exists (select 1 from public.coupons where id = v_coupon.id) then raise exception 'the customer should see their coupon'; end if;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, v_other, v_o);
      raise exception 'expected COUPON_INVALID';
    exception when others then
      if sqlerrm <> 'COUPON_INVALID' then raise; end if;
    end;
  end if;
  -- the customer uses it: worth no more than the order, once only
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', v_coupon.code)->>'order_id')::uuid;
  if (select discount from public.orders where id = v_o2) <> least(v_coupon.discount_value, (select subtotal from public.orders where id = v_o2)) then
    raise exception 'refund coupon discount wrong';
  end if;
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', v_coupon.code);
    raise exception 'expected the coupon to be used up';
  exception when others then
    if sqlerrm not like 'COUPON_%' then raise; end if;
  end;
  raise notice 'money rules OK';
end $$;
rollback;
