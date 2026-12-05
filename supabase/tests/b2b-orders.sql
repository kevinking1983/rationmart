-- B2B ordering at the highest level (0151, b2border build): the business form, the delivery times inside the
-- receiving hours, the B2B checkout (coupons with B2B as an audience, the wallet, paying online at once only
-- where the shop accepts at once), "Order these again", standing orders (setting up, skip, change this week or
-- for good, pause, stop, the 7 pm amount and the 9 pm cut-off in India time, the order made at 9 pm, the bill at
-- the delivery day's prices, a prepaid order unpaid by the delivery day paid at the door), the business
-- waitlist and who may call what. Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- The refusal's message, or 'ok'.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

-- An India-time moment: '2027-01-03 19:00' read as India time.
create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_auto uuid; v_review uuid;
  v_rice uuid; v_oil uuid; v_dal uuid;
  v_biz uuid; v_other uuid;
  v_addr uuid; v_oaddr uuid;
  v_res jsonb; v_o uuid; v_o2 uuid; v_slot jsonb; v_msg text;
  v_so jsonb; v_so_id uuid; v_pre_id uuid; v_paid_id uuid;
  v_d date; v_n integer;
  v_order public.orders%rowtype;
  v_amount bigint;
  v_biz_profile jsonb := jsonb_build_object('business_name', 'Annapurna Tiffins', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Annapurna Foods',
                                            'business_type', 'tiffin', 'billing_same', true, 'billing_state', '29',
                                            'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
                                            'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '09:30'),
                                                                                 jsonb_build_object('from', '10:00', 'to', '23:30')));
begin
  if v_admin is null or v_cat is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';
  update public.wallet_settings set is_on = true where id;

  -- ============================================================ Setup: two shops of our own, far from the others
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('B2B Orders Auto', 'BOA1', 'Market', 24.0, 89.0, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_auto;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('B2B Orders Review', 'BOR1', 'Market', 24.0, 89.0, 10000, 'retailer', 'ration', 'review', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_review;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values (v_cat, 'B2B Idli Rava', 'b2bo-idli-rava', '25 kg', 120000, 115000, true, array['https://img.test/b2bo-rava.jpg']) returning id into v_rice;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values (v_cat, 'B2B Sunflower Oil', 'b2bo-oil', '15 L tin', 200000, 195000, true, array['https://img.test/b2bo-oil.jpg']) returning id into v_oil;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values (v_cat, 'B2B Urad Dal', 'b2bo-dal', '30 kg', 400000, 378000, true, array['https://img.test/b2bo-dal.jpg']) returning id into v_dal;
  insert into public.inventory (store_id, product_id, quantity, listed) values
    (v_auto, v_rice, 100, true), (v_auto, v_oil, 100, true), (v_auto, v_dal, 1, true),
    (v_review, v_rice, 0, true), (v_review, v_oil, 0, true), (v_review, v_dal, 0, true);
  insert into auth.users (phone) values ('919999915101') returning id into v_biz;
  insert into auth.users (phone) values ('919999915102') returning id into v_other;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_biz, 'Shop 4, Main Road', 'Hyderabad', 'Telangana', '500084', 24.0, 89.001) returning id into v_addr;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_other, 'Far Road', 'Hyderabad', 'Telangana', '500084', 25.0, 89.0) returning id into v_oaddr;

  -- ============================================================ 1. The business form
  perform pg_temp.act(v_biz, 'authenticated');
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile - 'business_type'));
  if v_msg <> 'BUSINESS_TYPE_REQUIRED' then raise exception 'type of business is a must: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile || '{"billing_state": "36"}'));
  if v_msg <> 'STATE_GSTIN_MISMATCH:29' then raise exception 'the state must match the GSTIN: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile || '{"receiving_days": []}'));
  if v_msg <> 'RECEIVING_HOURS_REQUIRED' then raise exception 'receiving hours are a must: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile || '{"receiving_times": [{"from": "09:00", "to": "08:00"}]}'));
  if v_msg <> 'BAD_TIMES' then raise exception 'a time must end after it starts: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile || '{"billing_same": false}'));
  if v_msg <> 'BILLING_ADDRESS_REQUIRED' then raise exception 'a billing address of its own needs its lines: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile || '{"gstin": "29ABCDE1234F1Z5"}'));
  if v_msg <> 'GSTIN_INVALID' then raise exception 'the GSTIN is checked as today: %', v_msg; end if;
  v_res := public.save_business_details(v_biz_profile);
  if v_res->>'business_type' <> 'tiffin' or v_res->>'legal_name' <> 'Annapurna Foods' or v_res->>'billing_state' <> '29'
     or v_res->'receiving_days' <> '[1, 2, 3, 4, 5, 6, 7]'::jsonb or jsonb_array_length(v_res->'receiving_times') <> 2 then
    raise exception 'business details saved: %', v_res;
  end if;
  -- It always saves the caller's own row; without a login it saves nothing.
  perform pg_temp.act(null, 'anon');
  if pg_temp.refusal(format('select public.save_business_details(%L)', v_biz_profile)) <> 'UNAUTHENTICATED' then
    raise exception 'save_business_details must be closed without a login';
  end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 2. Delivery times inside the receiving hours
  -- Monday 4 Jan 2027, 6:00 to 9:30 and 10:00 to 23:30: pieces of an hour, the short rest joins the last piece.
  select jsonb_agg(jsonb_build_array(to_char(slot_start at time zone 'Asia/Kolkata', 'HH24:MI'), to_char(slot_end at time zone 'Asia/Kolkata', 'HH24:MI')) order by slot_start)
    into v_res from core.b2b_slots(v_biz, pg_temp.ist('2027-01-04 00:00'), pg_temp.ist('2027-01-04 11:30'));
  if v_res <> '[["06:00", "07:00"], ["07:00", "08:00"], ["08:00", "09:30"], ["10:00", "11:00"], ["11:00", "12:00"]]'::jsonb then
    raise exception 'delivery times: %', v_res;
  end if;
  -- Only from the lead time on.
  if (select count(*) from core.b2b_slots(v_biz, pg_temp.ist('2027-01-04 07:30'), pg_temp.ist('2027-01-04 09:00'))) <> 1 then
    raise exception 'times starting before the lead time are not offered';
  end if;
  -- Not on a day it does not receive.
  update public.business_profiles set receiving_days = '{1,2,3,4,5,6}' where user_id = v_biz;
  if exists (select 1 from core.b2b_slots(v_biz, pg_temp.ist('2027-01-03 00:00'), pg_temp.ist('2027-01-03 23:59'))) then
    raise exception 'Sunday is not a receiving day';
  end if;
  update public.business_profiles set receiving_days = '{1,2,3,4,5,6,7}' where user_id = v_biz;
  perform pg_temp.act(v_biz, 'authenticated');
  v_res := public.b2b_delivery_times(v_auto);
  if jsonb_array_length(v_res) = 0 or (v_res->0->>'start')::timestamptz < now() + interval '119 minutes' then
    raise exception 'checkout delivery times: %', v_res;
  end if;
  v_slot := v_res->0;
  perform pg_temp.act(null, null);

  -- ============================================================ 3. The B2B checkout
  -- A coupon for B2B (the same coupons, B2B as an audience), and one for the 10-minute section only.
  insert into public.coupons (code, title, discount_type, discount_value, sections) values ('BIZ300', 'Business', 'flat', 30000, array['b2b']);
  insert into public.coupons (code, title, discount_type, discount_value, sections) values ('TENONLY', 'Ten', 'flat', 1000, array['ten_min']);
  update public.profiles set wallet_balance = 25000 where id = v_biz;
  v_msg := pg_temp.refusal(format('select public.b2b_place_order(%L, %L, %L, %L, ''cod'', null, null, ''TENONLY'')', v_biz, v_auto, v_addr,
                                  jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2))));
  if v_msg <> 'COUPON_NOT_HERE' then raise exception 'a 10-minute coupon at B2B: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.b2b_place_order(%L, %L, %L, %L, ''cod'', null, null, null, false, %L)', v_biz, v_auto, v_addr,
                                  jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2)), now() + interval '30 minutes'));
  if v_msg <> 'DELIVERY_TIME_UNAVAILABLE' then raise exception 'a time outside the offered ones: %', v_msg; end if;
  -- A shop that accepts at once: coupon, wallet, online now, the chosen time.
  v_res := public.b2b_place_order(v_biz, v_auto, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2)), 'upi', null,
                                  230000 - 30000, 'BIZ300', true, (v_slot->>'start')::timestamptz);
  v_o := (v_res->>'order_id')::uuid;
  select * into v_order from public.orders where id = v_o;
  if v_res->>'status' <> 'pending_payment' or (v_res->>'discount')::bigint <> 30000 or (v_res->>'wallet_paid')::bigint <> 25000
     or (v_res->>'to_pay')::bigint <> 200000 - 25000 or v_order.coupon_code <> 'BIZ300' or v_order.deliver_from <> (v_slot->>'start')::timestamptz
     or v_order.deliver_to <> (v_slot->>'end')::timestamptz or v_order.business_snapshot->>'business_type' <> 'tiffin'
     or v_order.business_snapshot->>'legal_name' <> 'Annapurna Foods' or v_order.business_snapshot->'billing'->>'pincode' <> '500084' then
    raise exception 'B2B checkout at once: % / %', v_res, to_jsonb(v_order);
  end if;
  if (select amount from public.payments where order_id = v_o and status = 'created') <> 175000
     or (select wallet_balance from public.profiles where id = v_biz) <> 0 then
    raise exception 'the wallet part and the open payment';
  end if;
  -- A shop that confirms stock first: the wallet waits for its confirmation; online is asked after it.
  update public.profiles set wallet_balance = 50000 where id = v_biz;
  v_res := public.b2b_place_order(v_biz, v_review, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)), 'upi', null, null, null, true);
  v_o2 := (v_res->>'order_id')::uuid;
  if v_res->>'status' <> 'awaiting_confirmation' or (v_res->>'wallet_paid')::bigint <> 0 or (select b2b_use_wallet from public.orders where id = v_o2) is not true
     or (select wallet_balance from public.profiles where id = v_biz) <> 50000 then
    raise exception 'confirm first: the wallet waits: %', v_res;
  end if;
  perform public.release_confirmed_order(v_o2, 'Confirmed by the retailer', null);
  select * into v_order from public.orders where id = v_o2;
  if v_order.status <> 'pending_payment' or core.order_wallet_left(v_o2) <> 50000 or public.order_amount_due(v_o2) <> 195000 - 50000
     or (select amount from public.payments where order_id = v_o2 and status = 'created') <> 145000 or v_order.b2b_use_wallet then
    raise exception 'confirmed: the wallet spent, the rest online: %', to_jsonb(v_order);
  end if;
  -- Cash at the door: accepted at once, no open online payment.
  v_res := public.b2b_place_order(v_biz, v_auto, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)), 'cod');
  if v_res->>'status' <> 'placed' or v_res->>'payment_method' <> 'cod' then raise exception 'cash at the door: %', v_res; end if;

  -- ============================================================ 4. Order these again (the fix)
  update public.order_items set change = 'removed' where order_id = v_o2;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_o2, v_rice, 'B2B Idli Rava', '25 kg', 3, 115000, 120000, 345000);
  perform pg_temp.act(v_biz, 'authenticated');
  v_res := public.order_again(v_o2);
  if v_res->>'section' <> 'b2b' or (v_res->>'store_id')::uuid <> v_review or v_res->>'store_kind' <> 'retailer'
     or v_res->'lines' <> jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 3)) then
    raise exception 'order again goes to the business cart at that shop: %', v_res;
  end if;
  -- Buy again: the business's own from Business orders only; household buying never mixes in.
  if not exists (select 1 from public.b2b_buy_again() where product_id = v_oil) or exists (select 1 from public.customer_buy_again() where product_id = v_oil) then
    raise exception 'Buy again per section';
  end if;
  perform pg_temp.act(v_other, 'authenticated');
  if public.order_again(v_o2) is not null then raise exception 'someone else''s order'; end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 5. Standing orders
  -- The 9 pm cut-off and the first open date, in India time.
  if core.b2b_open_from(pg_temp.ist('2027-01-03 20:59')) <> date '2027-01-04' or core.b2b_open_from(pg_temp.ist('2027-01-03 21:00')) <> date '2027-01-05'
     or core.b2b_closes_at(date '2027-01-04') <> pg_temp.ist('2027-01-03 21:00') then
    raise exception 'the cut-off in India time';
  end if;
  -- A Monday at least a week after the first open date.
  v_d := core.b2b_open_from(now()) + 7;
  v_d := v_d + ((8 - extract(isodow from v_d)::int) % 7);
  perform pg_temp.act(v_biz, 'authenticated');
  v_msg := pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1, 4), 'same_list', true, 'window_from', '05:00', 'window_to', '06:30', 'payment', 'cod', 'starts_on', v_d,
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2))))));
  if v_msg <> 'OUTSIDE_RECEIVING_HOURS' then raise exception 'a time outside the receiving hours: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1, 4), 'same_list', false, 'window_from', '06:30', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d,
    'lists', jsonb_build_object('1', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2))))));
  if v_msg <> 'EMPTY_LIST' then raise exception 'a list per day needs Thursday''s too: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1), 'window_from', '06:30', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d - 30,
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2))))));
  if v_msg not like 'START_TOO_SOON:%' then raise exception 'a start before the first open date: %', v_msg; end if;
  v_msg := pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1), 'window_from', '06:30', 'window_to', '08:00', 'payment', 'credit', 'starts_on', v_d,
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2))))));
  if v_msg <> 'BAD_PAYMENT' then raise exception 'never credit: %', v_msg; end if;
  -- Monday and Thursday, a list per day, pay at delivery.
  v_so := public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1, 4), 'same_list', false, 'window_from', '06:30', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d,
    'lists', jsonb_build_object('1', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2), jsonb_build_object('product_id', v_oil, 'quantity', 1)),
                                '4', jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)))));
  v_so_id := (v_so->>'id')::uuid;
  if (v_so->'dates'->0->>'date')::date <> v_d or (v_so->'dates'->0->>'amount')::bigint <> 2 * 115000 + 195000 or (v_so->'dates'->1->>'date')::date <> v_d + 3
     or (v_so->'dates'->1->>'amount')::bigint <> 195000 then
    raise exception 'the weeks ahead: %', v_so->'dates';
  end if;
  -- Every 2 weeks: every other Monday from the start.
  if not core.standing_comes((select s from public.standing_orders s where s.id = v_so_id), v_d + 7) then raise exception 'weekly comes every week'; end if;
  -- Prepaid (Monday only, the same list); and one more prepaid that gets paid online before the delivery day.
  v_pre_id := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'fortnightly',
    'days', jsonb_build_array(1), 'window_from', '07:00', 'window_to', '08:30', 'payment', 'prepaid', 'starts_on', v_d,
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2)))))->>'id')::uuid;
  if core.standing_comes((select s from public.standing_orders s where s.id = v_pre_id), v_d + 7)
     or not core.standing_comes((select s from public.standing_orders s where s.id = v_pre_id), v_d + 14) then
    raise exception 'every 2 weeks';
  end if;
  v_paid_id := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(1), 'window_from', '08:00', 'window_to', '09:30', 'payment', 'prepaid', 'starts_on', v_d,
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)))))->>'id')::uuid;
  -- Skip and undo; change this date only; change for good.
  v_so := public.b2b_standing_skip(v_so_id, v_d + 3, true);
  if (select x->>'state' from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 3) <> 'skipped' then raise exception 'skip: %', v_so->'dates'; end if;
  v_so := public.b2b_standing_skip(v_so_id, v_d + 3, false);
  if (select x->>'state' from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 3) <> 'comes' then raise exception 'undo skip'; end if;
  v_so := public.b2b_standing_change_day(v_so_id, v_d + 3, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 2)), false);
  if (select x->>'state' from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 3) <> 'changed'
     or (select (x->>'amount')::bigint from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 10) <> 195000 then
    raise exception 'change this week only: %', v_so->'dates';
  end if;
  v_so := public.b2b_standing_change_day(v_so_id, v_d + 10, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 3)), true);
  if (select (x->>'amount')::bigint from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 17) <> 3 * 195000
     or (select (x->>'amount')::bigint from jsonb_array_elements(v_so->'dates') x where (x->>'date')::date = v_d + 3) <> 2 * 195000 then
    raise exception 'change every Thursday: %', v_so->'dates';
  end if;
  -- Pause until a date: nothing before it, then it starts again by itself.
  v_so := public.b2b_standing_pause(v_so_id, v_d + 7);
  if core.standing_comes((select s from public.standing_orders s where s.id = v_so_id), v_d)
     or not core.standing_comes((select s from public.standing_orders s where s.id = v_so_id), v_d + 7) then
    raise exception 'pause until a date';
  end if;
  v_so := public.b2b_standing_pause(v_so_id, null);
  if (select count(*) from jsonb_array_elements(public.b2b_standing_mine()->'standing')) <> 3 then raise exception 'my standing orders'; end if;
  -- Someone else's standing order is out of reach.
  perform pg_temp.act(v_other, 'authenticated');
  if pg_temp.refusal(format('select public.b2b_standing_skip(%L, %L, true)', v_so_id, v_d)) <> 'NOT_FOUND' then raise exception 'someone else''s standing order'; end if;
  perform pg_temp.act(null, null);

  -- The evening before (Sunday): nothing before 7 pm; at 7 pm one message with the amount at that evening's prices.
  if core.standing_messages(pg_temp.ist((v_d - 1)::text || ' 18:59')) <> 0 then raise exception 'no message before 7 pm'; end if;
  v_n := core.standing_messages(pg_temp.ist((v_d - 1)::text || ' 19:00'));
  if v_n <> 3 then raise exception 'three messages at 7 pm (the fortnightly one comes this Monday): %', v_n; end if;
  if (select quoted_amount from public.standing_order_days where standing_order_id = v_so_id and on_date = v_d) <> 2 * 115000 + 195000 then
    raise exception 'the amount at that evening''s prices';
  end if;
  if core.standing_messages(pg_temp.ist((v_d - 1)::text || ' 19:05')) <> 0 then raise exception 'one message only'; end if;
  -- A price that changes in the evening: the message keeps its amount; the order is made at 9 pm with the new one.
  update public.products set price = 116000 where id = v_rice;
  -- Before 9 pm nothing is made; at 9 pm the order is made, inside the receiving hours chosen.
  if (core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 20:59'))->>'made')::int <> 0 then raise exception 'nothing made before 9 pm'; end if;
  if (core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:00'))->>'made')::int <> 3 then raise exception 'three orders made at 9 pm'; end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so_id and d.on_date = v_d;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' or v_order.standing_order_id <> v_so_id or v_order.subtotal <> 2 * 116000 + 195000
     or v_order.deliver_from <> pg_temp.ist(v_d::text || ' 06:30') or v_order.deliver_to <> pg_temp.ist(v_d::text || ' 08:00') then
    raise exception 'the order made at 9 pm: %', to_jsonb(v_order);
  end if;
  if (select quoted_amount from public.standing_order_days where standing_order_id = v_so_id and on_date = v_d) <> 2 * 115000 + 195000 then
    raise exception 'the message''s amount stays';
  end if;
  -- After 9 pm the day is with the shop: no change, no skip.
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal(format('select public.b2b_standing_skip(%L, %L, true)', v_so_id, v_d)) <> 'CHANGES_CLOSED' then raise exception 'skip after the cut-off'; end if;
  if pg_temp.refusal(format('select public.b2b_standing_change_day(%L, %L, %L, false)', v_so_id, v_d, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1))))
     <> 'CHANGES_CLOSED' then raise exception 'change after the cut-off'; end if;
  perform pg_temp.act(null, null);
  -- Made once.
  if (core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:05'))->>'made')::int <> 0 then raise exception 'made once'; end if;
  -- Prepaid: online from now until the delivery day.
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_pre_id and d.on_date = v_d;
  if v_order.status <> 'pending_payment' or v_order.respond_by < v_order.deliver_from then raise exception 'prepaid waits for the payment: %', to_jsonb(v_order); end if;
  -- The third is paid online overnight (as the webhook records it).
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_paid_id and d.on_date = v_d;
  update public.payments set status = 'captured', provider = 'cashfree', provider_payment_id = 'cf_test_b2b', provider_order_id = 'cfo_test_b2b'
   where order_id = v_order.id and status = 'created';
  update public.orders set status = 'placed' where id = v_order.id;

  -- The delivery day: the bill at the day's prices; a prepaid order still unpaid is paid at the door; one paid keeps what was paid.
  update public.products set price = 117000 where id = v_rice;
  update public.products set price = 190000 where id = v_oil;
  v_n := (core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:05'))->>'day_start')::int;
  if v_n <> 3 then raise exception 'the delivery day''s step: %', v_n; end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so_id and d.on_date = v_d;
  if v_order.subtotal <> 2 * 117000 + 190000 or (select amount from public.payments where order_id = v_order.id and status = 'created') <> v_order.total then
    raise exception 'the bill at the delivery day''s prices: %', to_jsonb(v_order);
  end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_pre_id and d.on_date = v_d;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' or v_order.subtotal <> 2 * 117000
     or (select amount from public.payments where order_id = v_order.id and provider = 'cod' and status = 'created') <> 2 * 117000 then
    raise exception 'prepaid unpaid by delivery: paid at the door: %', to_jsonb(v_order);
  end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_paid_id and d.on_date = v_d;
  if v_order.subtotal <> 195000 then raise exception 'paid online keeps what was paid: %', to_jsonb(v_order); end if;
  if (core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:10'))->>'day_start')::int <> 0 then raise exception 'the delivery day''s step runs once'; end if;
  -- Thursday: the order uses this week's own list.
  perform core.run_b2b_jobs(pg_temp.ist((v_d + 2)::text || ' 21:00'));
  if (select o.subtotal from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so_id and d.on_date = v_d + 3) <> 2 * 190000 then
    raise exception 'this week''s own list';
  end if;
  -- A skipped day: no message and no order.
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.b2b_standing_skip(v_so_id, v_d + 7, true);
  perform pg_temp.act(null, null);
  perform core.standing_messages(pg_temp.ist((v_d + 6)::text || ' 19:30'));
  perform core.run_b2b_jobs(pg_temp.ist((v_d + 6)::text || ' 21:00'));
  if exists (select 1 from public.standing_order_days where standing_order_id = v_so_id and on_date = v_d + 7 and (message_sent_at is not null or order_id is not null)) then
    raise exception 'a skipped day gets no message and no order';
  end if;
  -- A shop that confirms stock first gets it to confirm, with time until an hour before the delivery.
  update public.standing_orders set store_id = v_review where id = v_so_id;
  perform core.run_b2b_jobs(pg_temp.ist((v_d + 9)::text || ' 21:00'));
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so_id and d.on_date = v_d + 10;
  if v_order.status <> 'awaiting_confirmation' or v_order.respond_by < v_order.deliver_from - interval '1 hour' then
    raise exception 'confirm-first shop: %', to_jsonb(v_order);
  end if;
  -- Stop: no more orders; the one already sent still comes.
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.b2b_standing_stop(v_so_id);
  perform pg_temp.act(null, null);
  perform core.run_b2b_jobs(pg_temp.ist((v_d + 13)::text || ' 21:00'));
  if exists (select 1 from public.standing_order_days where standing_order_id = v_so_id and on_date = v_d + 14) or v_order.status = 'cancelled' then
    raise exception 'stopped';
  end if;

  -- ============================================================ 6. "No business delivery here yet" and the business waitlist
  perform pg_temp.act(null, 'anon');
  if not public.b2b_delivers_here(24.0, 89.002) or public.b2b_delivers_here(25.5, 89.0) then raise exception 'b2b_delivers_here'; end if;
  perform pg_temp.act(null, null);
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  v_res := public.waitlist_join_open('Ramesh', '9848022731', 'Kondapur', 25.5, 89.0, '500084', 'app', 'device-b2b-0001', null, true, true, 'Annapurna Tiffins', 'tiffin');
  if v_res->>'status' <> 'joined' then raise exception 'business list: %', v_res; end if;
  if public.waitlist_join_open('Ramesh', '9848022731', 'Kondapur', 25.5, 89.0, '500084', 'app', 'device-b2b-0001', null, true, true, null, null)->>'status' <> 'already' then
    raise exception 'already on the business list';
  end if;
  -- The same number on the household list of the area is its own entry (waitlist, 0175: with its spot, as every app sign-up).
  if public.waitlist_join_open('Ramesh', '9848022731', 'Kondapur', 48.5, 11.5, null, 'app', 'device-b2b-0001', null, true)->>'status' <> 'joined' then
    raise exception 'the household list is separate';
  end if;
  v_msg := pg_temp.refusal($q$select public.waitlist_join_open('Sita', '9848022732', 'Market', 24.0, 89.001, null, 'app', 'device-b2b-0002', null, true, true, null, null)$q$);
  if v_msg <> 'ALREADY_SERVED' then raise exception 'a wholesale shop delivers there: %', v_msg; end if;
  if (select business_name || '/' || business_type from public.open_waitlist where for_business) <> 'Annapurna Tiffins/tiffin' then raise exception 'business name and type kept'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.admin_open_waitlist();
  if (select count(*) from jsonb_array_elements(v_res->'areas') a where a->>'area' = 'Kondapur') <> 2
     or not exists (select 1 from jsonb_array_elements(v_res->'signups') s where (s->>'business')::boolean and s->>'business_type' = 'tiffin') then
    raise exception 'Console: the Business tag: %', v_res;
  end if;
  if public.admin_open_waitlist_queue('Kondapur', true) <> 1 or (select open_message from public.open_waitlist where not for_business) is not null then
    raise exception 'queue the business list only';
  end if;

  -- ============================================================ 7. The settings and who may call what
  v_msg := pg_temp.refusal($q$select public.admin_set_b2b_settings('{"message_at": "21:30", "cutoff": "21:00"}')$q$);
  if v_msg <> 'BAD_REQUEST' then raise exception 'the message comes before the cut-off: %', v_msg; end if;
  v_res := public.admin_set_b2b_settings('{"message_at": "18:30", "cutoff": "20:30"}');
  if v_res->>'message_at' <> '18:30' or v_res->>'cutoff' <> '20:30' or core.b2b_open_from(pg_temp.ist('2027-01-03 20:45')) <> date '2027-01-05' then
    raise exception 'settings: %', v_res;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'b2b_orders') then raise exception 'the change is logged'; end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal('select public.admin_b2b_settings()') <> 'FORBIDDEN' then raise exception 'settings are for admins'; end if;
  perform pg_temp.act(null, null);
  foreach v_msg in array array['public.b2b_standing_save(uuid, jsonb)', 'public.b2b_standing_skip(uuid, date, boolean)', 'public.b2b_standing_mine()',
                                'public.save_business_details(jsonb)', 'public.b2b_delivery_times(uuid)', 'public.order_again(uuid)', 'public.admin_b2b_settings()',
                                'public.run_b2b_jobs()', 'public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, boolean, timestamptz)'] loop
    if has_function_privilege('anon', v_msg, 'execute') then raise exception '% is open without a login', v_msg; end if;
  end loop;
  if has_function_privilege('authenticated', 'public.run_b2b_jobs()', 'execute') or not has_function_privilege('service_role', 'public.run_b2b_jobs()', 'execute')
     or has_function_privilege('authenticated', 'public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, boolean, timestamptz)', 'execute') then
    raise exception 'the timed job and placing orders are for the service key';
  end if;
  if has_function_privilege('authenticated', 'core.standing_make(timestamptz)', 'execute') then raise exception 'core functions are closed'; end if;
  raise notice 'b2b-orders: all checks passed';
end $$;
rollback;
