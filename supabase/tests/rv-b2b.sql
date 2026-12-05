-- Reviewer rv-b2b (0157): standing orders and the tax invoice.
-- 1. The bill's prices (since 0173 made as the order leaves) keep each line's taxable value and tax with its
--    amount, so the GST tax invoice (and the CA's sales register) add up.
-- 2. A prepaid standing order at a shop that confirms stock first, confirmed on the delivery day (after the
--    day's step), is paid at the door, not left waiting for an online payment that cancels it.
-- 3. A change for good or "Start again now" after a date's cut-off does not make an order for that date.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- An India-time moment: '2027-01-03 19:00' read as India time.
create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

do $$
declare
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_auto uuid; v_review uuid;
  v_rava uuid; v_oil uuid;
  v_biz uuid; v_staff uuid; v_addr uuid;
  v_d date; v_t date := core.ist_today();
  v_so uuid; v_pre uuid; v_pre_eve uuid; v_add uuid; v_paused uuid; v_same uuid;
  v_order public.orders%rowtype;
  v_o uuid;
  l jsonb;
  v_res jsonb;
  v_list jsonb;
begin
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';

  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('RV B2B Auto', 'RVBA', 'Market', 24.5, 89.5, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_auto;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('RV B2B Review', 'RVBR', 'Market', 24.5, 89.5, 10000, 'retailer', 'ration', 'review', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_review;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'RV Idli Rava', 'rvb-idli-rava', '25 kg', 130000, 115000, true, array['https://img.test/rvb-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'RV Sunflower Oil', 'rvb-oil', '15 L tin', 220000, 195000, true, array['https://img.test/rvb-oil.jpg'], '1512', 5) returning id into v_oil;
  insert into public.inventory (store_id, product_id, quantity, listed) values
    (v_auto, v_rava, 100, true), (v_auto, v_oil, 100, true), (v_review, v_rava, 0, true), (v_review, v_oil, 0, true);
  insert into auth.users (phone) values ('919999915701') returning id into v_biz;
  insert into auth.users (phone) values ('919999915702') returning id into v_staff;
  insert into public.store_members (store_id, user_id, role) values (v_review, v_staff, 'staff');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_biz, 'Shop 7, Main Road', 'Bengaluru', 'Karnataka', '560034', 24.5, 89.501) returning id into v_addr;
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.save_business_details(jsonb_build_object('business_name', 'Udupi Tiffins', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Udupi Foods',
    'business_type', 'tiffin', 'billing_same', true, 'billing_state', '29', 'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
    'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '09:30'), jsonb_build_object('from', '10:00', 'to', '23:30'))));

  -- A Monday well ahead, open to changes.
  v_d := core.b2b_open_from(now()) + 7;
  v_d := v_d + ((8 - extract(isodow from v_d)::int) % 7);
  v_list := jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2), jsonb_build_object('product_id', v_oil, 'quantity', 1)));
  v_so := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_auto, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  -- Two prepaid ones at the shop that confirms stock first: one confirmed the evening before, one on the morning.
  v_pre_eve := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_review, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_pre := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_review, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '08:00', 'window_to', '09:30', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);

  -- The orders are made at 9 pm the evening before.
  perform core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:00'));
  if (select count(*) from public.standing_order_days where standing_order_id in (v_so, v_pre_eve, v_pre) and on_date = v_d and order_id is not null) <> 3 then
    raise exception 'three orders made at 9 pm: %', (select jsonb_agg(to_jsonb(d)) from public.standing_order_days d where d.on_date = v_d);
  end if;
  -- The shop confirms one of the prepaid ones that evening. standing (0173): a prepaid standing order pays online when
  -- its bill is made (as it leaves) or at the door, so it goes to be packed at once.
  v_o := (select order_id from public.standing_order_days where standing_order_id = v_pre_eve and on_date = v_d);
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.partner_review_order(v_o);
  perform pg_temp.act(null, null);
  if (select (status, payment_method) from public.orders where id = v_o) is distinct from ('placed'::public.order_status, 'cod'::public.payment_method) then
    raise exception 'confirmed the evening before: to be packed, paid at the door unless paid online when billed';
  end if;

  -- ============================================================ 1. The bill's prices keep the tax split with the amount
  -- standing (0173): the bill is made as the order leaves, at the prices then.
  update public.products set price = 120000 where id = v_rava;
  update public.products set price = 199000 where id = v_oil;
  perform core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:05'));
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so and d.on_date = v_d;
  perform public.advance_order(v_order.id, 'picked_up', null, null);
  select * into v_order from public.orders where id = v_order.id;
  if v_order.subtotal <> 2 * 120000 + 199000 then raise exception 'the bill at the prices as it leaves: %', v_order.subtotal; end if;
  if exists (select 1 from public.order_items i where i.order_id = v_order.id
              and (i.taxable_value <> round(i.line_total * 100.0 / (100 + i.gst_rate))::bigint or i.taxable_value + i.tax_amount <> i.line_total)) then
    raise exception 'each line''s taxable value and tax follow its new amount: %',
      (select jsonb_agg(jsonb_build_object('line_total', line_total, 'taxable', taxable_value, 'tax', tax_amount)) from public.order_items where order_id = v_order.id);
  end if;
  -- Delivered: the invoice's lines add up to their amounts, and its taxable value to the bill's.
  update public.orders set status = 'delivered', delivered_at = pg_temp.ist(v_d::text || ' 07:30') where id = v_order.id;
  for l in select x from jsonb_array_elements((select lines from public.tax_invoices where order_id = v_order.id)) x where x->>'kind' = 'item' loop
    if (l->>'taxable')::bigint + (l->>'cgst')::bigint + (l->>'sgst')::bigint + (l->>'igst')::bigint <> (l->>'amount')::bigint then
      raise exception 'an invoice line adds up: %', l;
    end if;
  end loop;
  if (select (totals->>'taxable')::bigint + (totals->>'tax')::bigint from public.tax_invoices where order_id = v_order.id) <> v_order.subtotal then
    raise exception 'the invoice adds up to the bill: %', (select totals from public.tax_invoices where order_id = v_order.id);
  end if;

  -- ============================================================ 2. Prepaid, confirmed on the delivery day: paid at the door
  -- The one confirmed the evening before stays to be paid at the door (or online when billed).
  if (select (status, payment_method) from public.orders where id = v_o) is distinct from ('placed'::public.order_status, 'cod'::public.payment_method) then
    raise exception 'confirmed the evening before: at the door';
  end if;
  -- The other one is confirmed by the shop on the morning itself, after the day's step.
  v_o := (select order_id from public.standing_order_days where standing_order_id = v_pre and on_date = v_d);
  if (select status from public.orders where id = v_o) <> 'awaiting_confirmation'
     or (select day_start_at from public.standing_order_days where standing_order_id = v_pre and on_date = v_d) is null then
    raise exception 'still with the shop at the day''s step';
  end if;
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.partner_review_order(v_o);
  perform pg_temp.act(null, null);
  select * into v_order from public.orders where id = v_o;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' or v_order.respond_by is not null then
    raise exception 'confirmed on the delivery day: paid at the door, not waiting for an online payment: %', to_jsonb(v_order);
  end if;
  if (select coalesce(sum(amount), 0) from public.payments where order_id = v_o and provider = 'cod' and status = 'created') <> v_order.total
     or exists (select 1 from public.payments where order_id = v_o and public.is_gateway(provider) and status = 'created') then
    raise exception 'the door payment is the whole amount and no online payment is left open: %',
      (select jsonb_agg(jsonb_build_object('provider', provider, 'status', status, 'amount', amount)) from public.payments where order_id = v_o);
  end if;
  if exists (select 1 from public.stale_unpaid_orders(30, 500) s where s.order_id = v_o) then raise exception 'never cancelled as unpaid'; end if;

  -- ============================================================ 3. Changes after a date's cut-off do not make that date's order
  -- Today (India time) is always past its cut-off. Three weekly standing orders that began two weeks ago, at 10 pm.
  insert into public.standing_orders (user_id, store_id, address_id, frequency, days, same_list, window_from, window_to, payment, starts_on, paused_until)
  values (v_biz, v_auto, v_addr, 'weekly', array[extract(isodow from v_t + 3)::smallint], true, '22:00', '23:00', 'cod', v_t - 14, null) returning id into v_add;
  insert into public.standing_orders (user_id, store_id, address_id, frequency, days, same_list, window_from, window_to, payment, starts_on, paused_until)
  values (v_biz, v_auto, v_addr, 'weekly', array[extract(isodow from v_t)::smallint], true, '22:00', '23:00', 'cod', v_t - 14, v_t + 5) returning id into v_paused;
  insert into public.standing_orders (user_id, store_id, address_id, frequency, days, same_list, window_from, window_to, payment, starts_on, paused_until)
  values (v_biz, v_auto, v_addr, 'weekly', array[extract(isodow from v_t)::smallint], true, '22:00', '23:00', 'cod', v_t - 14, null) returning id into v_same;
  insert into public.standing_order_items (standing_order_id, day, product_id, quantity)
  select x, 0, v_rava, 2 from unnest(array[v_add, v_paused, v_same]) x;
  perform pg_temp.act(v_biz, 'authenticated');
  -- Today's day of the week added for good, after today's cut-off.
  perform public.b2b_standing_save(v_add, jsonb_build_object('frequency', 'weekly',
    'days', jsonb_build_array(extract(isodow from v_t)::int, extract(isodow from v_t + 3)::int), 'window_from', '22:00', 'window_to', '23:00', 'payment', 'cod',
    'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2)))));
  -- Started again now, after today's cut-off.
  perform public.b2b_standing_pause(v_paused, null);
  -- A change that keeps today (it was coming anyway).
  perform public.b2b_standing_save(v_same, jsonb_build_object('frequency', 'weekly', 'days', jsonb_build_array(extract(isodow from v_t)::int),
    'window_from', '22:30', 'window_to', '23:30', 'payment', 'cod', 'lists', jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2)))));
  perform pg_temp.act(null, null);
  if (select skipped from public.standing_order_days where standing_order_id = v_add and on_date = v_t) is distinct from true
     or (select skipped from public.standing_order_days where standing_order_id = v_paused and on_date = v_t) is distinct from true then
    raise exception 'a date past its cut-off that a change brings in is shown as not coming';
  end if;
  if exists (select 1 from public.standing_order_days where standing_order_id = v_same and on_date = v_t) then
    raise exception 'a date that was coming anyway is left as it was';
  end if;
  -- The next run (a missed run's catch-up for today, before the delivery time).
  perform core.run_b2b_jobs(pg_temp.ist(v_t::text || ' 00:01'));
  if exists (select 1 from public.standing_order_days where standing_order_id in (v_add, v_paused) and on_date = v_t and order_id is not null)
     or exists (select 1 from public.orders where standing_order_id in (v_add, v_paused)) then
    raise exception 'no order for a date whose cut-off had passed when it was added';
  end if;
  if not exists (select 1 from public.standing_order_days where standing_order_id = v_same and on_date = v_t and order_id is not null) then
    raise exception 'a date that was coming anyway is still made after a missed run';
  end if;
  -- Next week's same day comes as usual.
  if not core.standing_comes((select s from public.standing_orders s where s.id = v_add), v_t + 7)
     or exists (select 1 from public.standing_order_days where standing_order_id = v_add and on_date = v_t + 7) then
    raise exception 'next week comes as usual';
  end if;
end $$;

rollback;
