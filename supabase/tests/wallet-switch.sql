-- Runs after smoke.sql (0114). The Wallet switch: Console > Settings > Wallet, On or Off, logged, Off
-- when the database is new. While Off every refund goes back to how the customer paid (their "use my
-- wallet by default" choice is kept but not used), a help request cannot ask for the wallet and one
-- with no answer goes back to how they paid, staff cannot refund to the wallet or credit it, nothing
-- can be paid from it and no referral reward is given. While On the customer's recorded choice (with
-- its time) sends automatic refunds to the wallet. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_support uuid := (select id from public.profiles where phone = '919999900096');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_user uuid;
  v_store uuid;
  v_addr uuid;
  p_rice uuid;
  v_items jsonb;
  v_res jsonb;
  v_a uuid; v_b uuid; v_c uuid;
  v_ticket uuid;
  v_at timestamptz;
  v jsonb;
  v_log bigint;
  v_ok boolean;
begin
  if v_admin is null or v_support is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  -- A new database starts Off.
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'wallet_settings' and column_name = 'is_on') is distinct from 'false' then
    raise exception 'the Wallet switch does not start Off';
  end if;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into auth.users (phone) values ('919999911401');
  v_user := (select id from public.profiles where phone = '919999911401');
  insert into public.stores (name, code, address, lat, lng, service_radius_m, delivery_fee, free_delivery_above, min_order_amount)
  values ('Wallet Switch Store', 'WSW1', '1 Switch Street', 26.5, 85.0, 3000, 0, 0, 100) returning id into v_store;
  -- pricing build (0141): this store keeps the fees these tests were written for (Pricing and margins overrides).
  perform core.pricing_keep_store_fees(v_store);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '14 Switch Lane', 'Muzaffarpur', 'BR', '842001', 26.5, 85.0) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Switch Rice', 'switch-rice', '1 kg', 11000, 10000, 0, '1006') returning id into p_rice;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, p_rice, 'intake', 200, 'wallet switch test');
  update public.inventory set listed = true where store_id = v_store;
  v_items := jsonb_build_array(jsonb_build_object('product_id', p_rice, 'quantity', 5));   -- ₹500 + ₹5 = ₹505

  -- ================================================================ 1. The switch, logged
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_update_wallet_settings(false);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_wallet_settings();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_log := (select coalesce(max(id), 0) from public.admin_settings_log);
  v := public.admin_update_wallet_settings(false);
  if (v->>'is_on')::boolean or public.wallet_is_on() then raise exception 'not Off: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where id > v_log and setting = 'wallet' and admin_id = v_admin
                   and before = '{"is_on": true}'::jsonb and after = '{"is_on": false}'::jsonb) then
    raise exception 'Off not logged under the admin';
  end if;
  -- Off again changes nothing and logs nothing.
  perform public.admin_update_wallet_settings(false);
  if (select count(*) from public.admin_settings_log where id > v_log and setting = 'wallet') <> 1 then raise exception 'a save with no change was logged'; end if;
  -- Visitors read it without a login.
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  v_ok := public.wallet_is_on();
  execute 'reset role';
  if v_ok then raise exception 'visitors read On'; end if;

  -- ================================================================ 2. "Use my wallet by default"
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.customer_preferences (user_id) values (v_user);
  if (select refund_to || ':' || coalesce(refund_to_set_at::text, 'none') from public.customer_preferences where user_id = v_user) <> 'original:none' then
    raise exception 'a new row with the default is a choice';
  end if;
  begin
    update public.customer_preferences set refund_to = 'wallet' where user_id = v_user;
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_wallet_settings(true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  update public.customer_preferences set refund_to = 'wallet' where user_id = v_user;
  v_at := (select refund_to_set_at from public.customer_preferences where user_id = v_user);
  if v_at is null then raise exception 'the choice has no time'; end if;
  -- Only the database sets the time; other changes keep it.
  update public.customer_preferences set refund_to_set_at = '2020-01-01', same_brand_only = true where user_id = v_user;
  if (select refund_to_set_at from public.customer_preferences where user_id = v_user) is distinct from v_at then
    raise exception 'the choice''s time was changed by hand';
  end if;

  -- On: a short pick on a UPI order goes to the wallet, as chosen.
  perform set_config('request.jwt.claim.sub', '', true);
  v_res := public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 50500, null, false);
  v_b := (v_res->>'order_id')::uuid;
  perform public.attach_provider_order(v_b, 'RT_wsw_b', 'cashfree');
  if public.confirm_payment(v_b, 'RT_wsw_b', 'cf_wsw_b', 'upi', null, 50500, 'cashfree') <> 'placed' then raise exception 'B not placed'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_short_pick((select id from public.order_items where order_id = v_b), 4);
  if (select wallet_balance from public.profiles where id = v_user) <> 10000
     or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_b) then
    raise exception 'On: the short pick did not go to the wallet as chosen';
  end if;

  -- ================================================================ 3. Off: back to how they paid
  perform public.admin_update_wallet_settings(false);
  perform set_config('request.jwt.claim.sub', '', true);
  v_res := public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 50500, null, false);
  v_a := (v_res->>'order_id')::uuid;
  perform public.attach_provider_order(v_a, 'RT_wsw_a', 'cashfree');
  if public.confirm_payment(v_a, 'RT_wsw_a', 'cf_wsw_a', 'upi', null, 50500, 'cashfree') <> 'placed' then raise exception 'A not placed'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- The customer's wallet choice stands but is not used: the short pick goes back to UPI.
  perform public.staff_short_pick((select id from public.order_items where order_id = v_a), 4);
  if (select wallet_balance from public.profiles where id = v_user) <> 10000
     or (select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_a) <> 10000
     or (select array_agg(destination) from public.order_adjustments where order_id = v_a) <> array['original'] then
    raise exception 'Off: the short pick did not go back to UPI';
  end if;
  -- A cancellation too: all of what is left back to UPI, nothing to the wallet.
  v := public.cancel_order(v_a, v_admin, 'Test cancel', false);
  if (v->>'refund_wallet')::bigint <> 0 or (v->>'refund_online')::bigint <> 40500
     or (select wallet_balance from public.profiles where id = v_user) <> 10000
     or exists (select 1 from public.wallet_transactions where order_id = v_a) then
    raise exception 'Off: the cancellation did not go back to UPI: %', v;
  end if;
  if (select refund_to from public.customer_preferences where user_id = v_user) <> 'wallet' then raise exception 'the choice was lost'; end if;

  -- Nothing paid from the wallet: a wallet part, a wallet order.
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.place_order(v_user, v_store, v_addr, v_items, 'upi', null, 0, null, 50500, null, true);
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  update public.profiles set wallet_balance = 100000 where id = v_user;
  begin
    perform public.place_order(v_user, v_store, v_addr, v_items, 'ration_wallet', null, 0, null, 50500, null, false);
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  update public.profiles set wallet_balance = 10000 where id = v_user;

  -- No credit by an admin.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_credit_wallet(v_user, 5000, 'Goodwill test', false);
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;

  -- No referral reward on the first delivery.
  update public.profiles set referred_by = v_admin where id = v_user;
  perform set_config('request.jwt.claim.sub', '', true);
  v_res := public.place_order(v_user, v_store, v_addr, v_items, 'cod', null, 0, null, 50500, null, false);
  v_c := (v_res->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.advance_order(v_c, 'delivered', null, null);
  if exists (select 1 from public.wallet_transactions where kind = 'referral' and order_id = v_c) then
    raise exception 'Off: a referral reward went to the wallet';
  end if;

  -- ================================================================ 4. Help requests
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.create_support_ticket(null, 'other', 'Where is my refund?', '[]', '{}', 'wallet');
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  -- No answer: back to how they paid (was the wallet), not asked.
  v_ticket := public.create_support_ticket(null, 'other', 'Where is my refund?');
  if (select refund_preference || ':' || coalesce(refund_preference_at::text, 'none') from public.support_tickets where id = v_ticket) <> 'original:none' then
    raise exception 'a help request with no answer: %', (select refund_preference from public.support_tickets where id = v_ticket);
  end if;
  -- An agent logging a phone call: the same.
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  if (select refund_preference from public.support_tickets where id = public.support_log_ticket('919999911401', null, 'other', 'Called about a refund', 'phone')) <> 'original' then
    raise exception 'a logged call with no answer is not back to how they paid';
  end if;
  -- Staff cannot refund to the wallet: paid at once (an admin) or asked for approval (an agent).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.support_refund(v_ticket, 1000, 'wallet');
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  begin
    insert into public.support_approvals (ticket_id, amount, destination, items, rules, facts, requested_by)
    values (v_ticket, 1000, 'wallet', '[]', '{above_amount}', '{}', v_support);
    raise exception 'expected WALLET_OFF';
  exception when others then
    if sqlerrm <> 'WALLET_OFF' then raise; end if;
  end;
  -- Goodwill as a coupon works.
  v := public.support_refund(v_ticket, 1000, 'coupon');
  if v->>'status' <> 'paid' or (select destination from public.support_refunds where ticket_id = v_ticket) <> 'coupon' then
    raise exception 'a coupon while Off: %', v;
  end if;

  -- On: the customer's answer is kept with its time; no answer is still back to how they paid.
  perform public.admin_update_wallet_settings(true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_ticket := public.create_support_ticket(v_c, 'other', 'One more question', '[]', '{}', 'wallet');
  if (select refund_preference from public.support_tickets where id = v_ticket) <> 'wallet'
     or (select refund_preference_at from public.support_tickets where id = v_ticket) is null then
    raise exception 'On: the answer was not kept with its time';
  end if;
  v_ticket := public.create_support_ticket(null, 'other', 'And another');
  if (select refund_preference from public.support_tickets where id = v_ticket) <> 'original' then
    raise exception 'On: no answer is not back to how they paid';
  end if;
  -- And an admin's credit works again.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- money build (0161, R75): the referral reward earned while Off (section 3) was kept owed and paid
  -- when the wallet came On, so the balance is 10000 + 5000 (reward) + 5000 (this credit).
  if (select count(*) from public.wallet_transactions where kind = 'referral' and order_id = v_c) <> 2 then raise exception 'On: the owed reward was not paid'; end if;
  if public.admin_credit_wallet(v_user, 5000, 'Goodwill test', false) <> 20000 then raise exception 'On: the credit failed'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
