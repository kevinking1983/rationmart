-- signals build (0181): review points 214 and 215.
-- 1. Speed signals: the two trigger lines are settings (admins only, ranges kept, logged as speed_settings).
-- 2. The three "must watch" signals measured for this India week: repeated searches (same words, same store, within a
--    minute), place-order's share of checkout, and point 23's report pages. Not enough data judges nothing; the daily
--    check opens one admin alert per crossed signal (once; staff never see it), keeps it while crossed, closes it when the
--    signal is measured back under its line, never when there is too little to judge.
-- 3. Real figures: the settings (admins, ranges, logged as real_figures); the bag purchases (admins, logged).
-- 4. Each estimate's real figure once there is enough data: the morning stop cost (rider pay and bags of delivered morning
--    doors), the bags' cost per order (purchases before the latest over the orders with bags in between), a business
--    type's profile item (what businesses of that type buy and how often) and a shelf-life row (days from receiving to
--    expiry). Console 2's lists leave orders out. "Use the real figure": refused without enough data or when the figure
--    changed, then set through the Console's own setter (logged under the admin), recorded; the value is no longer a guess,
--    and a later change by hand makes it a guess again (admin_guess_marks). Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- Raises unless the statement fails with the given code.
create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected % from: %', p_code, p_sql;
exception when others then
  if sqlerrm not like p_code || '%' then
    raise exception 'expected % from %, got %', p_code, p_sql, sqlerrm;
  end if;
end;
$$;

-- A moment this India week, p_secs seconds before now (never before the week's Monday).
create function pg_temp.this_week(p_secs numeric) returns timestamptz language sql stable as $$
  select greatest((core.speed_week(now()))::timestamp at time zone 'Asia/Kolkata' + interval '1 second', now() - make_interval(secs => p_secs));
$$;

create temp table sx (k text primary key, id uuid);
grant all on sx to authenticated;

-- ============================================================ 1. The trigger lines
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v jsonb;
begin
  if v_admin is null or v_staff is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  insert into sx values ('admin', v_admin), ('staff', v_staff);
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused('select public.admin_speed_set_signals(10)', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_speed_signals()', 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_speed_settings();
  if (v->>'repeat_search_pct')::int <> 30 or (v->>'place_order_share_pct')::int <> 40 or (v->>'signal_min_samples')::int <> 200 then
    raise exception 'signals: the starting lines: %', v;
  end if;
  perform pg_temp.refused('select public.admin_speed_set_signals(0)', 'BAD_VALUE');
  perform pg_temp.refused('select public.admin_speed_set_signals(null, 101)', 'BAD_VALUE');
  perform pg_temp.refused('select public.admin_speed_set_signals(null, null, 0)', 'BAD_VALUE');
  v := public.admin_speed_set_signals(null, null, 50);
  if (v->>'signal_min_samples')::int <> 50 or (v->>'repeat_search_pct')::int <> 30 then
    raise exception 'signals: only the value sent changes: %', v;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'speed_settings' and admin_id = v_admin
                   and (after->>'signal_min_samples')::int = 50 and (before->>'signal_min_samples')::int = 200) then
    raise exception 'signals: the change is not in the settings log under the admin';
  end if;
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 2. The three signals and their alerts
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v_staff uuid := (select id from sx where k = 'staff');
  v_store uuid;
  v jsonb;
  i integer;
begin
  -- Only this test's timings and searches count.
  delete from public.analytics_events where event in ('search', 'screen_timing');
  delete from public.speed_samples;
  delete from public.console_alerts where kind = 'speed_signal';
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind) values ('Signals Store', 'SIG1', 'Market', 21.5, 79.5, 3000, 'dark_store')
  returning id into v_store;
  insert into sx values ('store', v_store);

  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_speed_signals();
  if (v->'repeat_searches'->>'enough')::boolean or (v->'repeat_searches'->>'crossed')::boolean or (v->'place_order_share'->>'crossed')::boolean
     or (v->'report_totals'->>'crossed')::boolean or jsonb_array_length(v->'alerts') <> 0 then
    raise exception 'signals: nothing measured yet, nothing crossed: %', v;
  end if;
  v := public.run_speed_signals();
  if jsonb_array_length(v->'opened') <> 0 then raise exception 'signals: no data opens no alert: %', v; end if;

  -- 60 searches: 20 words searched three times each, 20 seconds apart (2 of 3 repeat); and 40 different words once.
  -- 100 searches, 40 repeats: 40%, over the 30% line, with 50 needed.
  for i in 1..20 loop
    insert into public.analytics_events (session_id, app, event, store_id, query, created_at)
    select 'sess-' || i || '-' || k, 'app', 'search', v_store, 'word ' || i, pg_temp.this_week(400 + i * 100 - k * 20) from generate_series(1, 3) k;
  end loop;
  insert into public.analytics_events (session_id, app, event, store_id, query, created_at)
  select 'sess-x' || k, 'web', 'search', v_store, 'other ' || k, pg_temp.this_week(k * 10) from generate_series(1, 40) k;
  -- The same words at another store, and again after more than a minute, are not repeats.
  insert into public.analytics_events (session_id, app, event, store_id, query, created_at)
  values ('sess-y1', 'app', 'search', null, 'word 1', pg_temp.this_week(395));
  -- Place-order: 60 answers of 600 ms (and slow refusals, not counted); checkout to payment: 60 of 1,000 ms: 60%.
  insert into public.speed_samples (source, name, ms, status, at) select 'server', 'place-order', 600, 200, pg_temp.this_week(k) from generate_series(1, 60) k;
  insert into public.speed_samples (source, name, ms, status, at) select 'server', 'place-order', 9000, 409, pg_temp.this_week(k) from generate_series(1, 60) k;
  insert into public.analytics_events (session_id, app, event, payload, created_at)
  select 'timing', 'app', 'screen_timing', jsonb_build_object('screen', 'checkout_to_payment', 'ms', 1000), pg_temp.this_week(k) from generate_series(1, 60) k;
  -- Point 23: the morning page took 2.5 s to show (over 2 s).
  insert into public.speed_samples (source, name, ms, at) values ('console', 'morning', 2500, pg_temp.this_week(5));

  v := public.admin_speed_signals();
  if (v->'repeat_searches'->>'searches')::int <> 100 or (v->'repeat_searches'->>'repeats')::int <> 40 or (v->'repeat_searches'->>'pct')::numeric <> 40
     or not (v->'repeat_searches'->>'crossed')::boolean then
    raise exception 'signals: repeated searches: %', v->'repeat_searches';
  end if;
  if (v->'place_order_share'->>'place_order_ms')::int <> 600 or (v->'place_order_share'->>'checkout_ms')::int <> 1000
     or (v->'place_order_share'->>'pct')::int <> 60 or (v->'place_order_share'->>'place_order_samples')::int <> 60
     or not (v->'place_order_share'->>'crossed')::boolean then
    raise exception 'signals: place-order share: %', v->'place_order_share';
  end if;
  if not (v->'report_totals'->>'crossed')::boolean then raise exception 'signals: report pages: %', v->'report_totals'; end if;

  v := public.run_speed_signals();
  if jsonb_array_length(v->'opened') <> 3 then raise exception 'signals: three alerts open: %', v; end if;
  if (select count(*) from public.console_alerts where kind = 'speed_signal' and closed_at is null) <> 3 then raise exception 'signals: three open alerts'; end if;
  if (select (details->>'pct')::numeric from public.console_alerts where kind = 'speed_signal' and closed_at is null and details->>'signal' = 'repeat_searches') <> 40 then
    raise exception 'signals: the alert carries the figure';
  end if;
  v := public.run_speed_signals();
  if jsonb_array_length(v->'opened') <> 0 or (select count(*) from public.console_alerts where kind = 'speed_signal') <> 3 then
    raise exception 'signals: a second check opens nothing new: %', v;
  end if;
  -- Admins see them; store staff do not.
  if (select count(*) from jsonb_array_elements(public.console_alerts_open(null)) a where a->>'kind' = 'speed_signal') <> 3 then raise exception 'signals: admins see the alerts'; end if;
  perform pg_temp.act(v_staff, 'authenticated');
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) a where a->>'kind' = 'speed_signal') then raise exception 'signals: staff see an alert'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  -- Seen marks it; it stays open while the signal is crossed.
  perform public.console_alert_seen((select id from public.console_alerts where kind = 'speed_signal' and details->>'signal' = 'report_totals'));
  if (select closed_at from public.console_alerts where kind = 'speed_signal' and details->>'signal' = 'report_totals') is not null then
    raise exception 'signals: Seen does not close it';
  end if;

  -- The repeats stop (each word now only once): back under the line, with enough searches: closed.
  delete from public.analytics_events e where e.event = 'search' and e.query like 'word %'
     and exists (select 1 from public.analytics_events f where f.event = 'search' and f.query = e.query and f.store_id is not distinct from e.store_id and f.created_at < e.created_at);
  insert into public.analytics_events (session_id, app, event, store_id, query, created_at)
  select 'sess-z' || k, 'web', 'search', v_store, 'more ' || k, pg_temp.this_week(k * 7) from generate_series(1, 40) k;
  -- Place-order's timings fall below the fewest needed: too little to judge, its alert stays.
  delete from public.speed_samples where name = 'place-order' and ms = 600 and at < (select max(at) from public.speed_samples where name = 'place-order') - interval '0 seconds'
     and id not in (select id from public.speed_samples where name = 'place-order' and ms = 600 order by id limit 10);
  v := public.run_speed_signals();
  if v->'closed' <> '["repeat_searches"]'::jsonb then raise exception 'signals: only repeated searches close: %', v; end if;
  if (select close_reason from public.console_alerts where kind = 'speed_signal' and details->>'signal' = 'repeat_searches') <> 'signal_back' then
    raise exception 'signals: closed as back under the line';
  end if;
  if (select count(*) from public.console_alerts where kind = 'speed_signal' and closed_at is null) <> 2 then raise exception 'signals: the other two stay'; end if;
  v := public.admin_speed_signals();
  if (v->'place_order_share'->>'enough')::boolean or jsonb_array_length(v->'alerts') <> 2 then raise exception 'signals: the page: %', v; end if;
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 3. Real figures: the settings and the bag purchases
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v_staff uuid := (select id from sx where k = 'staff');
  v jsonb;
begin
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused('select public.admin_real_figures()', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_guess_marks()', 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_set_real_figure_settings('{"min_orders": 3}')$q$, 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_add_bag_purchase(current_date, 100, 20000)$q$, 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_use_real_figure('stop_cost', 'city', '{"value": 2000}')$q$, 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_real_figure_settings();
  if (v->>'window_days')::int <> 40 or (v->>'profile_days')::int <> 90 or (v->>'min_orders')::int <> 30 or (v->>'min_businesses')::int <> 3 or (v->>'min_batches')::int <> 5 then
    raise exception 'real: the starting settings: %', v;
  end if;
  perform pg_temp.refused($q$select public.admin_set_real_figure_settings('{"window_days": 3}')$q$, 'BAD_VALUE');
  perform pg_temp.refused($q$select public.admin_set_real_figure_settings('{"min_orders": "x"}')$q$, 'BAD_VALUE');
  v := public.admin_set_real_figure_settings('{"min_orders": 3, "min_businesses": 3, "min_batches": 4}');
  if (v->>'min_orders')::int <> 3 or (v->>'min_batches')::int <> 4 or (v->>'window_days')::int <> 40 then raise exception 'real: settings saved: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'real_figures' and admin_id = v_admin and (after->>'min_orders')::int = 3) then
    raise exception 'real: the settings change is not logged';
  end if;
  -- Bag purchases.
  perform pg_temp.refused($q$select public.admin_add_bag_purchase(current_date + 5, 100, 20000)$q$, 'BAD_VALUE');
  perform pg_temp.refused($q$select public.admin_add_bag_purchase(current_date, 0, 20000)$q$, 'BAD_VALUE');
  perform pg_temp.refused($q$select public.admin_add_bag_purchase(current_date, 10, 0)$q$, 'BAD_VALUE');
  delete from public.bag_purchases;
  v := public.admin_add_bag_purchase(core.ist_today() - 30, 100, 20000, 'First roll');
  v := public.admin_add_bag_purchase(core.ist_today(), 500, 90000, 'Wrong');
  if jsonb_array_length(v) <> 2 or v->0->>'note' <> 'Wrong' then raise exception 'real: purchases newest first: %', v; end if;
  v := public.admin_remove_bag_purchase((v->0->>'id')::uuid);
  if jsonb_array_length(v) <> 1 then raise exception 'real: a purchase removed'; end if;
  if jsonb_array_length(public.admin_bag_purchases()) <> 1 then raise exception 'real: the list reads the same as after the removal'; end if;
  if (select count(*) from public.admin_settings_log where setting = 'bag_purchases' and admin_id = v_admin) <> 3 then
    raise exception 'real: purchases added and removed are logged';
  end if;
  perform pg_temp.refused(format('select public.admin_remove_bag_purchase(%L)', gen_random_uuid()), 'NOT_FOUND');
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 4. The real figures and "Use the real figure"
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v_store uuid := (select id from sx where k = 'store');
  v_cat uuid;
  v_user uuid;
  v_rider uuid;
  v_o uuid;
  v_out uuid;
  v_p uuid;
  v_shelf uuid;
  v_shop uuid;
  b uuid;
  v jsonb;
  v_n integer;
  k integer;
  d integer;
begin
  perform set_config('ration.any_hours', 'on', true);
  insert into auth.users (phone) values ('919999918101') returning id into v_user;
  insert into auth.users (phone) values ('919999918102') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Signals Rider' where id = v_rider;

  -- The stop cost: three delivered morning doors, the rider paid ₹24, ₹25 and ₹26 (₹25 on average), no bags: ₹25.
  for k in 1..3 loop
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, created_at, delivered_at)
    values (v_user, v_store, '{}', 'delivered', 'upi', 8000, 8000, 'morning', now() - interval '3 days', now() - interval '3 days') returning id into v_o;
    insert into public.rider_tab_lines (order_id, order_number, rider_id, store_id, status, vehicle, rates, drop_pay, km_pay, pay, amount, earned_at)
    values (v_o, 'SIG-' || k, v_rider, v_store, 'earned', 'own', '{}', 2000, 300 + k * 100, 2300 + k * 100, 2300 + k * 100, now() - interval '3 days');
    if k = 1 then v_out := v_o; end if;
  end loop;
  -- One older than the window, and a household order, do not count.
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, created_at, delivered_at)
  values (v_user, v_store, '{}', 'delivered', 'upi', 8000, 8000, 'morning', now() - interval '50 days', now() - interval '50 days') returning id into v_o;
  insert into public.rider_tab_lines (order_id, order_number, rider_id, store_id, status, vehicle, rates, pay, amount) values (v_o, 'SIG-OLD', v_rider, v_store, 'earned', 'own', '{}', 9900, 9900);

  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_real_figures(array['stop_cost'])->'stop_cost';
  if (v->>'cases')::int <> 3 or (v->>'real')::bigint <> 2500 or (v->>'rider_pay')::bigint <> 2500 or (v->>'guess')::bigint <> 2000
     or not (v->>'enough')::boolean or not (v->>'is_guess')::boolean then
    raise exception 'real: the stop cost: %', v;
  end if;
  if public.admin_real_figures(array['stop_cost']) ? 'profiles' then raise exception 'real: only the parts asked for'; end if;
  -- Console 2's lists: one order left out is too little.
  v := public.report_real_figures_core(array['stop_cost'], array[v_out], null);
  if (v->'stop_cost'->>'cases')::int <> 2 or (v->'stop_cost'->>'enough')::boolean or (v->>'left_out')::int <> 1 then raise exception 'real: Console 2 leaves orders out: %', v; end if;
  perform pg_temp.refused(format($q$select public.admin_use_real_figure('stop_cost', 'city', '{"value": 2500}', array[%L]::uuid[])$q$, v_out), 'NOT_ENOUGH_DATA');
  perform pg_temp.refused($q$select public.admin_use_real_figure('stop_cost', 'city', '{"value": 2600}')$q$, 'FIGURE_CHANGED');
  perform pg_temp.refused($q$select public.admin_use_real_figure('stop_cost', 'town', '{"value": 2500}')$q$, 'NOT_FOUND');
  perform pg_temp.refused($q$select public.admin_use_real_figure('price', 'city', '{"value": 2500}')$q$, 'BAD_REQUEST');
  if not (public.admin_guess_marks()->'stop_cost'->>'guess')::boolean then raise exception 'real: the stop cost starts as a guess'; end if;
  v := public.admin_use_real_figure('stop_cost', 'city', '{"value": 2500}');
  if core.pricing_value('morning.stop_cost', null) <> 2500 or (v->>'is_guess')::boolean or v->'used'->'value' <> '{"value": 2500}'::jsonb then
    raise exception 'real: the stop cost used: %', v;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'pricing_margins' and admin_id = v_admin and after->>'value' = '₹25') then
    raise exception 'real: the change is in the settings log under the admin';
  end if;
  if not exists (select 1 from public.real_figure_uses where kind = 'stop_cost' and used_by = v_admin and guess = '{"value": 2000}'::jsonb and (basis->>'cases')::int = 3) then
    raise exception 'real: the use is recorded with its guess and basis';
  end if;
  if (public.admin_guess_marks()->'stop_cost'->>'guess')::boolean then raise exception 'real: the stop cost is no longer a guess'; end if;
  -- Changed by hand: a guess again.
  perform public.admin_set_pricing_value('morning.stop_cost', 2200);
  if not (public.admin_guess_marks()->'stop_cost'->>'guess')::boolean then raise exception 'real: a value changed by hand is a guess again'; end if;

  -- The bags' cost: ₹200 for the 100 bags bought 30 days ago (section 3), used up by today's purchase; four delivered orders
  -- with bags in between: ₹50 an order. An order with bags after the latest purchase does not count.
  perform public.admin_add_bag_purchase(core.ist_today(), 500, 90000, 'Second roll');
  for k in 1..4 loop
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
    values (v_user, v_store, '{}', 'delivered', 'upi', 30000, 30000, now() - interval '10 days', now() - interval '10 days') returning id into v_o;
    insert into public.order_bag_costs (order_id, bag_cost) values (v_o, 0);
  end loop;
  v := public.admin_real_figures(array['bag_cost'])->'bag_cost';
  if (v->>'purchases')::int <> 2 or (v->>'cases')::int <> 4 or (v->>'real')::bigint <> 5000 or (v->>'spent')::bigint <> 20000 or (v->>'bags_per_order')::numeric <> 25
     or not (v->>'is_guess')::boolean then
    raise exception 'real: the bags'' cost: %', v;
  end if;
  v := public.admin_use_real_figure('bag_cost', 'city', '{"value": 5000}');
  if core.pricing_value('shared.bag_cost', null) <> 5000 or (public.admin_guess_marks()->'bag_cost'->>'guess')::boolean then raise exception 'real: the bags'' cost used: %', v; end if;

  -- A profile item: three tiffin centres buy 2 packs of 25 kg idli rice every 10 days (and one only once, not counted): 50 kg every 10 days.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Signals Shop', 'SIG2', 'Market', 21.5, 79.5, 10000, 'retailer', 'ration', 'auto', 0, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_shop;
  select id into v_cat from public.categories where owner_store_id is null order by sort_order nulls last, name limit 1;
  insert into public.products (category_id, name, slug, unit_label, size_amount, size_unit, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Signals Idli Rice 25 kg', 'sig-idli-rice', '25 kg', 25000, 'g', 150000, 150000, 0, '1006') returning id into v_p;
  for k in 1..4 loop
    insert into auth.users (phone) values ('91999991820' || k) returning id into b;
    insert into public.business_profiles (user_id, business_name, business_type, gstin) values (b, 'Signals Tiffins ' || k, 'tiffin', '29ABCDE1234F1ZW');
    for d in 0..case when k = 4 then 0 else 2 end loop
      insert into public.orders (user_id, store_id, address_snapshot, business_snapshot, status, payment_method, subtotal, total, channel, created_at, delivered_at)
      values (b, v_shop, '{}', '{"business_type": "tiffin", "business_name": "Signals Tiffins"}', 'delivered', 'cod', 300000, 300000, 'b2b', now() - make_interval(days => 5 + d * 10), now() - make_interval(days => 5 + d * 10)) returning id into v_o;
      insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total) values (v_o, v_p, 'Idli rice', '25 kg', 2, 150000, 150000, 300000);
    end loop;
  end loop;
  select x into v from jsonb_array_elements(public.admin_real_figures(array['profiles'])->'profiles') t(p), jsonb_array_elements(t.p->'items') x
   where t.p->>'business_type' = 'tiffin' and x->>'key' = 'tiffin|idli rice';
  if (v->>'cases')::int <> 3 or v->'real' <> '{"amount": 50, "every_days": 10}'::jsonb or v->'guess' <> '{"amount": 25, "every_days": 7}'::jsonb
     or not (v->>'is_guess')::boolean then
    raise exception 'real: the tiffin profile''s idli rice: %', v;
  end if;
  v_n := (public.admin_guess_marks()->'profiles'->>'guesses')::int;
  v := public.admin_use_real_figure('profile_item', 'tiffin|idli rice', '{"amount": 50, "every_days": 10}');
  if (v->>'is_guess')::boolean or (select items->0 from public.b2b_type_profiles where business_type = 'tiffin') <> '{"label": "Idli rice", "words": ["idli rice"], "amount": 50, "unit": "kg", "every_days": 10}'::jsonb then
    raise exception 'real: the profile item used: % / %', v, (select items->0 from public.b2b_type_profiles where business_type = 'tiffin');
  end if;
  if (select (items->1->>'amount')::numeric from public.b2b_type_profiles where business_type = 'tiffin') <> 10 then raise exception 'real: the other items stay'; end if;
  if (public.admin_guess_marks()->'profiles'->>'guesses')::int <> v_n - 1 then raise exception 'real: one guess fewer'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'b2b_profiles' and admin_id = v_admin) then raise exception 'real: the profile change is logged'; end if;

  -- A shelf-life row: five batches of a product of that kind received with 100, 100, 110, 120 and 365 days to go (middle 110);
  -- a product with its own shelf life does not count, nor a batch received before the window.
  insert into public.categories (name, slug, owner_store_id) values ('Signals Kind', 'signals-kind', null) returning id into v_cat;
  perform public.admin_shelf_life_set('signals-kind', 180);
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values (v_cat, 'Signals Biscuits', 'sig-biscuits', '200 g', 3000, 3000, 0, '1905') returning id into v_shelf;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code, shelf_life_days) values (v_cat, 'Signals Own', 'sig-own', '200 g', 3000, 3000, 0, '1905', 30) returning id into v_p;
  foreach d in array array[100, 100, 110, 120, 365] loop
    perform set_config('ration.batch_expiry', (core.ist_today() + d)::text, true);
    perform public.apply_stock_change(v_store, v_shelf, 5, 'intake', 'SIG-BILL', 'test', 2000, false);
  end loop;
  perform set_config('ration.batch_expiry', (core.ist_today() + 5)::text, true);
  perform public.apply_stock_change(v_store, v_p, 5, 'intake', 'SIG-BILL', 'test', 2000, false);
  perform public.apply_stock_change(v_store, v_shelf, 5, 'intake', 'SIG-OLD', 'test', 2000, false);
  update public.stock_batches set received_at = now() - interval '60 days' where store_id = v_store and product_id = v_shelf and reference = 'SIG-OLD';
  perform set_config('ration.batch_expiry', '', true);
  select x into v from jsonb_array_elements(public.admin_real_figures(array['shelf_life'])->'shelf_life') x where x->>'category_slug' = 'signals-kind';
  if (v->>'cases')::int <> 5 or (v->>'real')::int <> 110 or (v->>'guess')::int <> 180 or not (v->>'is_guess')::boolean then
    raise exception 'real: the shelf-life row: %', v;
  end if;
  perform pg_temp.refused($q$select public.admin_use_real_figure('shelf_life', 'signals-kind', '{"days": 180}')$q$, 'FIGURE_CHANGED');
  perform pg_temp.refused($q$select public.admin_use_real_figure('shelf_life', 'no-such-kind', '{"days": 180}')$q$, 'NOT_FOUND');
  v := public.admin_use_real_figure('shelf_life', 'signals-kind', '{"days": 110}');
  if (select days from public.shelf_life_rules where category_slug = 'signals-kind') <> 110 or (v->>'is_guess')::boolean then raise exception 'real: the shelf life used: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'shelf_life' and admin_id = v_admin and (after->>'days')::int = 110) then raise exception 'real: the shelf-life change is logged'; end if;
  -- Too few batches: no real figure, refused.
  perform public.admin_set_real_figure_settings('{"min_batches": 6}');
  select x into v from jsonb_array_elements(public.admin_real_figures(array['shelf_life'])->'shelf_life') x where x->>'category_slug' = 'signals-kind';
  if v->'real' <> 'null'::jsonb or (v->>'so_far')::int <> 110 or (v->>'enough')::boolean then raise exception 'real: not enough batches: %', v; end if;
  perform pg_temp.refused($q$select public.admin_use_real_figure('shelf_life', 'signals-kind', '{"days": 110}')$q$, 'NOT_ENOUGH_DATA');
  perform pg_temp.act(null, null);
end $$;

rollback;
