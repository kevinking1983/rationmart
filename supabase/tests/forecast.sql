-- Runs after the other tests. Demand forecasting, delivery-time estimates, alerts and price
-- sensitivity (0059): the method's numbers on known histories, days out of stock, accuracy, order
-- lists (Console 2's filter), the alerts' thresholds, reorder suggestions from the forecast, that
-- nothing is applied automatically, and the grants (nothing through PUBLIC; the AI role reads only).
\set ON_ERROR_STOP on

-- An order at a set time (India time), with one line.
create function pg_temp.fc_order(p_store uuid, p_user uuid, p_at timestamptz, p_product uuid, p_qty integer, p_price bigint,
                                 p_status text default 'delivered', p_minutes integer default 20, p_pincode text default '560001')
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
  values (p_user, p_store, jsonb_build_object('pincode', p_pincode, 'city', 'Test'), p_status::public.order_status, 'cod', p_qty * p_price, p_qty * p_price,
          p_at, case when p_status = 'delivered' then p_at + make_interval(mins => p_minutes) end)
  returning id into v;
  if p_product is not null then
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v, p_product, 'Forecast test item', '1 kg', p_qty, p_price, p_price, p_qty * p_price);
  end if;
  return v;
end;
$$;
-- Noon (or another hour) of a day, India time.
create function pg_temp.at_ist(p_day date, p_hour integer default 12) returns timestamptz language sql immutable as $$
  select (p_day + make_time(p_hour, 0, 0))::timestamp at time zone 'Asia/Kolkata';
$$;

do $$
declare
  f record;
  v jsonb;
  v_n integer;
begin
  -- The register: four features, all off.
  if (select count(*) from public.ai_features where key in ('demand_forecast', 'delivery_time_estimate', 'analytics_alerts', 'price_sensitivity') and mode = 'off') <> 4 then
    raise exception 'forecast and analytics features missing or not off';
  end if;

  -- The method on known histories (worked out independently).
  select * into f from public.forecast_series(array_fill(10::numeric, array[56]), array(select (g % 7) + 1 from generate_series(0, 55) g), array[1, 2, 3, 4, 5, 6, 7]);
  if f.level <> 10 or f.forecast <> array[10, 10, 10, 10, 10, 10, 10]::numeric[] or f.dow_index <> array_fill(1::numeric, array[7]) then
    raise exception 'constant history: %', to_jsonb(f);
  end if;
  -- Weekdays 10, weekends 20 for 8 weeks: forecast exactly.
  select * into f from public.forecast_series(array(select case when (g % 7) + 1 >= 6 then 20 else 10 end::numeric from generate_series(0, 55) g),
                                              array(select (g % 7) + 1 from generate_series(0, 55) g), array[5, 6, 7, 1]);
  if f.forecast <> array[10, 20, 20, 10]::numeric[] or round(f.level, 2) <> 12.86 then raise exception 'weekly pattern: %', to_jsonb(f); end if;
  -- Days that do not count (null) are left out, not read as zero.
  select * into f from public.forecast_series(array(select case when g in (3, 10, 40) then null else 10 end::numeric from generate_series(0, 55) g),
                                              array(select (g % 7) + 1 from generate_series(0, 55) g), array[1, 2]);
  if f.forecast <> array[10, 10]::numeric[] then raise exception 'missing days read as zero: %', to_jsonb(f); end if;
  -- A short week with one busy Sunday (index blended towards 1), and an irregular fortnight with a gap.
  select * into f from public.forecast_series(array[10, 10, 10, 10, 10, 10, 17]::numeric[], array[1, 2, 3, 4, 5, 6, 7], array[1, 7]);
  if f.level <> 11.582 or f.forecast <> array[11.23, 13.69]::numeric[] or f.dow_index[7] <> 1.1818 then raise exception 'short week: %', to_jsonb(f); end if;
  select * into f from public.forecast_series(array[12, 7, 9, null, 15, 11, 8, 13, 6, 10, 14, 16, 9, 7]::numeric[], array[3, 4, 5, 6, 7, 1, 2, 3, 4, 5, 6, 7, 1, 2],
                                              array[1, 2, 3, 4, 5, 6, 7]);
  if f.level <> 10.0944 or f.forecast <> array[9.75, 8.15, 11.35, 7.52, 9.43, 11.20, 13.26]::numeric[] then raise exception 'irregular fortnight: %', to_jsonb(f); end if;
  select * into f from public.forecast_series(array[]::numeric[], array[]::integer[], array[1, 2]);
  if f.forecast <> array[0, 0]::numeric[] or f.level <> 0 then raise exception 'no history: %', to_jsonb(f); end if;
  if public.forecast_units(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]::numeric[], 3) <> 6
     or public.forecast_units(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]::numeric[], 16) <> 105 + 2 * 11 then
    raise exception 'forecast_units wrong';
  end if;
  raise notice 'forecast method OK';
end $$;

-- forecast build (0188): the numbers below are 0059's method (weekdays and smoothing); the calendar on top of it
-- (month start and festivals, point 147) is tested in forecast-calendar.sql. At 0 % its factors are 1.
update public.forecast_settings set month_start_pct = 0, festival_pct = 0;

-- What moves money, stock, orders, prices or people, outside the test's own location and its claimant.
create function pg_temp.fc_state(p_store uuid, p_skip uuid) returns text language sql stable as $$
  select md5(concat_ws('|',
    (select count(*) from public.purchase_orders), (select count(*) from public.purchase_order_lines),
    (select count(*) from public.stock_movements where store_id <> p_store),
    (select sum(quantity) || '/' || sum(reserved) || '/' || coalesce(sum(price_override), 0) || '/' || count(*) filter (where listed) from public.inventory where store_id <> p_store),
    (select sum(price) || '/' || sum(mrp) || '/' || count(*) filter (where is_active) from public.products), (select count(*) from public.ai_recommendations),
    (select count(*) from public.support_approvals), (select count(*) from public.support_refunds), (select count(*) from public.refunds),
    (select string_agg(id || role::text, ',' order by id) from public.profiles where p_skip is null or id <> p_skip), (select sum(wallet_balance) from public.profiles),
    (select md5(string_agg(id || status::text || coalesce(rider_id::text, '') || total, ',' order by id)) from public.orders where store_id <> p_store),
    (select string_agg(key || case when key in ('demand_forecast', 'delivery_time_estimate', 'analytics_alerts', 'price_sensitivity') then 'off' else mode end, ',' order by key)
       from public.ai_features)));
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_cat uuid := (select id from public.categories order by name limit 1);
  v_y date := (now() at time zone 'Asia/Kolkata')::date - 1;   -- yesterday, India time
  v_store uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid;
  v_claimant uuid;
  v_console uuid[] := '{}';
  v_o uuid;
  v_order uuid;
  v_supplier uuid;
  d date;
  i integer;
  r record;
  v jsonb;
  v_before text;
  v_after text;
  v_n integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, lat, lng, kind) values ('Forecast Test', 'FCT1', 'Test road', 12.97, 77.6, 'dark_store') returning id into v_store;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values
    (v_cat, 'FC Stock-out Rice', 'fc-stock-out-rice', '1 kg', 6000, 5000) returning id into p1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'FC Filter Dal', 'fc-filter-dal', '1 kg', 6000, 5000) returning id into p2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'FC Shift Atta', 'fc-shift-atta', '1 kg', 6000, 5000) returning id into p3;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'FC Spike Sugar', 'fc-spike-sugar', '1 kg', 6000, 5000) returning id into p4;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'FC Price Oil', 'fc-price-oil', '1 L', 12000, 10000) returning id into p5;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_store, x, 30, true from unnest(array[p1, p2, p3, p4, p5]) x
  on conflict (store_id, product_id) do update set quantity = 30, listed = true;

  -- 70 days of history to yesterday.
  for i in 0 .. 69 loop
    d := v_y - i;
    -- P1: 20 a day; out of stock all day on three days (nothing sold), out 6 hours on one (15 sold).
    if i in (10, 20, 30) then
      insert into public.stock_outages (store_id, product_id, started_at, ended_at) values (v_store, p1, pg_temp.at_ist(d, 0), pg_temp.at_ist(d + 1, 0));
    elsif i = 5 then
      insert into public.stock_outages (store_id, product_id, started_at, ended_at) values (v_store, p1, pg_temp.at_ist(d, 6), pg_temp.at_ist(d, 12));
      perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p1, 15, 5000);
    else
      perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p1, 20, 5000);
    end if;
    -- P2: 5 a day, plus 5 a day on orders Console 2 leaves out.
    perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p2, 5, 5000);
    v_console := v_console || pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p2, 5, 5000);
    -- P3: 10 a day, 15 a day in the last 14 days.
    perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p3, case when i < 14 then 15 else 10 end, 5000);
    -- P4: 5 a day for 28 days before yesterday, 30 yesterday.
    if i between 1 and 28 then perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p4, 5, 5000); end if;
    if i = 0 then perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p4, 30, 5000); end if;
    -- P5: Rs 100 selling 10 a day, then Rs 110 selling 8 a day for the last 14 days.
    if i < 28 then perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d), p5, case when i < 14 then 8 else 10 end, case when i < 14 then 11000 else 10000 end); end if;
    -- Evening orders take 30 minutes (delivery-time estimates).
    if i between 1 and 27 then perform pg_temp.fc_order(v_store, v_user, pg_temp.at_ist(d, 18), null, 1, 5000, 'delivered', 30); end if;
  end loop;
  -- Someone looked at P1 while it was out.
  insert into public.analytics_events (session_id, app, event, store_id, product_id, available, created_at)
  values ('fc-session-1', 'app', 'product_view', v_store, p1, 0, pg_temp.at_ist(v_y - 10, 15));

  -- History: a day out of stock does not count; a day partly out is scaled to the hours in stock.
  select * into r from public.report_demand_history_core(v_store, p1, v_y - 10, v_y - 10) h;
  if not r.censored or r.adjusted is not null or r.units <> 0 or r.out_fraction <> 1 or r.wanted_while_out <> 1 then raise exception 'out-of-stock day: %', to_jsonb(r); end if;
  select * into r from public.report_demand_history_core(v_store, p1, v_y - 5, v_y - 5) h;
  if r.censored or r.units <> 15 or r.out_fraction <> 0.25 or r.adjusted <> 20 then raise exception 'partly-out day: %', to_jsonb(r); end if;

  -- Forecasts: P1 at 20 a day despite the stock-outs, measured exactly; P3's shift shows in the accuracy.
  select * into r from public.report_demand_forecast_core(v_store, p1) c;
  if r.forecast <> array_fill(20::numeric, array[14]) or r.next_7 <> 140 or r.censored_days <> 3 or r.adjusted_days <> 1 or r.wanted_while_out <> 1
     or r.wape <> 0 or r.bias <> 0 or r.accuracy_days <> 13 or r.as_of <> v_y then
    raise exception 'P1 forecast wrong: %', to_jsonb(r);
  end if;
  select * into r from public.report_demand_forecast_core(v_store, p3) c;
  if r.forecast[1] <> 14.97 or r.wape <> 0.3333 or r.bias <> -0.3333 or r.mape <> 0.3333 or r.error_sd <> 5 or r.accuracy_days <> 14 then
    raise exception 'P3 forecast or accuracy wrong: %', to_jsonb(r);
  end if;
  -- Order lists: Console 2's orders left out, or only them.
  if (select c.forecast[1] from public.report_demand_forecast_core(v_store, p2) c) <> 10
     or (select c.forecast[1] from public.report_demand_forecast_core(v_store, p2, v_console) c) <> 5
     or (select c.forecast[1] from public.report_demand_forecast_core(v_store, p2, null, v_console) c) <> 5
     or exists (select 1 from public.report_demand_forecast_core(v_store, null, null, '{}') c) then
    raise exception 'forecast core: order lists not honoured';
  end if;
  if (select sum(units) from public.report_demand_history_core(v_store, p2, v_y - 6, v_y, v_console)) <> 35 then raise exception 'history core: p_exclude not honoured'; end if;
  if (select count(*) from public.report_demand_history_core(v_store, p1, v_y - 10, v_y - 10, null, '{}')) <> 1
     or (select wanted_while_out from public.report_demand_history_core(v_store, p1, v_y - 10, v_y - 10, null, '{}')) <> 0 then
    raise exception 'history core: views are about no order (none with p_only)';
  end if;
  raise notice 'forecast history, stock-outs, accuracy and order lists OK';

  -- Off: the pages say so and nothing is worked out at night; reorder keeps the 28-day average.
  v := public.admin_demand_forecast(v_store);
  if not (v->>'off')::boolean then raise exception 'forecast should be off: %', v; end if;
  v := public.run_analytics_nightly();
  if v->>'forecasts' is not null or v->>'delivery_estimates' is not null or exists (select 1 from public.demand_forecasts where store_id = v_store) then
    raise exception 'the nightly job ran a feature that is off: %', v;
  end if;
  if exists (select 1 from public.admin_reorder_suggestions(v_store) s where s.basis = 'forecast') then raise exception 'reorder used the forecast while it is off'; end if;

  -- Nothing is applied automatically: everything that moves money, stock, orders, prices or people is the same afterwards.
  v_before := pg_temp.fc_state(v_store, null);

  -- Admins only: the forecasts, worked out now and stored.
  perform public.admin_update_ai_feature('demand_forecast', '{"mode": "admins_only"}');
  perform public.admin_update_ai_feature('delivery_time_estimate', '{"mode": "admins_only"}');
  perform public.admin_update_ai_feature('analytics_alerts', '{"mode": "admins_only"}');
  perform public.admin_update_ai_feature('price_sensitivity', '{"mode": "admins_only"}');
  v := public.admin_refresh_analytics();
  if (v->>'forecasts')::int < 5 or (v->>'delivery_estimates')::int < 24 then raise exception 'refresh did too little: %', v; end if;
  if (select count(*) from public.demand_forecast_days where store_id = v_store and product_id = p1 and day > v_y) <> 14
     or (select forecast from public.demand_forecasts where store_id = v_store and product_id = p1) <> array_fill(20::numeric, array[14]) then
    raise exception 'stored forecast wrong';
  end if;
  v := public.admin_demand_forecast(v_store, p1);
  if (v->>'off') is not null or (v->>'as_of')::date <> v_y or jsonb_array_length(v->'items') < 5 or (v->'item'->>'wape')::numeric <> 0
     or jsonb_array_length(v->'item'->'history') <> 56 or jsonb_array_length(v->'item'->'forecast') <> 14
     or (select (h->>'censored')::boolean from jsonb_array_elements(v->'item'->'history') h where (h->>'day')::date = v_y - 10) is not true then
    raise exception 'forecast report wrong: %', left(v::text, 600);
  end if;
  -- The same report worked out live with Console 2's list.
  v := public.report_demand_forecast_report_core(v_store, p2, v_console, null, true);
  if not (v->>'live')::boolean or (select (x->>'next_7')::numeric from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = p2) <> 35 then
    raise exception 'live forecast report with a list wrong: %', left(v::text, 400);
  end if;

  -- Reorder suggestions from the forecast: 20 a day x (2 days lead + 7 cover) + safety 2 days x 20, less 30 held.
  insert into public.suppliers (name, lead_time_days) values ('FC Test Supplier', 2) returning id into v_supplier;
  insert into public.supplier_products (supplier_id, product_id, case_size, min_order_qty, last_price, is_preferred) values (v_supplier, p1, 1, 1, 4000, true);
  select * into r from public.admin_reorder_suggestions(v_store) s where s.product_id = p1;
  if r.basis <> 'forecast' or r.suggested <> 180 + 40 - 30 or r.daily_demand <> 20 or r.days_left <> 1.5 or r.forecast_wape <> 0 or r.reason !~ '^Forecast \(AI\)' then
    raise exception 'reorder from the forecast wrong: %', to_jsonb(r);
  end if;
  -- With Console 2's list the forecast is worked out with it: P2 at 5 a day instead of 10.
  if (select s.suggested from public.report_admin_reorder_suggestions_core(v_store) s where s.product_id = p2) <> 90 + 20 - 30
     or (select s.suggested from public.report_admin_reorder_suggestions_core(v_store, null, 7, 2, v_console) s where s.product_id = p2) <> 45 + 10 - 30 then
    raise exception 'reorder core with a list wrong';
  end if;
  if exists (select * from public.admin_reorder_suggestions(v_store) except select * from public.report_admin_reorder_suggestions_core(v_store)) then
    raise exception 'reorder suggestions differ from their core';
  end if;

  -- Delivery-time estimates: noon orders take 20 minutes, evening ones 30; other hours the location's own.
  if (select minutes from public.delivery_time_estimates where store_id = v_store and hour = 12) <> 20
     or (select minutes from public.delivery_time_estimates where store_id = v_store and hour = 18) <> 30
     or (select basis from public.delivery_time_estimates where store_id = v_store and hour = 18) <> 'hour'
     or (select minutes || basis from public.delivery_time_estimates where store_id = v_store and hour = 3) <> '20.0location'
     or (select mae_minutes from public.delivery_time_models where store_id = v_store) <> 0
     or (select within_5_pct from public.delivery_time_models where store_id = v_store) <> 100
     or (select checked_orders from public.delivery_time_models where store_id = v_store) < 7 then
    raise exception 'delivery estimates wrong: %', (select jsonb_agg(to_jsonb(e)) from public.delivery_time_estimates e where e.store_id = v_store and e.hour in (3, 12, 18));
  end if;
  -- With a list leaving out every noon order, noon falls back to the location's own (evening) time.
  if (select t.minutes from public.report_delivery_times_core(v_store, v_y, 28, (select array_agg(o.id) from public.orders o where o.store_id = v_store
                                                                                    and extract(hour from o.created_at at time zone 'Asia/Kolkata') = 12)) t where t.hour = 12) <> 30 then
    raise exception 'delivery core: p_exclude not honoured';
  end if;
  v := public.admin_delivery_estimates();
  if (select count(*) from jsonb_array_elements(v->'stores') s where (s->>'store_id')::uuid = v_store and jsonb_array_length(s->'hours') = 24) <> 1 then
    raise exception 'control room estimates wrong: %', left(v::text, 400);
  end if;
  -- The customer's own active order: a served estimate (Admins only: not for customers yet).
  v_order := pg_temp.fc_order(v_store, v_user, now() - interval '2 minutes', null, 1, 5000, 'placed');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.order_delivery_estimate(v_order) is not null then raise exception 'customers get no estimate while the feature is Admins only'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('delivery_time_estimate', '{"mode": "on"}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.order_delivery_estimate(v_order);
  if (v->>'minutes')::numeric not in (20, 30) or (v->>'expected_at')::timestamptz <= now() - interval '2 minutes' or not (v->>'estimate')::boolean then
    raise exception 'customer estimate wrong: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.order_delivery_estimate(v_order);
    raise exception 'expected FORBIDDEN (another person''s order)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('delivery_time_estimate', '{"mode": "admins_only"}');
  raise notice 'stored forecasts, reorder from the forecast and delivery estimates OK';

  -- Price sensitivity: Rs 100 -> Rs 110 (+10 %), 10 -> 8 a day (-20 %): elasticity ln(0.8) / ln(1.1).
  select * into r from public.report_price_sensitivity_core(v_store, p5) c;
  if r.changed_on <> v_y - 13 or r.price_before <> 10000 or r.price_after <> 11000 or r.price_change_pct <> 10 or r.units_before <> 10 or r.units_after <> 8
     or r.units_change_pct <> -20 or r.elasticity <> round((ln(0.8) / ln(1.1))::numeric, 2) or r.confidence <> 'medium' or r.days_before <> 14 or r.days_after <> 14 then
    raise exception 'price sensitivity wrong: %', to_jsonb(r);
  end if;
  if exists (select 1 from public.report_price_sensitivity_core(v_store, p1)) then raise exception 'no price change for P1'; end if;
  v := public.admin_price_sensitivity(v_store);
  if (select count(*) from jsonb_array_elements(v->'changes') c where (c->>'product_id')::uuid = p5) <> 1 then raise exception 'admin price sensitivity wrong: %', v; end if;

  -- Alerts. A customer with 3 item claims on 4 delivered orders (75 %, far above the usual rate).
  insert into auth.users (id, phone) values (gen_random_uuid(), '919999900077') returning id into v_claimant;
  for i in 1 .. 4 loop
    v_o := pg_temp.fc_order(v_store, v_claimant, now() - make_interval(days => i * 3), null, 1, 5000);
    if i <= 3 then
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
      values ('RTT-FC-' || i, v_claimant, v_o, 'missing_item', now());
    end if;
  end loop;
  -- Stock lost at FCT1: Rs 400 this week, Rs 100 a month ago.
  perform public.apply_stock_change(v_store, p1, 100, 'intake', 'FC-BILL', 'forecast test', 1000);
  perform public.apply_stock_change(v_store, p1, -40, 'damage', null, 'forecast test');
  perform public.apply_stock_change(v_store, p1, -10, 'damage', null, 'forecast test');
  update public.stock_movements set created_at = now() - interval '30 days' where id = (select id from public.stock_movements where store_id = v_store and product_id = p1 and kind = 'damage' and quantity = -10);
  -- A rider who delivered fine for weeks, then 3 failed deliveries this week in PIN 500081 (earlier tests add a few of their own).
  update public.orders set rider_id = v_rider where store_id = v_store and status = 'delivered' and created_at between now() - interval '50 days' and now() - interval '10 days'
     and id = any (v_console);
  for i in 1 .. 3 loop
    v_o := pg_temp.fc_order(v_store, v_user, now() - make_interval(days => i), null, 1, 5000, 'cancelled', 20, '500081');
    insert into public.failed_deliveries (order_id, store_id, rider_id, reason, goods, order_total, failed_at)
    values (v_o, v_store, v_rider, 'customer_not_responding', 'back_in_stock', 5000, now() - make_interval(days => i));
  end loop;

  v := public.admin_analytics_alerts();
  if (v->>'off') is not null then raise exception 'alerts off: %', v; end if;
  if (select count(*) from jsonb_array_elements(v->'alerts') a where a->>'key' = 'refund_abuse:' || v_claimant
        and (a->'figures'->>'claims')::int = 3 and (a->'figures'->>'orders')::int = 4 and a->'subject'->>'phone' = '919999900077') <> 1 then
    raise exception 'refund alert missing: %', left(v::text, 800);
  end if;
  if (select count(*) from jsonb_array_elements(v->'alerts') a where a->>'key' = 'failed_rider:' || v_rider and (a->'figures'->>'failed')::int >= 3) <> 1
     or (select count(*) from jsonb_array_elements(v->'alerts') a where a->>'key' = 'failed_area:' || v_store || ':500081') <> 1 then
    raise exception 'failed-delivery alerts missing: %', left(v::text, 800);
  end if;
  if (select count(*) from jsonb_array_elements(v->'alerts') a where a->>'key' = 'demand_spike:' || v_store || ':' || p4 || ':' || v_y
        and (a->'figures'->>'units')::numeric = 30 and (a->'figures'->>'expected')::numeric = 5) <> 1
     or exists (select 1 from jsonb_array_elements(v->'alerts') a where a->>'kind' = 'demand_spike' and a->'subject'->>'product_id' in (p1::text, p2::text, p3::text)) then
    raise exception 'demand spike alerts wrong: %', left(v::text, 800);
  end if;
  -- Rs 400 lost is under the Rs 500 floor.
  if exists (select 1 from jsonb_array_elements(v->'alerts') a where a->>'key' = 'stock_lost:' || v_store) then raise exception 'stock lost below the floor alerted'; end if;
  -- The core names customers by id only.
  if public.report_analytics_alerts_core()::text ~ '919999900077' then raise exception 'the alerts core carries a phone number'; end if;

  -- Thresholds are the team's: lower the floor (an alert), raise the ratio (none); more claims needed (none); more failures needed (none).
  perform public.admin_update_alert_settings('{"stock_lost_min_value": 10000}');
  v := public.admin_analytics_alerts();
  if (select count(*) from jsonb_array_elements(v->'alerts') a where a->>'key' = 'stock_lost:' || v_store and (a->'figures'->>'value')::bigint = 40000
        and (a->'figures'->>'usual_value')::numeric = 1250) <> 1 then
    raise exception 'stock lost alert missing: %', left(v::text, 800);
  end if;
  perform public.admin_update_alert_settings('{"stock_lost_ratio": 50, "refund_min_claims": 4, "failed_min": 20, "demand_ratio": 7}');
  v := public.admin_analytics_alerts();
  if exists (select 1 from jsonb_array_elements(v->'alerts') a
              where a->>'key' in ('stock_lost:' || v_store, 'refund_abuse:' || v_claimant, 'failed_rider:' || v_rider, 'failed_area:' || v_store || ':500081',
                                  'demand_spike:' || v_store || ':' || p4 || ':' || v_y)) then
    raise exception 'thresholds not honoured: %', left(v::text, 800);
  end if;
  perform public.admin_update_alert_settings('{"stock_lost_ratio": 2, "stock_lost_min_value": 50000, "refund_min_claims": 3, "failed_min": 3, "demand_ratio": 2.5}');
  -- Marking one as seen changes nothing else.
  perform public.admin_review_alert('refund_abuse:' || v_claimant, 'Checked the orders: genuine');
  v := public.admin_analytics_alerts();
  if (select a->'review'->>'note' from jsonb_array_elements(v->'alerts') a where a->>'key' = 'refund_abuse:' || v_claimant) <> 'Checked the orders: genuine' then
    raise exception 'review not shown';
  end if;
  -- Order lists: leaving out the claimant's orders leaves out their claims.
  if (public.report_analytics_alerts_core(null, (select array_agg(id) from public.orders where user_id = v_claimant)))::text ~ v_claimant::text then
    raise exception 'alerts core: p_exclude not honoured';
  end if;
  raise notice 'price sensitivity and alerts OK';

  -- Everything ran (nightly job, refresh, reports, alerts, estimates): nothing else changed, and no AI recommendation was made.
  perform public.run_analytics_nightly();
  v_after := pg_temp.fc_state(v_store, v_claimant);
  if (select sum(quantity) from public.inventory where store_id = v_store and product_id in (p1, p2, p3, p4, p5)) <> 30 * 5 + 50
     or exists (select 1 from public.purchase_orders where store_id = v_store) then
    raise exception 'stock or orders changed at the forecast location';
  end if;
  if v_after <> v_before then raise exception 'something was applied automatically'; end if;
  raise notice 'nothing applied automatically OK';
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- Grants: nothing through PUBLIC; the cores, the method and the jobs for no app role; the pages'
-- functions for signed-in people (each checks who asks); the AI role reads two functions and the
-- reorder suggestions, runs nothing that writes, never the alerts or a core, and has no table.
do $$
declare
  v_fn text;
  v_role text;
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'FCT1');
  v jsonb;
  v_n integer;
  v_text text;
begin
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'core'::regnamespace) and has_function_privilege('public', p.oid, 'execute')) then
    raise exception 'a function runs through PUBLIC: %', (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p
                                                          where p.pronamespace in ('public'::regnamespace, 'core'::regnamespace) and has_function_privilege('public', p.oid, 'execute'));
  end if;
  foreach v_fn in array array[
      'public.ai_feature_open(text)', 'public.forecast_series(numeric[], integer[], integer[], numeric)', 'public.forecast_units(numeric[], integer)',
      'public.report_demand_history_core(uuid, uuid, date, date, uuid[], uuid[])', 'public.report_demand_forecast_core(uuid, uuid, uuid[], uuid[], date)',
      'public.report_demand_forecast_report_core(uuid, uuid, uuid[], uuid[], boolean)', 'public.refresh_demand_forecasts(uuid)',
      'public.report_delivery_times_core(uuid, date, integer, uuid[], uuid[])', 'public.report_delivery_accuracy_core(uuid, date, uuid[], uuid[])',
      'public.refresh_delivery_estimates(uuid)', 'public.report_analytics_alerts_core(date, uuid[], uuid[])',
      'public.report_price_sensitivity_core(uuid, uuid, integer, date, uuid[], uuid[])',
      'public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[])', 'public.run_analytics_nightly()', 'public.schedule_analytics_jobs()'] loop
    foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
      if has_function_privilege(v_role, v_fn, 'execute') then raise exception '% must not run %', v_role, v_fn; end if;
    end loop;
  end loop;
  foreach v_fn in array array[
      'public.admin_reorder_suggestions(uuid, bigint, integer, integer)', 'public.admin_demand_forecast(uuid, uuid)', 'public.admin_refresh_analytics()',
      'public.admin_delivery_estimates()', 'public.order_delivery_estimate(uuid)', 'public.admin_analytics_alerts(date)', 'public.admin_review_alert(text, text)',
      'public.admin_update_alert_settings(jsonb)', 'public.admin_price_sensitivity(uuid, uuid)'] loop
    if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('service_role', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'grants wrong for %', v_fn;
    end if;
  end loop;
  foreach v_fn in array array['public.admin_analytics_alerts(date)', 'public.admin_review_alert(text, text)', 'public.admin_update_alert_settings(jsonb)',
                              'public.admin_refresh_analytics()', 'public.admin_demand_forecast(uuid, uuid)', 'public.admin_price_sensitivity(uuid, uuid)',
                              'public.admin_delivery_estimates()', 'public.order_delivery_estimate(uuid)'] loop
    if has_function_privilege('ai_service', v_fn, 'execute') then raise exception 'the AI role must not run %', v_fn; end if;
  end loop;
  if not has_function_privilege('ai_service', 'public.ai_admin_forecast(uuid, text, integer)', 'execute')
     or not has_function_privilege('ai_service', 'public.ai_admin_price_sensitivity(uuid, text)', 'execute')
     or not has_function_privilege('ai_service', 'public.admin_reorder_suggestions(uuid, bigint, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.ai_admin_forecast(uuid, text, integer)', 'execute') then
    raise exception 'AI role grants wrong';
  end if;
  select count(*), string_agg(p.oid::regprocedure::text, ', ') into v_n, v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('ai_service', p.oid, 'execute')
     and p.provolatile = 'v' and p.proname not in ('ai_begin', 'ai_record_recommendation');
  if v_n <> 0 then raise exception 'the AI role can run functions that may write: %', v_text; end if;
  foreach v_fn in array array['public.demand_forecasts', 'public.demand_forecast_days', 'public.delivery_time_estimates', 'public.delivery_time_models',
                              'public.analytics_alert_settings', 'public.analytics_alert_reviews'] loop
    foreach v_role in array array['anon', 'authenticated', 'ai_service'] loop
      if has_table_privilege(v_role, v_fn, 'select') or has_table_privilege(v_role, v_fn, 'insert, update, delete') then raise exception '% may touch %', v_role, v_fn; end if;
    end loop;
  end loop;

  -- The AI role reads the forecasts as the asking admin: no personal data; the alerts are out of its reach.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  v := public.ai_admin_forecast(v_store, null, 10);
  if jsonb_array_length(v->'items') < 5 or v::text ~ '9199999|"phone"|"user_id"|"full_name"' then raise exception 'AI forecast read wrong: %', left(v::text, 400); end if;
  if jsonb_array_length(public.ai_admin_forecast(v_store, 'fc stock-out', 10)->'items') <> 1 then raise exception 'AI forecast by product wrong'; end if;
  v := public.ai_admin_price_sensitivity(v_store, 'fc price');
  if jsonb_array_length(v) <> 1 or (v->0->>'price_change_pct')::numeric <> 10 then raise exception 'AI price sensitivity read wrong: %', v; end if;
  begin
    perform public.admin_analytics_alerts();
    raise exception 'expected permission denied (alerts through the AI role)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.refresh_demand_forecasts(null);
    raise exception 'expected permission denied (refresh through the AI role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Off: the AI reads answer off.
  perform public.admin_update_ai_feature('demand_forecast', '{"mode": "off"}');
  perform public.admin_update_ai_feature('price_sensitivity', '{"mode": "off"}');
  execute 'set local role ai_service';
  if not (public.ai_admin_forecast(v_store, null, 10)->>'off')::boolean or public.ai_admin_price_sensitivity(v_store, null) <> '[]'::jsonb then
    raise exception 'AI reads should be off';
  end if;
  execute 'reset role';
  -- People: a customer cannot read the admins' pages.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  foreach v_text in array array[format('select public.admin_demand_forecast(%L)', v_store), 'select public.admin_analytics_alerts()',
                                'select public.admin_refresh_analytics()', 'select public.admin_delivery_estimates()',
                                format('select public.admin_price_sensitivity(%L)', v_store), 'select public.admin_review_alert(''x'')'] loop
    begin
      execute v_text;
      raise exception 'expected FORBIDDEN: %', v_text;
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.ai_features set mode = 'off' where key in ('demand_forecast', 'delivery_time_estimate', 'analytics_alerts', 'price_sensitivity');
  raise notice 'forecast grants OK';
end $$;

-- forecast build (0188): the calendar's starting values again.
update public.forecast_settings set month_start_pct = 30, festival_pct = 50;
