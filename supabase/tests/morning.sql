-- Runs after smoke.sql (morning build, 0144). Morning deliveries: the fee by break-even at every
-- threshold (from real costs, the override, unknown costs, 30+ deliveries), the cut-off in India time,
-- the week patterns, the booking rules (first booking 1/3/7/10+, later 10+, up to 60), paying through
-- Cashfree (as dues), skip (moves to the end), switching the pattern, more of an item, an extra day and
-- extra items (and a payment that arrives after its morning closed), the nightly orders (channel
-- morning, payments rows that refund to source), a missing item through the support refund path, the
-- rider's round with the photo at the door, the door that could not be reached, the message before
-- the last delivery, the timed job, the Console functions and who may call what. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900082');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_store uuid;
  v_milk uuid; v_curd uuid; v_bread uuid; v_eggs uuid; v_paneer uuid;
  v_addr uuid; v_far uuid; v_oaddr uuid;
  b jsonb;
  q jsonb;
  r jsonb;
  v_bk uuid; v_bk2 uuid; v_pay uuid;
  v_days date[];
  v_day record;
  v_id uuid;
  v_order uuid;
  v_n integer;
  v_d date;
  v_open date := core.morning_open_from(now());
  v_err text;
  v_item uuid;
  v_ticket uuid;
  v_path text;
  v_before integer;
begin
  if v_admin is null or v_staff is null or v_user is null or v_other is null or v_rider is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ Setup: a dark store of our own and its items
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Morning Dark', 'MRN1', '1 Dawn Street', 24.0, 89.0, 5000, '09:00', '10:00') returning id into v_store;
  -- Only our store takes bookings here (the seed's test store serves all of India).
  update public.morning_settings set store_ids = array[v_store];
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Morning milk', 'morning-test-milk', '500 ml', 2800, 2800, array['https://img.test/m1.jpg']) returning id into v_milk;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Morning curd', 'morning-test-curd', '400 g', 4000, 4000, array['https://img.test/m2.jpg']) returning id into v_curd;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Morning bread', 'morning-test-bread', '400 g', 5000, 5000, array['https://img.test/m3.jpg']) returning id into v_bread;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Morning eggs', 'morning-test-eggs', '6', 4800, 4800, array['https://img.test/m4.jpg']) returning id into v_eggs;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images) values
    (v_cat, 'Morning paneer', 'morning-test-paneer', '200 g', 9000, 9000, array['https://img.test/m5.jpg']) returning id into v_paneer;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_store, x, 40, true from unnest(array[v_milk, v_curd, v_bread, v_eggs, v_paneer]) x;
  -- Costs at 75% of the price: the margin on the list is 25%.
  insert into public.inventory_costs (store_id, product_id, last_unit_cost)
  select v_store, p.id, p.price * 3 / 4 from public.products p where p.id in (v_milk, v_curd, v_bread, v_eggs, v_paneer);
  delete from public.morning_items;
  insert into public.morning_items (product_id, name, sort)
  select id, name, row_number() over (order by name) from public.products where id in (v_milk, v_curd, v_bread, v_eggs, v_paneer);
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng, recipient_name)
  values (v_user, 'Flat 302', 'Sai Residency', 'Dawn', 'TS', '500081', 24.0, 89.001, 'Lakshmi Rao') returning id into v_addr;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, 'Far away', 'Dusk', 'TS', '500081', 25.0, 90.0) returning id into v_far;
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng) values (v_other, 'House 7', 'Road 2', 'Dawn', 'TS', '500081', 24.0, 89.002) returning id into v_oaddr;

  -- ============================================================ 1. Break-even and the fee at every threshold
  b := core.morning_break_even(v_store);
  -- Stop cost ₹20 and 25% of it: ₹25 to cover; 25% margin: ₹100 a morning.
  if (b->>'need')::bigint <> 2500 or (b->>'small_margin')::bigint <> 500 or (b->>'break_even')::bigint <> 10000 or b->>'source' <> 'costs'
     or (b->>'free_from_deliveries')::int <> 30 then
    raise exception 'break-even from costs: %', b;
  end if;
  if core.morning_fee(v_store, 10000, 7) <> 0 then raise exception '₹100 a morning is free'; end if;
  if core.morning_fee(v_store, 9999, 7) <> 500 then raise exception '₹99.99: the small margin only, got %', core.morning_fee(v_store, 9999, 7); end if;
  if core.morning_fee(v_store, 8000, 7) <> 500 then raise exception '₹80 (margin = stop cost): ₹5'; end if;
  if core.morning_fee(v_store, 7999, 7) <> 1000 then raise exception '₹79.99: a gap of 1 paisa + ₹5, rounded up to ₹10, got %', core.morning_fee(v_store, 7999, 7); end if;
  if core.morning_fee(v_store, 4000, 7) <> 1500 then raise exception '₹40: ₹10 gap + ₹5 = ₹15, got %', core.morning_fee(v_store, 4000, 7); end if;
  if core.morning_fee(v_store, 0, 7) <> 2500 then raise exception 'never more than the stop cost plus the margin'; end if;
  if core.morning_fee(v_store, 4000, 29) <> 1500 or core.morning_fee(v_store, 4000, 30) <> 0 or core.morning_fee(v_store, 4000, 60) <> 0 then
    raise exception 'free from 30 deliveries';
  end if;
  if core.morning_fee(v_store, 4000, null) <> 1500 then raise exception 'an add-on day pays its own fee'; end if;
  -- The override (Pricing and margins): ₹120.
  insert into public.pricing_values (key, store_id, value, source) values ('morning.break_even_override', v_store, 12000, 'console');
  b := core.morning_break_even(v_store);
  if (b->>'break_even')::bigint <> 12000 or b->>'source' <> 'override' or core.morning_fee(v_store, 12000, 7) <> 0 or core.morning_fee(v_store, 11999, 7) <> 500 then
    raise exception 'override: % / %', b, core.morning_fee(v_store, 11999, 7);
  end if;
  delete from public.pricing_values where key = 'morning.break_even_override' and store_id = v_store;
  -- No costs known: the setting for unknown costs (20%): ₹125, shown as ₹130.
  delete from public.inventory_costs where store_id = v_store;
  if (core.morning_break_even(v_store)->>'break_even')::bigint <> 13000 or core.morning_break_even(v_store)->>'source' <> 'estimate' then
    raise exception 'unknown costs: %', core.morning_break_even(v_store);
  end if;
  insert into public.inventory_costs (store_id, product_id, last_unit_cost)
  select v_store, p.id, p.price * 3 / 4 from public.products p where p.id in (v_milk, v_curd, v_bread, v_eggs, v_paneer);

  -- ============================================================ 2. The cut-off in India time, the patterns
  if core.morning_open_from('2026-12-03 20:59:59+05:30') <> '2026-12-04' or core.morning_open_from('2026-12-03 21:00:00+05:30') <> '2026-12-05'
     or core.morning_open_from('2026-12-03 23:30:00+00') <> '2026-12-05'   -- 5:00 am on the 4th in India
     or core.morning_open_from('2026-12-03 15:29:59+00') <> '2026-12-04' then
    raise exception 'cut-off in India time';
  end if;
  if core.morning_closes_at('2026-12-07') <> '2026-12-06 21:00:00+05:30'::timestamptz then raise exception 'closes the night before at 9 pm'; end if;
  if core.morning_dates('{1,2,3,4,5}', '2026-12-04', 7) <> array['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']::date[] then
    raise exception 'weekdays: %', core.morning_dates('{1,2,3,4,5}', '2026-12-04', 7);
  end if;
  if core.morning_dates('{1,3,5}', '2026-12-04', 3, array['2026-12-07']::date[]) <> array['2026-12-04', '2026-12-09', '2026-12-11']::date[] then
    raise exception 'Mon Wed Fri leaving out a date';
  end if;

  -- ============================================================ 3. Booking rules
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.morning_offer(v_addr);
  if r->'store'->>'id' <> v_store::text or not (r->>'first_booking')::boolean or r->'choices' <> '[1, 3, 7]'::jsonb or jsonb_array_length(r->'items') <> 5
     or (r->>'break_even')::bigint <> 10000 or (r->>'open_from')::date <> v_open then
    raise exception 'offer: %', r;
  end if;
  if public.morning_offer(v_far)->'store' <> 'null'::jsonb then raise exception 'far away: no store'; end if;
  begin
    perform public.morning_quote(v_far, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 1, '{1}', null);
    raise exception 'expected MORNING_NOT_HERE';
  exception when others then if sqlerrm <> 'MORNING_NOT_HERE' then raise; end if;
  end;
  foreach v_n in array array[2, 5, 9, 61, 0] loop
    begin
      perform public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), v_n, '{1,2,3,4,5,6,7}', null);
      raise exception 'expected BAD_DELIVERIES for %', v_n;
    exception when others then if sqlerrm <> 'BAD_DELIVERIES' then raise; end if;
    end;
  end loop;
  foreach v_n in array array[1, 3, 7, 10, 60] loop
    perform public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), v_n, '{1,2,3,4,5,6,7}', null);
  end loop;
  begin
    perform public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_cat, 'quantity', 1)), 1, '{1}', null);
    raise exception 'expected NOT_A_MORNING_ITEM';
  exception when others then if sqlerrm <> 'NOT_A_MORNING_ITEM' then raise; end if;
  end;
  begin
    perform public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 1, '{1}', v_open - 1);
    raise exception 'expected MORNING_CLOSED';
  exception when others then if sqlerrm <> 'MORNING_CLOSED' then raise; end if;
  end;
  -- The quote: 2 milk, curd, eggs = ₹144 a morning, free; 7 weekdays.
  q := public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_curd, 'quantity', 1),
                                                      jsonb_build_object('product_id', v_eggs, 'quantity', 1)), 7, '{5,1,2,3,4}', null);
  if (q->>'each_morning')::bigint <> 14400 or (q->>'fee_per_morning')::bigint <> 0 or q->>'free_reason' <> 'value' or (q->>'total')::bigint <> 7 * 14400
     or jsonb_array_length(q->'dates') <> 7 or q->'pattern' <> '[1, 2, 3, 4, 5]'::jsonb or q ? 'store_id' then
    raise exception 'quote: %', q;
  end if;
  begin
    perform public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_curd, 'quantity', 1),
                                                          jsonb_build_object('product_id', v_eggs, 'quantity', 1)), 7, '{1,2,3,4,5}', null, 99);
    raise exception 'expected PRICE_CHANGED';
  exception when others then if sqlerrm <> 'PRICE_CHANGED:100800' then raise; end if;
  end;
  r := public.morning_book(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_curd, 'quantity', 1),
                                                     jsonb_build_object('product_id', v_eggs, 'quantity', 1)), 7, '{1,2,3,4,5}', null, 100800);
  v_bk := (r->>'booking_id')::uuid;
  v_pay := (r->>'payment_id')::uuid;
  if (r->>'amount')::bigint <> 100800 or r->>'booking_number' !~ '^MB-[0-9]{4}-[0-9]{4,}$'
     or (select count(*) from public.morning_days where booking_id = v_bk) <> 7
     or (select count(*) from public.morning_day_items where payment_id = v_pay) <> 21
     or (select status from public.morning_bookings where id = v_bk) <> 'pending_payment' then
    raise exception 'booked: %', r;
  end if;
  -- Not paid yet: nothing is made.
  if core.morning_make_orders(v_open) <> 0 then raise exception 'an unpaid booking makes no order'; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 4. Paying (as dues: attempts, confirm once)
  if has_function_privilege('authenticated', 'public.confirm_morning_payment(text, text, bigint, public.payment_method, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.morning_payment_checkout(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.run_morning_jobs()', 'execute')
     or has_function_privilege('anon', 'public.morning_book(uuid, jsonb, integer, smallint[], date, bigint)', 'execute')
     or not has_function_privilege('authenticated', 'public.morning_book(uuid, jsonb, integer, smallint[], date, bigint)', 'execute') then
    raise exception 'grants';
  end if;
  begin
    perform public.morning_payment_checkout(v_pay, v_other);
    raise exception 'expected NOT_FOUND';
  exception when others then if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  perform public.attach_morning_payment(v_pay, 'MORN-test-1', 100800);
  if (public.morning_payment_checkout(v_pay, v_user)->'attempts'->0->>'provider_order_id') <> 'MORN-test-1' then raise exception 'attempt not recorded'; end if;
  -- build pay (0160): another amount is no longer an error (the webhook answered 500 until Cashfree gave
  -- up); it is recorded and refunded in full, and the payment stays open.
  if public.confirm_morning_payment('MORN-test-1', 'cfpay0', 100, 'upi', '{}') <> 'amount_mismatch' then
    raise exception 'expected amount_mismatch';
  end if;
  if not exists (select 1 from public.extra_payments where provider_payment_id = 'cfpay0' and refund_amount = 100)
     or (select status from public.morning_payments where id = v_pay) <> 'created' then
    raise exception 'expected amount_mismatch, refunded';
  end if;
  if public.confirm_morning_payment('MORN-test-1', 'cfpay1', 100800, 'upi', '{}') <> 'captured'
     or public.confirm_morning_payment('MORN-test-1', 'cfpay1', 100800, 'upi', '{}') <> 'captured' then
    raise exception 'confirm once';
  end if;
  if (select status from public.morning_bookings where id = v_bk) <> 'active' or (select paid_at from public.morning_bookings where id = v_bk) is null then
    raise exception 'paid booking is active';
  end if;
  -- From the second booking: 10 or more.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (public.morning_offer(v_addr)->>'first_booking')::boolean then raise exception 'second booking'; end if;
  begin
    perform public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 7, '{1}', null);
    raise exception 'expected BAD_DELIVERIES';
  exception when others then if sqlerrm <> 'BAD_DELIVERIES' then raise; end if;
  end;
  q := public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 30, '{1}', null);
  if (q->>'fee_per_morning')::bigint <> 0 or q->>'free_reason' <> 'loyalty' then raise exception 'loyalty: %', q; end if;
  -- ₹28 a morning: margin ₹7, gap ₹13 + ₹5 = ₹18, rounded up to ₹20.
  q := public.morning_quote(v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 29, '{1}', null);
  if (q->>'fee_per_morning')::bigint <> 2000 or (q->>'total')::bigint <> 29 * (2800 + 2000) then raise exception '29 mornings of milk: %', q; end if;

  -- ============================================================ 5. Skip (moves to the end), switch the pattern
  select array_agg(on_date order by on_date) into v_days from public.morning_days where booking_id = v_bk;
  if v_days[1] < v_open then raise exception 'first morning before the cut-off allows'; end if;
  select * into v_day from public.morning_days where booking_id = v_bk order by on_date offset 1 limit 1;
  r := public.morning_skip(v_day.id);
  v_d := (r->>'moved_to')::date;
  if v_d <= v_days[7] or extract(isodow from v_d) not between 1 and 5
     or (select count(*) from public.morning_days where booking_id = v_bk and status <> 'skipped') <> 7
     or (select moved_from from public.morning_days where booking_id = v_bk and on_date = v_d and status = 'planned') <> v_day.on_date
     or (select count(*) from public.morning_day_items i join public.morning_days d on d.id = i.day_id where d.booking_id = v_bk and d.on_date = v_d) <> 3 then
    raise exception 'skip: moved to %', v_d;
  end if;
  begin
    perform public.morning_skip(v_day.id);
    raise exception 'expected NOT_CHANGEABLE';
  exception when others then if sqlerrm <> 'NOT_CHANGEABLE' then raise; end if;
  end;
  -- After that morning's cut-off: closed.
  select * into v_day from public.morning_days where booking_id = v_bk and status = 'planned' order by on_date limit 1;
  begin
    perform core.morning_skip(v_day.id, core.morning_closes_at(v_day.on_date) + interval '1 second');
    raise exception 'expected MORNING_CLOSED';
  exception when others then if sqlerrm <> 'MORNING_CLOSED' then raise; end if;
  end;
  -- Someone else's morning: not found.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.morning_skip(v_day.id);
    raise exception 'expected NOT_FOUND';
  exception when others then if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  -- Every day: the 7 deliveries stay 7, the dates change, from the first open morning.
  r := public.morning_switch_pattern(v_bk, '{1,2,3,4,5,6,7}');
  select array_agg(on_date order by on_date) into v_days from public.morning_days where booking_id = v_bk and status = 'planned';
  if cardinality(v_days) <> 7 or v_days[1] <> v_open or v_days[7] <> v_open + 6 or (select pattern from public.morning_bookings where id = v_bk) <> '{1,2,3,4,5,6,7}' then
    raise exception 'switch pattern: %', v_days;
  end if;

  -- ============================================================ 6. More of an item, extra items, an extra day
  r := public.morning_change(v_bk, 'increase', jsonb_build_object('product_id', v_milk, 'quantity', 1));
  if (r->>'amount')::bigint <> 2800 * 7 or (r->>'days')::int <> 7 then raise exception 'increase: %', r; end if;
  v_pay := (r->>'payment_id')::uuid;
  perform public.attach_morning_payment(v_pay, 'MORN-test-2', 2800 * 7);
  perform public.confirm_morning_payment('MORN-test-2', 'cfpay2', 2800 * 7, 'upi', null);
  if (select quantity from public.morning_booking_items where booking_id = v_bk and product_id = v_milk) <> 3
     or (select count(*) from public.morning_day_items where payment_id = v_pay) <> 7 then
    raise exception 'increase applied';
  end if;
  -- No decrease: a quantity below 1 is refused.
  begin
    perform public.morning_change(v_bk, 'increase', jsonb_build_object('product_id', v_milk, 'quantity', -1));
    raise exception 'expected INVALID_QUANTITY';
  exception when others then if sqlerrm <> 'INVALID_QUANTITY' then raise; end if;
  end;
  -- Extra items on the first morning (bread, at today's price).
  select * into v_day from public.morning_days where booking_id = v_bk and status = 'planned' order by on_date limit 1;
  r := public.morning_change(v_bk, 'extra_items', jsonb_build_object('day_id', v_day.id, 'items', jsonb_build_array(jsonb_build_object('product_id', v_bread, 'quantity', 1))));
  if (r->>'amount')::bigint <> 5000 then raise exception 'extra items: %', r; end if;
  perform public.attach_morning_payment((r->>'payment_id')::uuid, 'MORN-test-3', 5000);
  perform public.confirm_morning_payment('MORN-test-3', 'cfpay3', 5000, 'card', null);
  if not exists (select 1 from public.morning_day_items where day_id = v_day.id and product_id = v_bread) then raise exception 'extra items applied'; end if;
  -- An extra day: no fee, the booking has free delivery.
  v_d := (select max(on_date) from public.morning_days where booking_id = v_bk) + 3;
  r := public.morning_change(v_bk, 'extra_day', jsonb_build_object('on_date', v_d));
  if (r->>'fee')::bigint <> 0 or (r->>'amount')::bigint <> 2800 * 3 + 4000 + 4800 then raise exception 'extra day: %', r; end if;
  perform public.attach_morning_payment((r->>'payment_id')::uuid, 'MORN-test-4', (r->>'amount')::bigint);
  perform public.confirm_morning_payment('MORN-test-4', 'cfpay4', (r->>'amount')::bigint, 'upi', null);
  if (select kind from public.morning_days where booking_id = v_bk and on_date = v_d) <> 'extra' then raise exception 'extra day applied'; end if;
  begin
    perform public.morning_change(v_bk, 'extra_day', jsonb_build_object('on_date', v_d));
    raise exception 'expected BAD_DAY';
  exception when others then if sqlerrm <> 'BAD_DAY' then raise; end if;
  end;
  -- Paid after its morning closed: the items go on the next open morning.
  r := public.morning_change(v_bk, 'extra_items', jsonb_build_object('day_id', v_day.id, 'items', jsonb_build_array(jsonb_build_object('product_id', v_paneer, 'quantity', 1))));
  update public.morning_payments set status = 'captured', paid_at = now() where id = (r->>'payment_id')::uuid;
  perform core.morning_apply((r->>'payment_id')::uuid, core.morning_closes_at(v_day.on_date) + interval '1 minute');
  if exists (select 1 from public.morning_day_items where day_id = v_day.id and product_id = v_paneer)
     or not exists (select 1 from public.morning_day_items i join public.morning_days d on d.id = i.day_id
                     where d.booking_id = v_bk and d.on_date = v_day.on_date + 1 and i.product_id = v_paneer)
     or (select applied_note from public.morning_payments where id = (r->>'payment_id')::uuid) is null then
    raise exception 'late extra items should move to the next open morning';
  end if;

  -- A second customer: 3 mornings of curd (₹40 a morning, a ₹15 fee), and an extra day pays its own fee.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  r := public.morning_book(v_oaddr, jsonb_build_array(jsonb_build_object('product_id', v_curd, 'quantity', 1)), 3, '{1,2,3,4,5,6,7}', null, null);
  v_bk2 := (r->>'booking_id')::uuid;
  if (r->>'amount')::bigint <> 3 * (4000 + 1500) then raise exception 'small booking pays the fee: %', r; end if;
  perform public.attach_morning_payment((r->>'payment_id')::uuid, 'MORN-test-5', (r->>'amount')::bigint);
  perform public.confirm_morning_payment('MORN-test-5', 'cfpay5', (r->>'amount')::bigint, 'netbanking', null);
  r := public.morning_change(v_bk2, 'extra_day', jsonb_build_object('on_date', v_open + 10));
  if (r->>'fee')::bigint <> 1500 or (r->>'amount')::bigint <> 5500 then raise exception 'extra day pays its own fee: %', r; end if;
  -- A booking paid after its first morning closed starts from the first open morning.
  r := public.morning_book(v_oaddr, jsonb_build_array(jsonb_build_object('product_id', v_curd, 'quantity', 1)), 10, '{1,2,3,4,5,6,7}', null, null);
  update public.morning_payments set status = 'captured', paid_at = now() where id = (r->>'payment_id')::uuid;
  perform core.morning_apply((r->>'payment_id')::uuid, core.morning_closes_at(v_open) + interval '1 minute');
  if (select min(on_date) from public.morning_days where booking_id = (r->>'booking_id')::uuid) <> v_open + 1
     or (select count(*) from public.morning_days where booking_id = (r->>'booking_id')::uuid) <> 10 then
    raise exception 'late booking payment: from the first open morning';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 7. The nightly orders
  v_before := (select reserved from public.inventory where store_id = v_store and product_id = v_milk);
  v_n := core.morning_make_orders(v_open);
  if v_n <> 2 then raise exception 'two bookings on the first open morning, made %', v_n; end if;
  if core.morning_make_orders(v_open) <> 0 then raise exception 'made once'; end if;
  select order_id into v_order from public.morning_days where booking_id = v_bk and on_date = v_open;
  -- 3 milk, curd, eggs, bread: ₹222, free delivery.
  if (select (channel, status::text, subtotal, delivery_fee, total, user_id, store_id) from public.orders where id = v_order)
     is distinct from ('morning'::text, 'accepted'::text, 22200::bigint, 0::bigint, 22200::bigint, v_user, v_store) then
    raise exception 'morning order: %', (select to_jsonb(o) from public.orders o where id = v_order);
  end if;
  if (select slot_start from public.orders where id = v_order) <> (v_open::timestamp + time '05:30') at time zone 'Asia/Kolkata'
     or (select promised_at from public.orders where id = v_order) <> (v_open::timestamp + time '07:00') at time zone 'Asia/Kolkata' then
    raise exception 'the window is the slot (India time)';
  end if;
  -- Its payments: the booking's share and the increase's and the bread's, all Cashfree and captured.
  if (select sum(amount) from public.payments where order_id = v_order) <> 22200
     or exists (select 1 from public.payments where order_id = v_order and (provider <> 'cashfree' or status <> 'captured' or provider_payment_id is null))
     or (select count(*) from public.payments where order_id = v_order) <> 3
     or (select amount from public.payments where order_id = v_order and provider_order_id = 'MORN-test-1') <> 2 * 2800 + 4000 + 4800 then
    raise exception 'payments of a morning order: %', (select jsonb_agg(to_jsonb(p)) from public.payments p where order_id = v_order);
  end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_before + 3 then
    raise exception 'stock held for the morning';
  end if;
  if (select status from public.morning_days where order_id = v_order) <> 'made' or (select bag from public.morning_days where order_id = v_order) is null then
    raise exception 'the day is made, with its bag';
  end if;
  -- The other customer's order carries its fee.
  if (select o.delivery_fee from public.orders o join public.morning_days d on d.order_id = o.id where d.booking_id = v_bk2 and d.on_date = v_open) <> 1500 then
    raise exception 'fee on the order';
  end if;
  -- The customer cannot cancel it (paid upfront).
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.cancel_order(v_order, v_user, 'changed my mind', true);
    raise exception 'expected a refusal';
  exception when others then if sqlerrm not in ('ORDER_CANNOT_BE_CANCELLED', 'ORDER_NOT_CANCELLABLE') then raise; end if;
  end;
  r := public.morning_my_bookings();
  if jsonb_array_length(r->'bookings') <> 1 or (r->'bookings'->0->'days'->0->>'order_id')::uuid is distinct from v_order then
    raise exception 'my bookings: %', r;
  end if;

  -- ============================================================ 8. The pick list and a missing item (the store's short pick, rv-money 0145)
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.staff_morning_pick_list(v_open, v_store);
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  r := public.staff_morning_pick_list(v_open, v_store);
  if not (r->>'made')::boolean or (r->>'doors')::int <> 2 or jsonb_array_length(r->'rounds') <> 1
     or (select (t->>'to_pack')::int from jsonb_array_elements(r->'totals') t where t->>'product_id' = v_curd::text) <> 2 then
    raise exception 'pick list: %', r;
  end if;
  r := public.admin_morning_view(v_store);
  if (r->'stats'->>'active')::int <> 3 or jsonb_array_length(r->'bookings') <> 3 or r->'bookings'->0->>'phone' is not null then
    raise exception 'staff view: %', r->'stats';
  end if;
  select id into v_item from public.order_items where order_id = v_order and product_id = v_curd;
  r := public.staff_morning_missing(v_item, 1);
  -- rv-money (0145): the store's short pick: the line comes down and the difference goes back to source.
  if (r->>'amount')::bigint <> 4000 or (select quantity from public.order_items where id = v_item) <> 0
     or (select total from public.orders where id = v_order) <> 22200 - 4000
     or (select destination from public.order_adjustments where order_id = v_order and kind = 'short_pick') <> 'original'
     or not exists (select 1 from public.refunds f join public.payments p on p.id = f.payment_id where p.order_id = v_order and f.amount = 4000 and p.provider_order_id = 'MORN-test-1') then
    raise exception 'missing item at packing: %', r;
  end if;
  begin
    perform public.staff_morning_missing(v_item, 1);
    raise exception 'expected ITEM_ALREADY_REFUNDED';
  exception when others then if sqlerrm <> 'ITEM_ALREADY_REFUNDED' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if jsonb_array_length(public.morning_my_bookings()->'bookings'->0->'days'->0->'refunds') <> 1 then raise exception 'the customer sees the refund'; end if;

  -- ============================================================ 9. The rider's round: take, start, a photo at each door
  -- Make the first open morning "today" for this part.
  update public.morning_days set on_date = core.ist_today() where on_date = v_open and order_id is not null;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  r := public.rider_morning_rounds();
  if jsonb_array_length(r->'rounds') <> 1 or (r->'rounds'->0->>'free')::int <> 2 or jsonb_array_length(r->'doors') <> 0 then
    raise exception 'rounds: %', r;
  end if;
  if public.rider_take_morning_round(v_store, core.ist_today(), 1) <> 2 then raise exception 'take the round'; end if;
  if public.rider_start_morning_round(v_store, core.ist_today(), 1) <> 2 then raise exception 'start the round'; end if;
  if (select status from public.orders where id = v_order) <> 'out_for_delivery' then raise exception 'on its way'; end if;
  r := public.rider_morning_rounds();
  if jsonb_array_length(r->'doors') <> 2 or r->'doors'->0->'address'->>'line1' is null then raise exception 'my doors: %', r; end if;
  begin
    perform public.rider_morning_door(v_order, 'someone-else/1.jpg');
    raise exception 'expected PHOTO_REQUIRED';
  exception when others then if sqlerrm <> 'PHOTO_REQUIRED' then raise; end if;
  end;
  v_before := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);
  v_path := v_order::text || '/door.jpg';
  r := public.rider_morning_door(v_order, v_path);
  if not (r->>'delivered')::boolean or (select status from public.orders where id = v_order) <> 'delivered'
     or (select (status, photo_path) from public.morning_days where order_id = v_order) is distinct from ('delivered'::text, v_path)
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_before - 3 then
    raise exception 'door done: %', r;
  end if;
  -- Rider pay as for other drops: the order's line on the rider's tab.
  if not exists (select 1 from public.rider_tab_lines where order_id = v_order and rider_id = v_rider) then
    raise exception 'rider pay for the door';
  end if;
  -- The other door could not be reached: an urgent ticket for support.
  select order_id into v_id from public.morning_days where booking_id = v_bk2 and order_id is not null;
  r := public.rider_morning_cant_reach(v_id, 'Gate locked');
  if (select status from public.morning_days where order_id = v_id) <> 'not_reached'
     or (select category from public.support_tickets where id = (r->>'ticket_id')::uuid) <> 'delivery_not_reached' then
    raise exception 'cannot reach: %', r;
  end if;
  -- Customers cannot take rounds.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rider_morning_rounds();
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 10. The message before the last delivery, the timed job
  v_d := (select max(on_date) from public.morning_days where booking_id = v_bk and status <> 'skipped');
  if core.morning_end_messages(v_d - 3) <> 0 then raise exception 'not three days before'; end if;
  v_n := core.morning_end_messages(v_d - 2);
  if v_n < 1 or (select end_message_at from public.morning_bookings where id = v_bk) is null then raise exception 'two days before'; end if;
  if core.morning_end_messages(v_d - 2) <> 0 then raise exception 'sent once'; end if;
  -- At 9:10 pm the night before, the job makes the next morning (a planned day of the first booking).
  v_d := (select min(on_date) from public.morning_days where booking_id = v_bk and status = 'planned');
  r := core.run_morning_jobs(((v_d - 1)::timestamp + time '21:10') at time zone 'Asia/Kolkata');
  if (r->>'made')::int < 1 or (select status from public.morning_days where booking_id = v_bk and on_date = v_d and status <> 'skipped') <> 'made' then
    raise exception 'job: %', r;
  end if;
  -- Before 9:05 pm it makes nothing for tomorrow.
  v_d := (select min(on_date) from public.morning_days where booking_id = v_bk and status = 'planned');
  r := core.run_morning_jobs(((v_d - 1)::timestamp + time '21:00') at time zone 'Asia/Kolkata');
  if (select status from public.morning_days where booking_id = v_bk and on_date = v_d and status <> 'skipped') <> 'planned' then
    raise exception 'made before its time';
  end if;
  -- Unpaid for a day: expired.
  if (select count(*) from public.morning_bookings where user_id = v_other and status = 'pending_payment') <> 0 then
    raise exception 'setup: no pending booking expected';
  end if;
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, created_at)
  values ('MB-TEST-OLD', v_other, v_store, '{}', '{1}', 1, false, 100, 100, 0, 100, now() - interval '2 days') returning id into v_id;
  perform core.run_morning_jobs(now());
  if (select status from public.morning_bookings where id = v_id) <> 'expired' then raise exception 'unpaid booking expires'; end if;

  -- ============================================================ 11. The Console: settings, items, who may see
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_set_morning_settings('{"cutoff": "22:00"}');
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_set_morning_settings('{"cutoff": "06:00"}');
    raise exception 'expected BAD_SETTINGS';
  exception when others then if sqlerrm <> 'BAD_SETTINGS' then raise; end if;
  end;
  r := public.admin_set_morning_settings('{"window_from": "05:00", "end_message_on": false}');
  if r->>'window_from' <> '05:00' or (r->>'end_message_on')::boolean then raise exception 'settings: %', r; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'morning_deliveries' and admin_id = v_admin and after ? 'window_from') then
    raise exception 'settings change logged under the admin';
  end if;
  perform public.admin_morning_set_item(v_paneer, false);
  if exists (select 1 from public.morning_items where product_id = v_paneer)
     or not exists (select 1 from public.admin_settings_log where setting = 'morning_items' and before->>'name' = 'Morning paneer') then
    raise exception 'item removed and logged';
  end if;
  -- Removing keeps it on bookings already paid.
  if not exists (select 1 from public.morning_day_items where product_id = v_paneer) then raise exception 'kept on paid bookings'; end if;
  perform public.admin_morning_set_item(v_paneer, true);
  r := public.admin_morning_view(null);
  if (r->>'admin')::boolean is not true or not exists (select 1 from jsonb_array_elements(r->'bookings') x where x->>'phone' is not null) then
    raise exception 'admin view: %', r->'stats';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_morning_view(null);
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
