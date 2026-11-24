-- Runs after the other tests (0094). Every report counts a day in India time, midnight to midnight.
-- On 31 Mar 2025 (end of an Indian month and financial year) one sale is at 23:30 India time and the
-- next at 00:30 on 1 Apr. In world time (UTC) both are on 31 Mar (18:00 and 19:00), so a report that
-- still counts UTC days puts both on 31 Mar. Each report must put one on each India day:
-- A. Margin report (Console 1 and the core Console 2 calls, with and without the order lists).
-- B. Failed deliveries.
-- C. Stock registers (in, out, net; Console 1's straight path and Console 2's path with lists).
-- D. The assistants' figures: period figures, sales, item margins, riders, stock lost, ratings,
--    tickets, the register explained.
-- E. The CA's Books (India months: the 23:30 sale in March, the 00:30 one in April).
-- F. Control room: "customers looked for it today" is the India day (not the last 24 hours).
-- Everything rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_dal_code text := (select item_code from public.products where slug = 'toor-dal');
  v_d date := date '2025-03-31';
  v_late timestamptz := (date '2025-03-31' + time '23:30') at time zone 'Asia/Kolkata';
  v_early timestamptz := (date '2025-04-01' + time '00:30') at time zone 'Asia/Kolkata';
  v_o1 uuid;
  v_o2 uuid;
  v_f1 uuid;
  v_f2 uuid;
  v_r jsonb;
  v_r2 jsonb;
  v_n integer;
  v_x uuid;
  v_x_name text;
  v_none uuid[] := array[gen_random_uuid()];  -- a non-empty list that hides nothing: Console 2's path
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  if v_admin is null or v_user is null or v_rider is null or v_addr is null or v_store is null or v_dal is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  -- The two moments really are on one UTC day and on two India days.
  if (v_late at time zone 'UTC')::date <> (v_early at time zone 'UTC')::date
     or (v_late at time zone 'Asia/Kolkata')::date <> v_d or (v_early at time zone 'Asia/Kolkata')::date <> v_d + 1 then
    raise exception 'the test moments are wrong';
  end if;
  if core.ist_day_start(v_d + 1) <> timestamptz '2025-03-31 18:30:00+00' then
    raise exception 'an India day starts at midnight India time: %', core.ist_day_start(v_d + 1);
  end if;

  -- The sales: two delivered orders (one item each), a rider, a rating each. -------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 20, 'ist-days stock', 'BILL-IST-0', 9000);
  v_o1 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o1, 'delivered', v_admin, null);
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'delivered', v_admin, null);
  v_f1 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_f2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  -- Stock in and out, in the database's own hand (back-dated).
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, 'ist-days late in', 'BILL-IST-1', 9000);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 7, 'ist-days early in', 'BILL-IST-2', 9000);
  perform public.staff_record_stock(v_store, v_dal, 'damage', 1, 'ist-days late damage');
  perform public.staff_record_stock(v_store, v_dal, 'damage', 3, 'ist-days early damage');

  perform set_config('request.jwt.claim.sub', '', true);
  update public.orders set created_at = v_late, delivered_at = v_late, rider_id = v_rider where id = v_o1;
  update public.orders set created_at = v_early, delivered_at = v_early, rider_id = v_rider where id = v_o2;
  insert into public.order_ratings (order_id, user_id, rating, created_at) values (v_o1, v_user, 5, v_late), (v_o2, v_user, 2, v_early);
  insert into public.failed_deliveries (order_id, store_id, rider_id, reason, goods, order_total, failed_at) values
    (v_f1, v_store, v_rider, 'customer_not_responding', 'back_in_stock', 1000, v_late),
    (v_f2, v_store, v_rider, 'problem_on_the_way', 'back_in_stock', 3000, v_early);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at) values
    ('IST-DAYS-1', v_user, v_o1, 'missing_item', v_late + interval '1 hour', v_late),
    ('IST-DAYS-2', v_user, v_o2, 'missing_item', v_early + interval '1 hour', v_early);
  update public.stock_movements set created_at = v_late where store_id = v_store and note in ('ist-days late in', 'ist-days late damage');
  update public.stock_movements set created_at = v_early where store_id = v_store and note in ('ist-days early in', 'ist-days early damage');
  update public.stock_movements set created_at = v_late where store_id = v_store and reference = (select order_number from public.orders where id = v_o1);
  update public.stock_movements set created_at = v_early where store_id = v_store and reference = (select order_number from public.orders where id = v_o2);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- A. Margin report ------------------------------------------------------------------------------------
  for v_r, v_n in
    select public.admin_margin_report(v_d, v_d, v_store), 1 union all
    select public.admin_margin_report(v_d + 1, v_d + 1, v_store), 2 union all
    select public.report_admin_margin_report_core(v_d, v_d, v_store, v_none, null), 1 union all
    select public.report_admin_margin_report_core(v_d + 1, v_d + 1, v_store, null, array[v_o1, v_o2, v_f1, v_f2]), 2
  loop
    if (v_r->'stores'->0->>'orders')::int <> 1 or (v_r->'stores'->0->>'item_sales')::bigint <> (select subtotal from public.orders where id = case v_n when 1 then v_o1 else v_o2 end)
       or (v_r->'stores'->0->>'failed_orders')::int <> 1 then
      raise exception 'margin report: one sale and one failed delivery on each India day: %', v_r;
    end if;
  end loop;
  if (public.admin_margin_report(v_d, v_d + 1, v_store)->'stores'->0->>'orders')::int <> 2 then
    raise exception 'margin report: a from/to range covers both India days';
  end if;
  if (public.admin_margin_report(v_d, v_d, v_store)->'stores'->0->>'write_offs')::bigint <> 9000 then
    raise exception 'margin report: the 23:30 write-off (1 at 90 rupees) on 31 Mar: %', public.admin_margin_report(v_d, v_d, v_store)->'stores';
  end if;
  raise notice 'A. margin report OK';

  -- B. Failed deliveries ------------------------------------------------------------------------------
  v_r := public.admin_failed_deliveries(v_d, v_d, v_store);
  v_r2 := public.report_failed_deliveries_core(v_d + 1, v_d + 1, v_store, v_none, null);
  if (v_r->'totals'->>'orders')::int <> 1 or v_r->'orders'->0->>'order_id' <> v_f1::text
     or (v_r2->'totals'->>'orders')::int <> 1 or v_r2->'orders'->0->>'order_id' <> v_f2::text then
    raise exception 'failed deliveries on the wrong India day: % / %', v_r->'totals', v_r2->'totals';
  end if;
  raise notice 'B. failed deliveries OK';

  -- C. Stock registers --------------------------------------------------------------------------------
  if (select array_agg(quantity order by quantity) from public.stock_inward_register(v_d, v_d, v_store, v_dal)) <> array[5]
     or (select array_agg(quantity order by quantity) from public.stock_inward_register(v_d + 1, v_d + 1, v_store, v_dal)) <> array[7] then
    raise exception 'inward register on the wrong India day: % / %',
      (select array_agg(quantity) from public.stock_inward_register(v_d, v_d, v_store, v_dal)), (select array_agg(quantity) from public.stock_inward_register(v_d + 1, v_d + 1, v_store, v_dal));
  end if;
  -- Out on 31 Mar: the 23:30 sale (1) and damage (1); on 1 Apr: the 00:30 sale (2) and damage (3).
  if (select array_agg(quantity order by quantity) from public.stock_outward_register(v_d, v_d, v_store, v_dal)) <> array[-1, -1]
     or (select array_agg(quantity order by quantity) from public.stock_outward_register(v_d + 1, v_d + 1, v_store, v_dal)) <> array[-3, -2] then
    raise exception 'outward register on the wrong India day: % / %',
      (select array_agg(quantity) from public.stock_outward_register(v_d, v_d, v_store, v_dal)), (select array_agg(quantity) from public.stock_outward_register(v_d + 1, v_d + 1, v_store, v_dal));
  end if;
  if (select array_agg(quantity order by quantity) from public.report_stock_inward_core(v_d + 1, v_d + 1, v_store, v_dal, v_none, null)) <> array[7]
     or (select array_agg(quantity order by quantity) from public.report_stock_outward_core(v_d, v_d, v_store, v_dal, v_none, null)) <> array[-1, -1] then
    raise exception 'Console 2''s register path on the wrong India day';
  end if;
  select to_jsonb(n) into v_r from public.stock_net_register(v_d + 1, v_d + 1, v_store, v_dal) n;
  if (v_r->>'opening')::int <> 3 or (v_r->>'inward')::int <> 7 or (v_r->>'outward')::int <> 5 or (v_r->>'closing')::int <> 5 then
    raise exception 'net register for 1 Apr: opening 3 (31 Mar: in 5, out 2), in 7, out 5: %', v_r;
  end if;
  select to_jsonb(n) into v_r from public.report_stock_net_core(v_d + 1, v_d + 1, v_store, v_dal, v_none, null) n;
  if (v_r->>'opening')::int <> 3 or (v_r->>'inward')::int <> 7 or (v_r->>'outward')::int <> 5 then
    raise exception 'Console 2''s net register for 1 Apr wrong: %', v_r;
  end if;
  raise notice 'C. stock registers OK';

  -- D. The assistants' figures ------------------------------------------------------------------------
  for v_n in 0 .. 1 loop
    v_r := public.ai_admin_period_figures(v_d + v_n, v_d + v_n, v_store);
    if (v_r->>'orders')::int <> 1 or (v_r->>'delivered')::int <> 1 or (v_r->>'failed_deliveries')::int <> 1 or (v_r->>'tickets_opened')::int <> 1
       or (v_r->>'lost_units')::int <> (case v_n when 0 then 1 else 3 end) or (v_r->>'ratings')::int <> 1 then
      raise exception 'period figures for % wrong: %', v_d + v_n, v_r;
    end if;
    v_r := public.ai_admin_sales(v_d + v_n, v_d + v_n, v_store);
    if (v_r->'totals'->>'orders')::int <> 1 then raise exception 'sales for % wrong: %', v_d + v_n, v_r->'totals'; end if;
    v_r := public.ai_admin_item_margins(v_d + v_n, v_d + v_n, v_store);
    if jsonb_array_length(v_r) <> 1 or (v_r->0->>'units')::int <> v_n + 1 then raise exception 'item margins for % wrong: %', v_d + v_n, v_r; end if;
    v_r := public.ai_admin_rider_performance(v_d + v_n, v_d + v_n, v_store);
    if (v_r->'totals'->>'delivered')::int <> 1 or (v_r->'totals'->>'failed')::int <> 1 then raise exception 'riders for % wrong: %', v_d + v_n, v_r->'totals'; end if;
    v_r := public.ai_admin_stock_lost(v_d + v_n, v_d + v_n, v_store);
    if (v_r->'totals'->>'units')::int <> (case v_n when 0 then 1 else 3 end) then raise exception 'stock lost for % wrong: %', v_d + v_n, v_r->'totals'; end if;
    v_r := public.ai_admin_ratings(v_d + v_n, v_d + v_n);
    if (v_r->>'ratings')::int <> 1 or (v_r->>'average')::numeric <> (case v_n when 0 then 5 else 2 end) then raise exception 'ratings for % wrong: %', v_d + v_n, v_r; end if;
    v_r := public.ai_admin_tickets(v_d + v_n, v_d + v_n);
    if (v_r->>'opened')::int <> 1 or v_r->'by_day'->0->>'day' <> (v_d + v_n)::text then raise exception 'tickets for % wrong: %', v_d + v_n, v_r; end if;
  end loop;
  v_r := public.ai_admin_register_explain(v_store, v_dal_code, v_d + 1, v_d + 1);
  if (select sum((k->>'lines')::int) from jsonb_array_elements(v_r->'by_kind') k) is distinct from 3 then
    raise exception 'the register explained for 1 Apr: in 7, the 00:30 sale and the damage: %', v_r;
  end if;
  raise notice 'D. assistants'' figures OK';

  -- E. The CA's Books: India months ---------------------------------------------------------------------
  v_r := public.books_sales_register(date '2025-03-01', v_store, null, null);
  v_r2 := public.books_sales_register(date '2025-04-01', v_store, null, null);
  if (v_r->'totals'->>'orders')::int <> 1 or (v_r2->'totals'->>'orders')::int <> 1
     or v_r->'orders'->0->>'date' is distinct from '2025-03-31' or v_r2->'orders'->0->>'date' is distinct from '2025-04-01' then
    raise exception 'books: the 23:30 sale in March, the 00:30 sale in April: % / %', v_r->'orders', v_r2->'orders';
  end if;
  raise notice 'E. books OK';

  -- F. Control room: looked for today = since midnight India time ------------------------------------
  select i.product_id, p.name into v_x, v_x_name from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and i.product_id <> v_dal order by p.name limit 1;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.inventory set quantity = 0, reserved = 0 where store_id = v_store and product_id = v_x;
  insert into public.analytics_events (session_id, app, event, store_id, product_id, created_at)
  select 'ist-days-' || g, 'app', 'product_view', v_store, v_x, core.ist_day_start() - interval '1 minute' from generate_series(1, 60) g;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if exists (select 1 from jsonb_array_elements(public.report_admin_control_room_core(null, null)->'items') it, jsonb_array_elements(it->'examples') e
              where it->>'kind' = 'wanted_out' and e->>'label' like v_x_name || ' · %') then
    raise exception 'control room: views from yesterday (23:59 India time) are not today''s';
  end if;
  insert into public.analytics_events (session_id, app, event, store_id, product_id, created_at)
  select 'ist-days-now-' || g, 'app', 'product_view', v_store, v_x, now() from generate_series(1, 60) g;
  if not exists (select 1 from jsonb_array_elements(public.report_admin_control_room_core(null, null)->'items') it, jsonb_array_elements(it->'examples') e
                  where it->>'kind' = 'wanted_out' and e->>'label' like v_x_name || ' · %') then
    raise exception 'control room: today''s views should show: %', public.report_admin_control_room_core(null, null);
  end if;
  raise notice 'F. control room OK';
end $$;
rollback;
