-- Build b2bfix (0162), the scheduled bug fixes of 5 Dec 2026: B2B orders, standing orders, coupons, the 2-day van
-- minimum and riders for B2B. Each part fails on the code before 0162.
-- 1. M6: a B2B coupon is worked out again when the shop cuts the lines (dropped below its minimum).
-- 2. M7: a business closes an unpaid checkout order at a shop that accepts at once; a confirmed one stays refused.
-- 3. M8: open dues no longer stop the B2B job or the shop's Confirm; that order waits for its online payment and the
--    Console is alerted.
-- 4. b1: a standing order made on its delivery day goes to the door like every other day; a passing error is tried
--    again at the next run; one run at a time (a second session's run answers busy).
-- 5. b1: the customer's own order is not "a van passing nearby" for the lower 2-day minimum.
-- 6. r2: a shop's riders may be given automatically; a business order is due its rider only from the setting's time.
-- 7. P8: the coupon lookup by upper(code) can use an index.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;
create extension if not exists dblink schema extensions;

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

-- A passing error (a deadlock) on a business's order, while the test asks for one.
create function public.b2bfix_fail_insert() returns trigger language plpgsql as $$
begin
  if current_setting('b2bfix.fail_user', true) = new.user_id::text then
    raise exception 'deadlock detected (test)' using errcode = '40P01';
  end if;
  return new;
end;
$$;
create trigger b2bfix_fail_insert before insert on public.orders for each row execute function public.b2bfix_fail_insert();

-- 4 b1 (a), first (a run keeps its lock to the end of the transaction): one run at a time. While another session
-- runs the job (holds its lock), a run answers busy and does nothing.
do $$
declare
  c text := format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres', current_setting('port'), current_database());
  v_res jsonb;
begin
  perform extensions.dblink_connect('b2bfix_run', c);
  perform x.l from extensions.dblink('b2bfix_run', 'select pg_advisory_lock(hashtext(''ration.b2b_jobs''))::text') as x(l text);
  v_res := core.run_b2b_jobs(now());
  perform x.l from extensions.dblink('b2bfix_run', 'select pg_advisory_unlock(hashtext(''ration.b2b_jobs''))::text') as x(l text);
  perform extensions.dblink_disconnect('b2bfix_run');
  if v_res is distinct from '{"busy": true}'::jsonb then
    raise exception 'b1: a second run at the same time answers busy: %', v_res;
  end if;
  if (core.run_b2b_jobs(now()) ? 'busy') then raise exception 'b1: once the other run is over, the job runs'; end if;
end $$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_auto uuid; v_review uuid; v_new uuid;
  v_rava uuid; v_oil uuid;
  v_biz uuid; v_biz2 uuid; v_staff uuid; v_addr uuid; v_addr2 uuid;
  v_d date; v_e date; v_f date;
  v_list jsonb;
  v_so uuid; v_so2 uuid; v_sor uuid; v_same uuid; v_fail uuid;
  v_res jsonb; v_o uuid; v_o2 uuid; v_msg text;
  v_order public.orders%rowtype;
  v_biz_profile jsonb := jsonb_build_object('business_name', 'Fix Tiffins', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Fix Foods',
                                            'business_type', 'tiffin', 'billing_same', true, 'billing_state', '29',
                                            'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
                                            'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '23:30')));
begin
  if v_admin is null or v_cat is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';

  -- ============================================================ Setup: two shops of our own, far from the others
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Fix B2B Auto', 'FXBA', 'Market', 25.5, 90.5, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_auto;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Fix B2B Review', 'FXBR', 'Market', 25.5, 90.5, 10000, 'retailer', 'ration', 'review', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_review;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Fix Idli Rava', 'fxb-idli-rava', '25 kg', 130000, 115000, true, array['https://img.test/fxb-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Fix Sunflower Oil', 'fxb-oil', '15 L tin', 220000, 195000, true, array['https://img.test/fxb-oil.jpg'], '1512', 5) returning id into v_oil;
  insert into public.inventory (store_id, product_id, quantity, listed) values
    (v_auto, v_rava, 100, true), (v_auto, v_oil, 100, true), (v_review, v_rava, 0, true), (v_review, v_oil, 0, true);
  insert into auth.users (phone) values ('919999916201') returning id into v_biz;
  insert into auth.users (phone) values ('919999916202') returning id into v_biz2;
  insert into auth.users (phone) values ('919999916203') returning id into v_staff;
  insert into public.store_members (store_id, user_id, role) values (v_review, v_staff, 'staff');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_biz, 'Shop 1, Fix Road', 'Bengaluru', 'Karnataka', '560034', 25.5, 90.501) returning id into v_addr;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_biz2, 'Shop 2, Fix Road', 'Bengaluru', 'Karnataka', '560034', 25.5, 90.502) returning id into v_addr2;
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.save_business_details(v_biz_profile);
  perform pg_temp.act(v_biz2, 'authenticated');
  perform public.save_business_details(v_biz_profile || '{"business_name": "Fix Bakery"}');
  perform pg_temp.act(null, null);

  -- ============================================================ 1. M6: the coupon follows the shop's cuts
  insert into public.coupons (code, title, discount_type, discount_value, min_order_amount, sections)
  values ('FIXB10', 'Ten off', 'percent', 10, 300000, array['b2b']), ('FIXB10M', 'Ten off again', 'percent', 10, 300000, array['b2b']);
  -- 4 tins (₹7,800): 10% = ₹780. The shop can send 2: 10% of ₹3,900 = ₹390, not ₹780.
  v_o := (public.b2b_place_order(v_biz, v_review, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 4)), 'cod', null, null, 'FIXB10')->>'order_id')::uuid;
  if (select discount from public.orders where id = v_o) <> 78000 then raise exception 'M6: 10%% at placing: %', (select discount from public.orders where id = v_o); end if;
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.partner_review_order(v_o, jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = v_o), 'quantity', 2)));
  perform pg_temp.act(null, null);
  select * into v_order from public.orders where id = v_o;
  if v_order.subtotal <> 390000 or v_order.discount <> 39000 or v_order.coupon_code <> 'FIXB10'
     or v_order.total <> v_order.subtotal - 39000 + v_order.delivery_fee then
    raise exception 'M6: the coupon worked out again on the cut order: %', to_jsonb(v_order);
  end if;
  if (select coalesce(sum(amount), 0) from public.payments where order_id = v_o and status = 'created') <> v_order.total then
    raise exception 'M6: the door payment follows the new total';
  end if;
  -- 4 tins, the shop can send 1 (₹1,950): below the coupon's ₹3,000 minimum, so it no longer applies.
  v_o := (public.b2b_place_order(v_biz, v_review, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 4)), 'cod', null, null, 'FIXB10M')->>'order_id')::uuid;
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.partner_review_order(v_o, jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = v_o), 'quantity', 1)));
  perform pg_temp.act(null, null);
  select * into v_order from public.orders where id = v_o;
  if v_order.discount <> 0 or v_order.coupon_code is not null or v_order.total <> v_order.subtotal + v_order.delivery_fee then
    raise exception 'M6: below the coupon''s minimum it is dropped: %', to_jsonb(v_order);
  end if;
  if exists (select 1 from public.coupon_redemptions where order_id = v_o) or (select used_count from public.coupons where code = 'FIXB10M') <> 0 then
    raise exception 'M6: the dropped coupon''s use goes back to it';
  end if;
  if not exists (select 1 from public.order_events where order_id = v_o and note like 'Coupon FIXB10M no longer applies%') then
    raise exception 'M6: the order says the coupon no longer applies';
  end if;

  -- ============================================================ 2. M7: closing an unpaid order from the checkout
  -- A shop that accepts at once: online payment at once; the payment sheet is cancelled.
  v_o := (public.b2b_place_order(v_biz, v_auto, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  if (select status from public.orders where id = v_o) <> 'pending_payment' then raise exception 'M7: paid online at once'; end if;
  v_msg := pg_temp.refusal(format('select public.cancel_order(%L, %L, ''Payment cancelled'', true)', v_o, v_biz));
  if v_msg <> 'ok' or (select status from public.orders where id = v_o) <> 'cancelled' then
    raise exception 'M7: the business closes its unpaid order: %', v_msg;
  end if;
  if (select reserved from public.inventory where store_id = v_auto and product_id = v_oil) <> 0 then raise exception 'M7: its stock is free again'; end if;
  -- A shop that confirms stock first and confirmed it: still refused (once ordered is ordered).
  v_o2 := (public.b2b_place_order(v_biz, v_review, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_oil, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.partner_review_order(v_o2);
  perform pg_temp.act(null, null);
  if (select status from public.orders where id = v_o2) <> 'pending_payment' then raise exception 'M7: confirmed, waiting for the payment'; end if;
  v_msg := pg_temp.refusal(format('select public.cancel_order(%L, %L, ''Payment cancelled'', true)', v_o2, v_biz));
  if v_msg <> 'ORDER_CANNOT_BE_CANCELLED' then raise exception 'M7: a confirmed order stays: %', v_msg; end if;

  -- ============================================================ 3. M8: open dues on the delivery morning
  -- The business owes dues (an earlier order).
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, owed, status)
  values (v_biz, v_o, (select order_number from public.orders where id = v_o), 'refused', 5000, '{}'::jsonb, 5000, 'open');
  if not core.cod_blocked(v_biz) then raise exception 'M8: the dues block paying at the door'; end if;
  -- A Monday well ahead. Prepaid standing orders: the business with dues at both shops, the other business at one.
  v_d := core.b2b_open_from(now()) + 7;
  v_d := v_d + ((8 - extract(isodow from v_d)::int) % 7);
  v_list := jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2)));
  perform pg_temp.act(v_biz, 'authenticated');
  v_so := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_sor := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_review, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '08:00', 'window_to', '09:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(v_biz2, 'authenticated');
  v_so2 := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr2, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);
  perform core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:00'));
  if (select count(*) from public.standing_order_days where standing_order_id in (v_so, v_sor, v_so2) and on_date = v_d and order_id is not null) <> 3 then
    raise exception 'M8: three orders made at 9 pm: %', (select jsonb_agg(to_jsonb(d)) from public.standing_order_days d where d.on_date = v_d);
  end if;
  -- The delivery-day step: the run goes through, the other business's order goes to the door.
  v_msg := pg_temp.refusal(format('select core.run_b2b_jobs(%L::timestamptz)', pg_temp.ist(v_d::text || ' 00:05')));
  if v_msg <> 'ok' then raise exception 'M8: open dues must not stop the B2B job: %', v_msg; end if;
  perform core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:05'));
  if (select (o.status, o.payment_method) from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so2 and d.on_date = v_d)
     is distinct from ('placed'::public.order_status, 'cod'::public.payment_method) then
    raise exception 'M8: the other business''s unpaid order goes to the door';
  end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so and d.on_date = v_d;
  if v_order.status <> 'pending_payment' or v_order.payment_method = 'cod'
     or (select day_start_at from public.standing_order_days where standing_order_id = v_so and on_date = v_d) is null then
    raise exception 'M8: with open dues the order waits for its online payment: %', to_jsonb(v_order);
  end if;
  if not exists (select 1 from public.console_alerts where kind = 'b2b_dues' and closed_at is null and details->>'order_id' = v_order.id::text) then
    raise exception 'M8: the Console is alerted';
  end if;
  if not exists (select 1 from public.order_events where order_id = v_order.id and note like 'Not paid online yet. Paying at the door is off while dues are open%') then
    raise exception 'M8: the order says why';
  end if;
  -- The shop that confirms first confirms on the morning: its Confirm goes through.
  v_o2 := (select order_id from public.standing_order_days where standing_order_id = v_sor and on_date = v_d);
  perform pg_temp.act(v_staff, 'authenticated');
  v_msg := pg_temp.refusal(format('select public.partner_review_order(%L)', v_o2));
  perform pg_temp.act(null, null);
  if v_msg <> 'ok' or (select status from public.orders where id = v_o2) <> 'pending_payment' then
    raise exception 'M8: the shop''s Confirm goes through for a business with dues: %', v_msg;
  end if;
  if (select count(*) from public.console_alerts where kind = 'b2b_dues' and closed_at is null and details->>'order_id' in (v_order.id::text, v_o2::text)) <> 2 then
    raise exception 'M8: an alert for each held order';
  end if;
  -- Closed (here by the admins): its alert closes at the next run.
  perform public.cancel_order(v_order.id, v_admin, 'Not paid', false);
  perform core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:10'));
  if exists (select 1 from public.console_alerts where kind = 'b2b_dues' and closed_at is null and details->>'order_id' = v_order.id::text) then
    raise exception 'M8: the alert closes once the order moved on';
  end if;

  -- ============================================================ 4. b1: the standing-order job
  -- (c) A Wednesday whose 9 pm run was missed: the order is made that morning, and unpaid it goes to the door.
  v_e := v_d + 2;
  perform pg_temp.act(v_biz2, 'authenticated');
  v_same := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr2, 'frequency', 'weekly', 'days', jsonb_build_array(3),
            'window_from', '10:00', 'window_to', '11:00', 'payment', 'prepaid', 'starts_on', v_e, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);
  perform core.run_b2b_jobs(pg_temp.ist(v_e::text || ' 06:00'));
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_same and d.on_date = v_e;
  if v_order.id is null then raise exception 'b1: the missed run''s order is made that morning'; end if;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' then
    raise exception 'b1: a prepaid order made on its delivery day goes to the door, not cancelled unpaid: %', to_jsonb(v_order);
  end if;
  -- (b) A passing error (a deadlock) at the cut-off: shown, and the day is tried again at the next run.
  v_f := v_d + 3;
  perform pg_temp.act(v_biz2, 'authenticated');
  v_fail := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr2, 'frequency', 'weekly', 'days', jsonb_build_array(4),
            'window_from', '10:00', 'window_to', '11:00', 'payment', 'cod', 'starts_on', v_f, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);
  perform set_config('b2bfix.fail_user', v_biz2::text, true);
  perform core.run_b2b_jobs(pg_temp.ist(v_e::text || ' 21:00'));
  perform set_config('b2bfix.fail_user', '', true);
  if (select (order_id is null and made_at is null and problem like 'deadlock detected%') from public.standing_order_days where standing_order_id = v_fail and on_date = v_f) is distinct from true then
    raise exception 'b1: a passing error is shown and not final: %', (select to_jsonb(d) from public.standing_order_days d where standing_order_id = v_fail and on_date = v_f);
  end if;
  perform core.run_b2b_jobs(pg_temp.ist(v_e::text || ' 21:05'));
  if (select (order_id is not null and made_at is not null and problem is null) from public.standing_order_days where standing_order_id = v_fail and on_date = v_f) is distinct from true then
    raise exception 'b1: the next run makes the order: %', (select to_jsonb(d) from public.standing_order_days d where standing_order_id = v_fail and on_date = v_f);
  end if;
  -- A business refusal stays final: the business with dues, paying at delivery, gets the dues as the day's problem.
  perform pg_temp.act(v_biz, 'authenticated');
  v_so := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(4),
            'window_from', '10:00', 'window_to', '11:00', 'payment', 'cod', 'starts_on', v_f + 7, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);
  perform core.run_b2b_jobs(pg_temp.ist((v_f + 6)::text || ' 21:00'));
  if (select (order_id is null and made_at is not null and problem = 'COD_BLOCKED_DUES') from public.standing_order_days where standing_order_id = v_so and on_date = v_f + 7) is distinct from true then
    raise exception 'b1: a business refusal is the day''s final problem: %', (select to_jsonb(d) from public.standing_order_days d where standing_order_id = v_so and on_date = v_f + 7);
  end if;
end $$;


do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_gd uuid; v_shop uuid; v_new uuid;
  v_u1 uuid; v_u2 uuid; v_a1 uuid; v_a2 uuid;
  v_499 uuid; v_299 uuid;
  v_slot timestamptz;
  v_msg text;
  v_rules jsonb;
  v_res jsonb;
  v_order public.orders%rowtype;
  v_plan text;
begin
  -- ============================================================ 5. b1: the van minimum never counts the customer's own order
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at, slot_lead_days, slot_days)
  values ('Fix Godown', 'FXG1', '1 Fix Godown Road', 21.0, 86.0, 30000, 'godown', 2880, '00:00', '00:00', 1, 3) returning id into v_gd;
  update public.stores set slots_from_roster = false where id = v_gd;
  insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity) values (v_gd, '09:00', '13:00', 30);
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'Fix 499', 'fxb-499', '1 pc', 49900, 49900, array['https://img.test/fxb-499.jpg']) returning id into v_499;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'Fix 299', 'fxb-299', '1 pc', 29900, 29900, array['https://img.test/fxb-299.jpg']) returning id into v_299;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_gd, v_499, 50, true), (v_gd, v_299, 50, true);
  insert into auth.users (phone) values ('919999916211') returning id into v_u1;
  insert into auth.users (phone) values ('919999916212') returning id into v_u2;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_u1, '1 Fix Lane', 'Kolkata', 'WB', '700001', 21.0, 86.01) returning id into v_a1;
  -- About 500 m away.
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_u2, '2 Fix Lane', 'Kolkata', 'WB', '700001', 21.0, 86.0148) returning id into v_a2;
  select min(slot_start) into v_slot from public.available_slots(v_gd);
  if v_slot is null then raise exception 'the test godown needs a slot'; end if;
  -- The customer's ₹499 order in the slot.
  perform public.place_order(v_u1, v_gd, v_a1, jsonb_build_array(jsonb_build_object('product_id', v_499, 'quantity', 1)), 'cod', null, 0, null, null, v_slot);
  -- Their own order is no van passing nearby: neither on the bill nor at the checkout.
  perform pg_temp.act(v_u1, 'authenticated');
  v_rules := public.pricing_fee_rules(array[v_gd], v_a1)->0;
  perform pg_temp.act(null, null);
  if jsonb_array_length(v_rules->'van_slots') <> 0 then raise exception 'b1: the customer''s own order shows no van slot: %', v_rules; end if;
  v_msg := pg_temp.refusal(format('select public.place_order(%L, %L, %L, %L, ''cod'', null, 0, null, null, %L)', v_u1, v_gd, v_a1,
                                  jsonb_build_array(jsonb_build_object('product_id', v_299, 'quantity', 1)), v_slot));
  if v_msg <> 'BELOW_MINIMUM:49900' then raise exception 'b1: a ₹299 order cannot ride on the customer''s own order: %', v_msg; end if;
  -- Someone else's order nearby is a van passing by: the lower minimum (as before).
  v_msg := pg_temp.refusal(format('select public.place_order(%L, %L, %L, %L, ''cod'', null, 0, null, null, %L)', v_u2, v_gd, v_a2,
                                  jsonb_build_array(jsonb_build_object('product_id', v_299, 'quantity', 1)), v_slot));
  if v_msg <> 'ok' then raise exception 'b1: another customer''s order nearby still gives the lower minimum: %', v_msg; end if;

  -- ============================================================ 6. r2: riders given automatically at a shop
  select id into v_shop from public.stores where code = 'FXBA';
  update public.stores set auto_assign_riders = true where id = v_shop;
  if not (select auto_assign_riders from public.stores where id = v_shop) then raise exception 'r2: a shop may have its riders given automatically'; end if;
  -- A new shop starts with it off, as today; a godown always.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin, auto_assign_riders)
  values ('Fix B2B New', 'FXBN', 'Market', 25.5, 90.5, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00', '29AAACR1234A1Z5', true) returning id into v_new;
  if (select auto_assign_riders from public.stores where id = v_new) then raise exception 'r2: a new shop starts with it off'; end if;
  update public.stores set auto_assign_riders = true where id = v_gd;
  if (select auto_assign_riders from public.stores where id = v_gd) then raise exception 'r2: a godown stays off'; end if;
  -- A business order packed, due in 5 hours: no rider yet (60 minutes before); with the setting at 6 hours, now.
  select o.* into v_order from public.orders o where o.store_id = v_shop limit 1;
  v_order.status := 'packing';
  v_order.rider_id := null;
  v_order.deliver_from := now() + interval '5 hours';
  if core.rider_wanted(v_order) then raise exception 'r2: a business order is due its rider only from the setting''s time'; end if;
  v_order.deliver_from := now() + interval '30 minutes';
  if not core.rider_wanted(v_order) then raise exception 'r2: a business order at a shop with automatic riders is on the waiting list once due'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.admin_set_b2b_settings('{"rider_before_min": 360}');
  if (v_res->>'rider_before_min')::int <> 360 then raise exception 'r2: the setting saves: %', v_res; end if;
  v_msg := pg_temp.refusal('select public.admin_set_b2b_settings(''{"rider_before_min": 721}'')');
  if v_msg <> 'BAD_REQUEST' then raise exception 'r2: 0 to 720 minutes: %', v_msg; end if;
  perform pg_temp.act(null, null);
  v_order.deliver_from := now() + interval '5 hours';
  if not core.rider_wanted(v_order) then raise exception 'r2: from 6 hours before with the setting at 360'; end if;

  -- ============================================================ 7. P8: the coupon lookup by upper(code) has an index
  set local enable_seqscan = off;
  for v_msg in execute 'explain select id from public.coupons where upper(code) = upper(''fixb10'')' loop
    v_plan := concat_ws(' ', v_plan, v_msg);
  end loop;
  if v_plan not like '%coupons_upper_code%' then raise exception 'P8: the lookup by upper(code) uses its index: %', v_plan; end if;
end $$;

drop extension dblink;
rollback;
