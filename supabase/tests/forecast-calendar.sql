-- forecast build (0188; next-level review points 147 and 144).
-- 1. Settings: the forecast's calendar (month start, festivals, how much history learning needs), admins only,
--    in the settings log; bad values refused.
-- 2. Point 147, month start with the Settings value (a location with less than 3 months): days 1 to 5 of the month
--    forecast +30%, the history's month starts taken out before the fit, so a store that sells 30% more on the
--    1st to the 5th is forecast exactly (the method without the calendar is not); the method's new name.
-- 3. Learned month start (3 months of history): the item's own factor, or its location's for an item that sold
--    on few days.
-- 4. Festivals: the festival's own items (matched by its words), the 3 days before its day, +50% from Settings;
--    learned from last year's same festival once the location has a year of orders (the item's own, or the
--    festival's items together).
-- 5. Stored: the nightly refresh keeps the method, the month factor and the boosted days; the report shows them.
-- 6. Point 144: the "what to buy" list counts the morning deliveries booked and paid for, not made into orders
--    yet, at this store (beyond the usual morning orders), with the forecast Off and On; the shortfall before
--    the supplier can deliver; "Needs you today" shows the early "falling short" line with the item, the store
--    and the shortfall, opening the list; without the bookings there is no line. Nothing is ordered or changed.
-- 7. Grants.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else '{"role":"authenticated"}' end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- Noon of a day, India time.
create function pg_temp.at_ist(p_day date, p_hour integer default 12) returns timestamptz language sql immutable as $$
  select (p_day + make_time(p_hour, 0, 0))::timestamp at time zone 'Asia/Kolkata';
$$;

-- A delivered order of one line on a day.
create function pg_temp.sale(p_store uuid, p_user uuid, p_day date, p_product uuid, p_qty integer, p_channel text default 'ten_min') returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at, channel)
  values (p_user, p_store, jsonb_build_object('pincode', '560001', 'city', 'Test'), 'delivered', 'cod', p_qty * 1000, p_qty * 1000,
          pg_temp.at_ist(p_day), pg_temp.at_ist(p_day) + interval '20 minutes', p_channel)
  returning id into v;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v, p_product, 'Forecast calendar test item', '1 pc', p_qty, 1000, 1000, p_qty * 1000);
  return v;
end;
$$;

create temp table fx (k text primary key, id uuid);

-- ============================================================ 1. Settings
do $$
declare
  v_admin uuid;
  v_staff uuid;
  v jsonb;
begin
  insert into auth.users (phone) values ('919999918801') returning id into v_admin;
  update public.profiles set role = 'admin', full_name = 'Forecast Admin' where id = v_admin;
  insert into auth.users (phone) values ('919999918802') returning id into v_staff;
  update public.profiles set role = 'store_staff', full_name = 'Forecast Staff' where id = v_staff;
  insert into fx values ('admin', v_admin), ('staff', v_staff);

  perform pg_temp.act(v_admin);
  v := public.admin_forecast_settings();
  if (v->>'month_start_days')::int <> 5 or (v->>'month_start_pct')::numeric <> 30 or (v->>'festival_days')::int <> 3 or (v->>'festival_pct')::numeric <> 50
     or (v->>'learn_month_days')::int <> 90 or (v->>'learn_festival_days')::int <> 365 then
    raise exception 'starting settings: %', v;
  end if;
  v := public.admin_set_forecast_settings('{"month_start_pct": 25, "festival_days": 4}');
  if (v->>'month_start_pct')::numeric <> 25 or (v->>'festival_days')::int <> 4 or v->>'updated_by_name' <> 'Forecast Admin' then raise exception 'saved: %', v; end if;
  if not exists (select 1 from public.admin_settings_log l where l.setting = 'forecast' and l.admin_id = v_admin) then
    raise exception 'the change is not in the settings log';
  end if;
  begin
    perform public.admin_set_forecast_settings('{"month_start_days": 40}');
    raise exception 'a month start of 40 days must be refused';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  begin
    perform public.admin_set_forecast_settings('{"festival_pct": "lots"}');
    raise exception 'a word must be refused';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  perform public.admin_set_forecast_settings('{"month_start_pct": 30, "festival_days": 3}');
  perform pg_temp.act(v_staff);
  begin
    perform public.admin_forecast_settings();
    raise exception 'staff must be refused';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform pg_temp.act(null);
  raise notice 'forecast settings OK';
end $$;

-- ============================================================ 2-5. Point 147
do $$
declare
  v_admin uuid := (select id from fx where k = 'admin');
  v_user uuid;
  v_cat uuid;
  -- The last day of last month: the forecast's next 14 days are the 1st to the 14th of this month.
  v_a date := (date_trunc('month', (now() at time zone 'Asia/Kolkata')::date) - interval '1 day')::date;
  sb uuid; sc uuid; sd uuid;
  pb1 uuid; pb2 uuid; pc1 uuid; pc2 uuid; pd1 uuid; pd2 uuid;
  v_fest uuid; v_fest2 uuid;
  d date;
  i integer;
  r record;
  v_exp numeric[];
  v jsonb;
begin
  insert into auth.users (phone) values ('919999918803') returning id into v_user;
  insert into public.categories (name, slug) values ('Forecast calendar test', 'fcm-test-shelf') returning id into v_cat;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Month Store', 'FCB1', 'Test road', 12.97, 77.6, 'dark_store') returning id into sb;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Learned Store', 'FCC1', 'Test road', 12.98, 77.6, 'dark_store') returning id into sc;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Festival Store', 'FCD1', 'Test road', 12.99, 77.6, 'godown') returning id into sd;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qwmonth One', 'fcm-qwmonth-one', '1 pc', 1000, 1000) returning id into pb1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Zqfest Ladoo', 'fcm-zqfest-ladoo', '1 pc', 1000, 1000) returning id into pb2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qwlearn One', 'fcm-qwlearn-one', '1 pc', 1000, 1000) returning id into pc1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qwlearn Thin', 'fcm-qwlearn-thin', '1 pc', 1000, 1000) returning id into pc2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qxsweet Barfi', 'fcm-qxsweet-barfi', '1 pc', 1000, 1000) returning id into pd1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qxsweet Halwa', 'fcm-qxsweet-halwa', '1 pc', 1000, 1000) returning id into pd2;
  -- A festival 12 days on (its boosted days: the 9th to the 11th), whose own item is the ladoo; a second one with last
  -- year's day in the calendar, whose items are the barfi and the halwa.
  insert into public.festivals (slug, name) values ('fcm-test-fest', 'Fcm Test Festival') returning id into v_fest;
  insert into public.festival_dates (festival_id, day) values (v_fest, v_a + 12);
  insert into public.festival_items (festival_id, label, words, quantity, unit) values (v_fest, 'Zqfest sweets', array['zqfest'], 1, 'piece');
  insert into public.festivals (slug, name) values ('fcm-test-fest-2', 'Fcm Second Festival') returning id into v_fest2;
  insert into public.festival_dates (festival_id, day) values (v_fest2, v_a + 12), (v_fest2, v_a + 12 - 364);
  insert into public.festival_items (festival_id, label, words, quantity, unit) values (v_fest2, 'Qxsweet sweets', array['qxsweet'], 1, 'piece');

  -- ---- 2. Store B (70 days: less than 3 months): sells 13 on the 1st to the 5th, 10 on other days.
  for i in 0 .. 69 loop
    d := v_a - i;
    perform pg_temp.sale(sb, v_user, d, pb1, case when extract(day from d) <= 5 then 13 else 10 end);
    perform pg_temp.sale(sb, v_user, d, pb2, case when extract(day from d) <= 5 then 13 else 10 end);
  end loop;
  select * into r from public.report_demand_forecast_core(sb, pb1, null, null, v_a) c;
  v_exp := array(select case when g <= 5 then 13.00 else 10.00 end from generate_series(1, 14) g order by g);
  if r.forecast <> v_exp or r.wape <> 0 or r.method <> 'ses_dow_cal_v2' or r.month_factor <> 1.3 or r.month_basis <> 'settings' or r.level <> 10 then
    raise exception 'month start from Settings: %', to_jsonb(r);
  end if;
  if r.calendar->'month'->'days' <> (select jsonb_agg(v_a + g order by g) from generate_series(1, 5) g) or r.calendar->'festivals' <> '[]'::jsonb then
    raise exception 'month start days in the calendar: %', r.calendar;
  end if;
  -- The same history without the calendar (0 %): 0059's method misses the 1st to the 5th.
  update public.forecast_settings set month_start_pct = 0;
  select * into r from public.report_demand_forecast_core(sb, pb1, null, null, v_a) c;
  if r.wape = 0 or r.forecast[1] = 13 or r.month_factor <> 1 or r.calendar->'month'->'days' <> '[]'::jsonb then
    raise exception 'without the calendar the month start should be missed: %', to_jsonb(r);
  end if;
  update public.forecast_settings set month_start_pct = 30;

  -- ---- 4a. The festival's own item, from Settings (no earlier day of it): +50% on the 3 days before, times the month start.
  select * into r from public.report_demand_forecast_core(sb, pb2, null, null, v_a) c;
  v_exp := array(select case when g <= 5 then 13.00 when g between 9 and 11 then 15.00 else 10.00 end from generate_series(1, 14) g order by g);
  if r.forecast <> v_exp or jsonb_array_length(r.calendar->'festivals') <> 3
     or exists (select 1 from jsonb_array_elements(r.calendar->'festivals') e where e->>'festival' <> 'Fcm Test Festival' or (e->>'factor')::numeric <> 1.5 or e->>'basis' <> 'settings') then
    raise exception 'festival from Settings: %', to_jsonb(r);
  end if;
  -- Not the festival's item: no festival days.
  if (select count(*) from core.forecast_festival_days(sb, pb1, v_a - 69, v_a + 14) x) <> 0 then raise exception 'a festival boost for an item that is not the festival''s'; end if;
  if core.forecast_boosts(r.calendar) <> '["month start", "Fcm Test Festival"]'::jsonb then raise exception 'boosts in words: %', core.forecast_boosts(r.calendar); end if;

  -- ---- 3. Store C (120 days): its item sells 15 on the 1st to the 5th, 10 on other days: learned, +50%; a thin item
  --         (sold on 20 days) takes the store's.
  for i in 0 .. 119 loop
    d := v_a - i;
    perform pg_temp.sale(sc, v_user, d, pc1, case when extract(day from d) <= 5 then 15 else 10 end);
    if i % 6 = 0 then perform pg_temp.sale(sc, v_user, d, pc2, 4); end if;
  end loop;
  select * into r from public.report_demand_forecast_core(sc, pc1, null, null, v_a) c;
  v_exp := array(select case when g <= 5 then 15.00 else 10.00 end from generate_series(1, 14) g order by g);
  if r.month_basis <> 'item' or r.month_factor <> 1.5 or r.forecast <> v_exp or r.wape <> 0 then
    raise exception 'learned month start: %', to_jsonb(r);
  end if;
  select * into r from public.report_demand_forecast_core(sc, pc2, null, null, v_a) c;
  if r.month_basis <> 'store' or r.month_factor <> (select f.factor from core.forecast_month_factors(sc, null, v_a) f where f.product_id is null) then
    raise exception 'thin item takes the store''s month start: %', to_jsonb(r);
  end if;
  -- With Console 2's lists leaving out every order, there is nothing to learn from or forecast.
  if exists (select 1 from core.forecast_month_factors(sc, null, v_a, null, '{}')) or exists (select 1 from public.report_demand_forecast_core(sc, null, null, '{}', v_a)) then
    raise exception 'lists not honoured';
  end if;

  -- ---- 4b. Learned festival (store D, a godown with over a year of orders): last year the barfi sold 20 a day on the 3
  --          days before the festival against 10 a day in the 28 before them: x2; the halwa, with little of its own, takes
  --          the festival's items together. Month start off here (0 %, not learned) to see the festival alone.
  update public.forecast_settings set month_start_pct = 0, learn_month_days = 730;
  perform pg_temp.sale(sd, v_user, v_a + 12 - 400, pd1, 1);
  for i in 1 .. 31 loop
    d := v_a + 12 - 364 - i;
    perform pg_temp.sale(sd, v_user, d, pd1, case when i <= 3 then 20 else 10 end);
    if i in (2, 20) then perform pg_temp.sale(sd, v_user, d, pd2, 1); end if;
  end loop;
  for i in 0 .. 69 loop
    perform pg_temp.sale(sd, v_user, v_a - i, pd1, 10);
    perform pg_temp.sale(sd, v_user, v_a - i, pd2, 2);
  end loop;
  select * into r from public.report_demand_forecast_core(sd, pd1, null, null, v_a) c;
  v_exp := array(select case when g between 9 and 11 then 20.00 else 10.00 end from generate_series(1, 14) g order by g);
  if r.forecast <> v_exp or exists (select 1 from jsonb_array_elements(r.calendar->'festivals') e where e->>'basis' <> 'item' or (e->>'factor')::numeric <> 2) then
    raise exception 'learned festival: %', to_jsonb(r);
  end if;
  if exists (select 1 from core.forecast_festival_days(sd, pd2, v_a + 9, v_a + 11) x where x.basis <> 'store' or x.factor <= 1) then
    raise exception 'the halwa takes the festival''s items together: %', (select jsonb_agg(to_jsonb(x)) from core.forecast_festival_days(sd, pd2, v_a + 9, v_a + 11) x);
  end if;
  -- Without last year's orders (a location with less than a year) the Settings value stays.
  if exists (select 1 from core.forecast_festival_days(sb, pb2, v_a + 9, v_a + 11) x where x.basis <> 'settings') then raise exception 'store B cannot learn festivals'; end if;
  update public.forecast_settings set month_start_pct = 30, learn_month_days = 90;

  -- ---- 5. Stored by the refresh (the feature not off), with the method and its calendar; the report shows them.
  update public.ai_features set mode = 'admins_only' where key = 'demand_forecast';
  perform public.refresh_demand_forecasts(sb);
  if (select count(*) from public.demand_forecasts f where f.store_id = sb and f.method = 'ses_dow_cal_v2' and f.month_basis = 'settings' and f.month_factor = 1.3) <> 2 then
    raise exception 'stored forecasts: %', (select jsonb_agg(to_jsonb(f) - 'forecast' - 'dow_index') from public.demand_forecasts f where f.store_id = sb);
  end if;
  perform pg_temp.act(v_admin);
  v := public.admin_demand_forecast(sb, pb2);
  if v->>'method' <> 'ses_dow_cal_v2' or v->'item'->>'method' <> 'ses_dow_cal_v2' or (v->'item'->>'month_factor')::numeric <> 1.3
     or v->'item'->'calendar'->'month' is null or (v->'settings'->>'festival_pct')::numeric <> 50
     or jsonb_typeof((select x->'boosts' from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = pb2)) <> 'array' then
    raise exception 'forecast report: %', left(v::text, 800);
  end if;
  -- Worked out live with Console 2's lists, the same method.
  v := public.report_demand_forecast_report_core(sb, pb1, '{}'::uuid[], null, true);
  if not (v->>'live')::boolean or v->'item'->>'method' <> 'ses_dow_cal_v2' then raise exception 'live report: %', left(v::text, 400); end if;
  perform pg_temp.act(null);
  update public.ai_features set mode = 'off' where key = 'demand_forecast';
  raise notice 'forecast month start and festivals OK';
end $$;

-- ============================================================ 6. Point 144
do $$
declare
  v_admin uuid := (select id from fx where k = 'admin');
  v_user uuid;
  v_cat uuid := (select id from public.categories where slug = 'fcm-test-shelf');
  v_today date := core.ist_today();
  se uuid; sq uuid; sb uuid := (select id from public.stores where code = 'FCB1');
  pe uuid;
  v_sup uuid;
  v_b1 uuid; v_b2 uuid; v_b3 uuid; v_b4 uuid;
  v_day uuid;
  v_pos integer := (select count(*) from public.purchase_orders);
  v_recs integer := (select count(*) from public.ai_recommendations);
  i integer;
  r record;
  l jsonb;
begin
  insert into auth.users (phone) values ('919999918804') returning id into v_user;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Booked Store', 'FCE1', 'Test road', 13.01, 77.6, 'dark_store') returning id into se;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Quiet Store', 'FCQ1', 'Test road', 13.02, 77.6, 'dark_store') returning id into sq;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Fcm Qwmilk', 'fcm-qwmilk', '500 ml', 3000, 3000) returning id into pe;
  insert into public.inventory (store_id, product_id, quantity, listed) values (se, pe, 10, true), (sq, pe, 500, true);
  insert into public.suppliers (name, lead_time_days) values ('Fcm Dairy', 2) returning id into v_sup;
  insert into public.supplier_products (supplier_id, product_id, case_size, min_order_qty, last_price, is_preferred) values (v_sup, pe, 1, 1, 2000, true);
  -- Sells 5 a day over the last 28 days (both stores).
  for i in 1 .. 28 loop
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at)
    values (se, pe, 'sale', -5, 10, now() - make_interval(days => i)), (sq, pe, 'sale', -5, 500, now() - make_interval(days => i));
  end loop;

  -- Without bookings: 5 a day x 2 days' lead = 10, and 10 in stock: not short.
  select * into r from public.report_admin_reorder_suggestions_core(se) s where s.product_id = pe;
  if r.booked <> 0 or r.short_by <> 0 or r.suggested <> 55 - 10 or r.basis <> 'average' then raise exception 'before the bookings: %', to_jsonb(r); end if;

  -- Booked and paid: 20 a morning, tomorrow to 5 days on. Not counted: a booking not paid, a morning already made into an
  -- order (its stock is held), a skipped morning, another store's booking.
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, status)
  values ('MB-FCM-1', v_user, se, '{}', '{1,2,3,4,5,6,7}', 5, true, 60000, 300000, 0, 300000, 'active') returning id into v_b1;
  for i in 1 .. 5 loop
    insert into public.morning_days (booking_id, on_date) values (v_b1, v_today + i) returning id into v_day;
    insert into public.morning_day_items (day_id, product_id, quantity, unit_price) values (v_day, pe, 20, 3000);
  end loop;
  insert into public.morning_days (booking_id, on_date, status) values (v_b1, v_today + 6, 'skipped') returning id into v_day;
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price) values (v_day, pe, 20, 3000);
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, status)
  values ('MB-FCM-2', v_user, se, '{}', '{1,2,3,4,5,6,7}', 1, false, 60000, 60000, 0, 60000, 'pending_payment') returning id into v_b2;
  insert into public.morning_days (booking_id, on_date) values (v_b2, v_today + 1) returning id into v_day;
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price) values (v_day, pe, 20, 3000);
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, status)
  values ('MB-FCM-3', v_user, se, '{}', '{1,2,3,4,5,6,7}', 1, false, 60000, 60000, 0, 60000, 'active') returning id into v_b3;
  insert into public.morning_days (booking_id, on_date, status) values (v_b3, v_today + 1, 'made') returning id into v_day;
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price) values (v_day, pe, 20, 3000);
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, status)
  values ('MB-FCM-4', v_user, sb, '{}', '{1,2,3,4,5,6,7}', 1, false, 60000, 60000, 0, 60000, 'active') returning id into v_b4;
  insert into public.morning_days (booking_id, on_date) values (v_b4, v_today + 1) returning id into v_day;
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price) values (v_day, pe, 20, 3000);

  -- Forecast Off (the 28-day average): 100 booked within lead 2 + cover 7; 40 of them within the lead time.
  -- Need: 5 x (2 + 7 + 2) + 100 - 10 = 145. Short before the supplier can deliver: 10 + 40 - 10 = 40.
  select * into r from public.report_admin_reorder_suggestions_core(se) s where s.product_id = pe;
  if r.booked <> 100 or r.booked_extra <> 100 or r.short_by <> 40 or r.suggested <> 145 or r.daily_demand <> 5
     or r.reason !~ '100 booked for morning deliveries \(100 more than usual\)' or r.reason !~ '40 short before the supplier can deliver' then
    raise exception 'booked mornings counted (forecast off): %', to_jsonb(r);
  end if;
  -- A shorter horizon counts fewer: cover 1 day -> tomorrow to 3 days on (60).
  if (select s.booked from public.report_admin_reorder_suggestions_core(se, null, 1, 2) s where s.product_id = pe) <> 60 then raise exception 'horizon'; end if;
  -- The usual morning orders (1 a day over the last 28 days) are already in the average: only what is beyond them is added.
  -- Today and the 27 days before it (noon, India time), so all 28 fall inside the last 28 days at any hour of the run;
  -- days 1 to 28 back put the oldest outside the window when the run is after noon India time.
  for i in 0 .. 27 loop
    perform pg_temp.sale(se, v_user, v_today - i, pe, 1, 'morning');
  end loop;
  select * into r from public.report_admin_reorder_suggestions_core(se) s where s.product_id = pe;
  if r.booked <> 100 or r.booked_extra <> 91 or r.short_by <> 38 or r.suggested <> 136 then raise exception 'beyond the usual: %', to_jsonb(r); end if;
  -- The admin's list is the same as its core.
  perform pg_temp.act(v_admin);
  if exists (select * from public.admin_reorder_suggestions(se) except select * from public.report_admin_reorder_suggestions_core(se)) then
    raise exception 'the admin''s list differs from its core';
  end if;
  perform pg_temp.act(null);

  -- Forecast On: 6 a day forecast; need 54 + 91 + safety 12 - 10 = 147; short 12 + 38 - 10 = 40.
  update public.ai_features set mode = 'admins_only' where key = 'demand_forecast';
  insert into public.demand_forecasts (store_id, product_id, as_of, level, dow_index, forecast, next_7, next_14, history_days, observed_days, censored_days, adjusted_days, wanted_while_out, units_history)
  values (se, pe, v_today - 1, 6, array_fill(1::numeric, array[7]), array_fill(6::numeric, array[14]), 42, 84, 56, 56, 0, 0, 0, 336);
  select * into r from public.report_admin_reorder_suggestions_core(se) s where s.product_id = pe;
  if r.basis <> 'forecast' or r.booked <> 100 or r.short_by <> 40 or r.suggested <> 147 then raise exception 'booked mornings counted (forecast on): %', to_jsonb(r); end if;

  -- Needs you today: the early "falling short" line under Stock, with the item, the store and the shortfall.
  perform pg_temp.act(v_admin);
  select e into l from jsonb_array_elements(public.admin_needs_you_today(se)->'lines') e where e->>'key' = 'falling_short';
  if l is null or l->>'group' <> 'stock' or (l->>'count')::int <> 1 or l->>'href' <> '/buying/suggestions?view=short&store=' || se
     or l->'items'->0->>'name' <> 'Fcm Qwmilk' or l->'items'->0->>'store_code' <> 'FCE1' or (l->'items'->0->>'short_by')::int <> 40 then
    raise exception 'falling short line: %', l;
  end if;
  -- All stores: the same item there, opening the store with the most.
  select e into l from jsonb_array_elements(public.admin_needs_you_today(null)->'lines') e where e->>'key' = 'falling_short';
  if l is null or not exists (select 1 from jsonb_array_elements(l->'items') x where x->>'store_code' = 'FCE1') or jsonb_array_length(l->'items') > 5 then
    raise exception 'falling short, all stores: %', l;
  end if;
  -- A store with plenty in stock has no such line.
  if exists (select 1 from jsonb_array_elements(public.admin_needs_you_today(sq)->'lines') e where e->>'key' = 'falling_short') then
    raise exception 'a store with stock should not be short';
  end if;
  perform pg_temp.act(null);
  -- Bookings not counted would hide it: without them (forecast Off: 5 a day x 2 days, 10 in stock) the store is not
  -- short (the planted problem the line catches).
  update public.ai_features set mode = 'off' where key = 'demand_forecast';
  delete from public.morning_bookings where id in (v_b1, v_b2, v_b3);
  if exists (select 1 from core.falling_short(se)) then raise exception 'short without the bookings'; end if;

  -- Nothing ordered or recommended by itself.
  if (select count(*) from public.purchase_orders) <> v_pos or (select count(*) from public.ai_recommendations) <> v_recs then
    raise exception 'something was ordered or recommended automatically';
  end if;
  raise notice 'booked mornings and falling short OK';
end $$;

-- ============================================================ 7. Grants
do $$
declare
  f text;
begin
  foreach f in array array['core.forecast_month_factors(uuid, uuid, date, uuid[], uuid[])', 'core.forecast_festival_days(uuid, uuid, date, date, uuid[], uuid[])',
                           'core.falling_short(uuid)', 'public.report_demand_forecast_core(uuid, uuid, uuid[], uuid[], date)',
                           'public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[])', 'public.refresh_demand_forecasts(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then raise exception '% is open', f; end if;
    if exists (select 1 from pg_roles where rolname = 'ai_service') and has_function_privilege('ai_service', f, 'execute') then raise exception '% open to the AI role', f; end if;
  end loop;
  foreach f in array array['public.admin_forecast_settings()', 'public.admin_set_forecast_settings(jsonb)', 'public.admin_reorder_suggestions(uuid, bigint, integer, integer)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'anon may call %', f; end if;
    if not has_function_privilege('authenticated', f, 'execute') then raise exception 'admins cannot call %', f; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    if not has_function_privilege('ai_service', 'public.admin_reorder_suggestions(uuid, bigint, integer, integer)', 'execute') then raise exception 'the AI role lost the reorder suggestions'; end if;
    if has_function_privilege('ai_service', 'public.admin_set_forecast_settings(jsonb)', 'execute') then raise exception 'the AI role may change the forecast settings'; end if;
    if has_table_privilege('ai_service', 'public.forecast_settings', 'update') then raise exception 'the AI role may write the settings'; end if;
  end if;
  raise notice 'forecast calendar grants OK';
end $$;

rollback;
