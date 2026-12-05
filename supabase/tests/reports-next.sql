-- Runs after smoke.sql (reports build, 0142). The morning page, the store scorecard and the What-if
-- page's database side, on stores and customers of this test's own: India-day and India-week
-- boundaries (a delivery at 23:30 and one at 00:05 India time, one at 00:10 the next day), the nine
-- numbers against the same day last week, red only past a level with its line on where and when, one
-- store's page, Console 2's lists, "Needs you today", the levels and targets (checks, log), the seven
-- scorecard measures and their colours, the What-if assumptions (edit, refuse, log, back to the seeds)
-- and tries (recorded by the AI service as its recommendations, saved, used under the admin) and the
-- grants. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.ord(p_store uuid, p_user uuid, p_created timestamptz, p_delivered timestamptz, p_promised timestamptz,
                                       p_total bigint, p_tip bigint default 0, p_status text default 'delivered', p_channel text default 'ten_min')
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, tip, payment_method, created_at, delivered_at, promised_at,
                             brand_id, legal_entity_id)
  select 'MRN' || upper(substr(md5(gen_random_uuid()::text), 1, 12)), p_user, s.id, p_channel, p_status::public.order_status, '{"line1": "Test"}'::jsonb, p_total - p_tip, p_total, p_tip, 'cod', p_created, p_delivered, p_promised,
         s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  return v;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900001');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_a uuid; v_b uuid; v_g uuid;
  u1 uuid; u2 uuid; u3 uuid;
  o1 uuid; o3 uuid; o4 uuid; o5 uuid; o6 uuid; o7 uuid; o9 uuid; o_next uuid; o_before uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid;
  v_prod uuid; v_batch uuid; v_ticket uuid; v_ticket2 uuid;
  d date := date '2026-11-10';           -- a Tuesday; the same day last week is 3 Nov
  v_mon date := (date_trunc('week', core.ist_today()::timestamp))::date - 7;   -- last whole week's Monday
  r jsonb; n jsonb; v_run jsonb; v_rec uuid;
  v_err text;
  v_total numeric;
begin
  if v_admin is null or v_staff is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ Setup: stores and customers of our own
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Morning A', 'MRA1', '1 Morning Road', 24.0, 89.0, 5000, '00:00', '00:00') returning id into v_a;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Morning B', 'MRB1', '2 Morning Road', 24.1, 89.1, 5000, '00:00', '00:00') returning id into v_b;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at)
  values ('Morning Godown', 'MRG1', '3 Godown Road', 24.2, 89.2, 30000, 'godown', 2880, '00:00', '00:00') returning id into v_g;
  insert into auth.users (phone) values ('919999904201') returning id into u1;
  insert into auth.users (phone) values ('919999904202') returning id into u2;
  insert into auth.users (phone) values ('919999904203') returning id into u3;
  insert into public.profiles (id, phone, role) values (u1, '919999904201', 'customer'), (u2, '919999904202', 'customer'), (u3, '919999904203', 'customer')
  on conflict (id) do nothing;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'Morning Curd', 'reports-next-curd', '400 g', 5000, 5000, array['https://img.test/reports-next-curd.jpg']) returning id into v_prod;
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_a, v_prod, 50000);

  -- Rows as other parts of the system leave them (their triggers and checks are not what is tested here).
  perform set_config('session_replication_role', 'replica', true);
  -- u2 is a customer from before; u3 ordered at B the same day last week.
  perform pg_temp.ord(v_b, u2, (d - 30 + time '12:00') at time zone 'Asia/Kolkata', (d - 30 + time '12:10') at time zone 'Asia/Kolkata', null, 20000);
  perform pg_temp.ord(v_b, u3, timestamptz '2026-11-03 11:50+05:30', timestamptz '2026-11-03 12:00+05:30', timestamptz '2026-11-03 12:05+05:30', 80000);
  -- The day at A: 23:30 India time counts on the day; 00:05 counts on the day; 00:10 the next day does not; 23:59 the day before does not.
  o1 := pg_temp.ord(v_a, u1, timestamptz '2026-11-10 23:20+05:30', timestamptz '2026-11-10 23:30+05:30', timestamptz '2026-11-10 23:40+05:30', 51000, 1000);
  o3 := pg_temp.ord(v_a, u2, timestamptz '2026-11-09 23:55+05:30', timestamptz '2026-11-10 00:05+05:30', timestamptz '2026-11-10 00:02+05:30', 30000);
  o4 := pg_temp.ord(v_a, u2, timestamptz '2026-11-10 19:05+05:30', timestamptz '2026-11-10 19:30+05:30', timestamptz '2026-11-10 19:20+05:30', 40000);
  o5 := pg_temp.ord(v_a, u1, timestamptz '2026-11-10 19:30+05:30', timestamptz '2026-11-10 19:40+05:30', timestamptz '2026-11-10 19:50+05:30', 20000);
  o6 := pg_temp.ord(v_a, u1, timestamptz '2026-11-10 18:55+05:30', timestamptz '2026-11-10 19:25+05:30', timestamptz '2026-11-10 19:10+05:30', 10000);
  o_next := pg_temp.ord(v_a, u3, timestamptz '2026-11-11 00:00+05:30', timestamptz '2026-11-11 00:10+05:30', timestamptz '2026-11-11 00:15+05:30', 99900);
  o_before := pg_temp.ord(v_a, u3, timestamptz '2026-11-09 23:50+05:30', timestamptz '2026-11-09 23:59+05:30', timestamptz '2026-11-10 00:05+05:30', 99900);
  o7 := pg_temp.ord(v_b, u3, timestamptz '2026-11-10 11:50+05:30', timestamptz '2026-11-10 12:00+05:30', timestamptz '2026-11-10 12:05+05:30', 30000);
  -- A failed delivery at A (cancelled; never delivered).
  o9 := pg_temp.ord(v_a, u3, timestamptz '2026-11-10 19:45+05:30', null, timestamptz '2026-11-10 20:00+05:30', 25000, 0, 'cancelled');
  insert into public.failed_deliveries (order_id, store_id, reason, goods, order_total, failed_at)
  values (o9, v_a, 'customer_not_responding', 'back_in_stock', 25000, timestamptz '2026-11-10 20:30+05:30');
  -- A missing-item claim on o4 (still waiting for a second person) and a refund on o1 (not for missing items).
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
  values ('TMRN1', u2, o4, (select category from public.support_playbooks limit 1), now(), timestamptz '2026-11-10 21:00+05:30') returning id into v_ticket;
  insert into public.support_approvals (ticket_id, amount, destination, rules, facts, requested_by, kind, created_at)
  values (v_ticket, 5000, 'wallet', '{}', '{}', v_admin, 'missing_items', timestamptz '2026-11-10 21:05+05:30');
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
  values ('TMRN2', u1, o1, (select category from public.support_playbooks limit 1), now(), timestamptz '2026-11-10 23:50+05:30') returning id into v_ticket2;
  insert into public.support_refunds (ticket_id, order_id, amount, destination, created_by, created_at)
  values (v_ticket2, o1, 2000, 'wallet', v_admin, timestamptz '2026-11-10 23:55+05:30');
  -- Wastage at A: 3 curds on the day (₹1,500 at cost), one more at 00:30 the next day (not counted).
  insert into public.stock_batches (store_id, product_id, received_at, quantity_received, quantity_left)
  values (v_a, v_prod, timestamptz '2026-11-01 10:00+05:30', 10, 0) returning id into v_batch;
  insert into public.throw_outs (store_id, product_id, batch_id, quantity, reason, arrived_at, days_held, recorded_at)
  values (v_a, v_prod, v_batch, 3, 'expired', timestamptz '2026-11-01 10:00+05:30', 9, timestamptz '2026-11-10 10:00+05:30'),
         (v_a, v_prod, v_batch, 1, 'expired', timestamptz '2026-11-01 10:00+05:30', 10, timestamptz '2026-11-11 00:30+05:30');
  -- Today's work at A: a purchase order due, a low-stock alert, and A paused as busy.
  insert into public.purchase_orders (supplier_id, store_id, status, expected_at)
  values (coalesce((select id from public.suppliers limit 1), gen_random_uuid()), v_a, 'sent', core.ist_today());
  insert into public.console_alerts (kind, store_id, product_id) values ('low_stock', v_a, v_prod);
  insert into public.store_busy_now (store_id, state) values (v_a, 'paused_busy')
  on conflict (store_id) do update set state = 'paused_busy';
  perform set_config('session_replication_role', 'origin', true);

  -- ============================================================ 1. The morning page
  -- Admins only.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_morning(d, null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Our three stores only (the smoke test's orders are in other stores): through the lists, as Console 2 would.
  r := public.report_morning_core(d, null, null, array[o1, o3, o4, o5, o6, o7, o9, o_next, o_before]);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if r->>'day' <> '2026-11-10' or r->>'compare_day' <> '2026-11-03' then raise exception 'days: %', r; end if;
  -- Orders: o1 (23:30), o3 (00:05), o4, o5, o6 at A and o7 at B; not 00:10 the next day nor 23:59 the day before.
  if (n->'orders'->>'value')::int <> 6 then raise exception 'orders: %', n->'orders'; end if;
  -- Last week: u3's order at B is not in the "only" list, so 0 here.
  if (n->'orders'->>'last')::int <> 0 then raise exception 'orders last week: %', n->'orders'; end if;
  -- Sales: totals less tips.
  if (n->'sales'->>'value')::bigint <> 50000 + 30000 + 40000 + 20000 + 10000 + 30000 then raise exception 'sales: %', n->'sales'; end if;
  if (n->'avg_basket'->>'value')::bigint <> round(180000 / 6.0) then raise exception 'average basket: %', n->'avg_basket'; end if;
  -- On time: o3, o4 and o6 late; o1, o5, o7 on time: 50 %, below 93: red, at A between 6 and 8 pm (2 of 3 late).
  if (n->'on_time'->>'value')::numeric <> 50.0 or not (n->'on_time'->>'red')::boolean then raise exception 'on time: %', n->'on_time'; end if;
  if n->'on_time'->'why'->>'kind' <> 'window' or (n->'on_time'->'why'->>'store_id')::uuid <> v_a or (n->'on_time'->'why'->>'from_hour')::int <> 18
     or (n->'on_time'->'why'->>'to_hour')::int <> 20 or (n->'on_time'->'why'->>'count')::int <> 2 or (n->'on_time'->'why'->>'of')::int <> 3 then
    raise exception 'on-time line: %', n->'on_time'->'why';
  end if;
  -- Problems: the missing-item claim, the refund and the failed delivery: 3, not above 8.
  if (n->'problems'->>'value')::int <> 3 or (n->'problems'->>'red')::boolean then raise exception 'problems: %', n->'problems'; end if;
  if r->'problems' <> '{"missing_items": 1, "refunds": 1, "failed_deliveries": 1}'::jsonb then raise exception 'problem parts: %', r->'problems'; end if;
  -- Customers within the list: u1 and u2 have no earlier delivered order in it (u2's is not listed): new;
  -- u3's 23:59 order the day before is: returning.
  if (n->'new_customers'->>'value')::int <> 2 or (n->'returning_customers'->>'value')::int <> 1 then
    raise exception 'customers: % / %', n->'new_customers', n->'returning_customers';
  end if;
  -- Wastage: with "only" lists nothing that belongs to no order.
  if (n->'wastage'->>'value')::bigint <> 0 then raise exception 'wastage with only: %', n->'wastage'; end if;
  -- True profit: the orders' own true profit added up.
  select sum(p.profit) into v_total from core.order_true_profit(array[o1, o3, o4, o5, o6, o7]) p;
  if (n->'true_profit'->>'value')::numeric <> v_total then raise exception 'true profit: % vs %', n->'true_profit', v_total; end if;
  -- Per store: A then B (by sales).
  if jsonb_array_length(r->'per_store') <> 2 or (r->'per_store'->0->>'store_id')::uuid <> v_a or (r->'per_store'->0->>'orders')::int <> 5
     or (r->'per_store'->0->>'problems')::int <> 3 or (r->'per_store'->1->>'on_time')::numeric <> 100 then
    raise exception 'per store: %', r->'per_store';
  end if;

  -- Store B's page, as an admin: last week's order counts; on time is fine; wastage none.
  r := public.admin_morning(d, v_b);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if (n->'orders'->>'value')::int <> 1 or (n->'orders'->>'last')::int <> 1 or (n->'sales'->>'last')::bigint <> 80000 then raise exception 'store B: %', n; end if;
  if (n->'returning_customers'->>'value')::int <> 1 or (n->'new_customers'->>'value')::int <> 0 then raise exception 'store B customers: %', n; end if;
  -- A store's own page: the totals' levels do not apply (true profit stays plain), on time does.
  if (n->'true_profit'->>'level_applies')::boolean or (n->'true_profit'->>'red')::boolean or not (n->'on_time'->>'level_applies')::boolean then
    raise exception 'levels on a store page: %', n;
  end if;

  -- Store A's page: wastage is the 3 curds of the day (₹1,500), not the one after midnight.
  r := public.admin_morning(d, v_a);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if (n->'wastage'->>'value')::bigint <> 150000 or (n->'orders'->>'value')::int <> 5 then raise exception 'store A: %', n; end if;
  -- Console 2's lists: leaving o1 out takes it out (and its refund).
  r := public.report_morning_core(d, v_a, array[o1], null);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if (n->'orders'->>'value')::int <> 4 or (n->'problems'->>'value')::int <> 2 or (n->'wastage'->>'value')::bigint <> 150000 then
    raise exception 'left out: %', n;
  end if;
  -- Needs you today at A: the missing-item claim waiting, the purchase order due, the low-stock item, A paused.
  r := public.admin_morning(d, v_a);
  if (select jsonb_object_agg(e->>'key', (e->>'count')::int) from jsonb_array_elements(r->'needs_you') e)
     <> '{"approvals": 1, "purchase_orders": 1, "low_stock": 1, "paused_stores": 1}'::jsonb then
    raise exception 'needs you: %', r->'needs_you';
  end if;
  if exists (select 1 from jsonb_array_elements(r->'needs_you') e where (e->>'count')::int = 0) then raise exception 'empty lines must hide'; end if;

  -- Levels: problems above 2 turns red with its window (the 6-8 pm missing item first: one each, earliest window).
  perform public.admin_set_morning_level('problems', 2);
  perform public.admin_set_morning_level('sales', 100000000);
  perform public.admin_set_morning_level('wastage', 100000);
  r := public.report_morning_core(d, null, null, array[o1, o3, o4, o5, o6, o7, o9]);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if not (n->'problems'->>'red')::boolean or n->'problems'->'why'->>'kind' <> 'window' or (n->'problems'->'why'->>'store_id')::uuid <> v_a
     or (n->'problems'->'why'->>'from_hour')::int <> 18 or (n->'problems'->'why'->>'count')::int <> 1 or (n->'problems'->'why'->>'of')::int <> 3 then
    raise exception 'problems line: %', n->'problems';
  end if;
  -- Sales below ₹10,00,000: the store with the lowest (nothing fell against last week within the list).
  if not (n->'sales'->>'red')::boolean or n->'sales'->'why'->>'kind' <> 'lowest' or (n->'sales'->'why'->>'store_id')::uuid <> v_b then
    raise exception 'sales line: %', n->'sales';
  end if;
  -- Without lists, store B's sales fell (₹800 last week to ₹300): the drop line names it.
  r := public.admin_morning(d, null);
  n := (select jsonb_object_agg(e->>'key', e) from jsonb_array_elements(r->'numbers') e);
  if n->'sales'->'why'->>'kind' = 'drop' and (n->'sales'->'why'->>'value')::numeric >= (n->'sales'->'why'->>'last')::numeric then
    raise exception 'a drop line must show a fall: %', n->'sales'->'why';
  end if;
  -- Wastage above ₹1,000: the store with most, and its item.
  if not (n->'wastage'->>'red')::boolean or (n->'wastage'->'why'->>'kind') <> 'most' then raise exception 'wastage line: %', n->'wastage'; end if;
  if (n->'wastage'->'why'->>'store_id')::uuid = v_a and n->'wastage'->'why'->>'item' <> 'Morning Curd' then raise exception 'wastage item: %', n->'wastage'->'why'; end if;
  -- An empty level: never red.
  perform public.admin_set_morning_level('problems', null);
  r := public.admin_morning(d, v_a);
  if (select (e->>'red')::boolean from jsonb_array_elements(r->'numbers') e where e->>'key' = 'problems') then raise exception 'no level, no red'; end if;
  -- Checks and the log.
  begin
    perform public.admin_set_morning_level('nonsense', 1);
    raise exception 'expected UNKNOWN_VALUE';
  exception when others then
    if sqlerrm <> 'UNKNOWN_VALUE' then raise; end if;
  end;
  begin
    perform public.admin_set_morning_level('on_time', 120);
    raise exception 'expected BAD_VALUE';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  if not exists (select 1 from public.admin_settings_log where setting = 'morning_levels' and admin_id = v_admin and after->>'key' = 'problems' and after ? 'level') then
    raise exception 'a level change must be in the settings log';
  end if;
  -- A future day is refused.
  begin
    perform public.admin_morning(core.ist_today() + 1, null);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- ============================================================ 2. The store scorecard (last whole India week)
  perform set_config('session_replication_role', 'replica', true);
  -- s1: placed Monday 10:00, packed 10:04 (4 min), on time; s2: packed in 6 min, late; s3: Sunday 23:00, packed in 5 min,
  -- delivered 23:50 India time (still that week); s4: delivered 00:10 on this week's Monday (not counted).
  s1 := pg_temp.ord(v_a, u1, (v_mon + time '10:00') at time zone 'Asia/Kolkata', (v_mon + time '10:15') at time zone 'Asia/Kolkata', (v_mon + time '10:20') at time zone 'Asia/Kolkata', 20000);
  s2 := pg_temp.ord(v_a, u2, (v_mon + time '11:00') at time zone 'Asia/Kolkata', (v_mon + time '11:30') at time zone 'Asia/Kolkata', (v_mon + time '11:20') at time zone 'Asia/Kolkata', 40000);
  s3 := pg_temp.ord(v_a, u3, (v_mon + 6 + time '23:00') at time zone 'Asia/Kolkata', (v_mon + 6 + time '23:50') at time zone 'Asia/Kolkata', (v_mon + 6 + time '23:55') at time zone 'Asia/Kolkata', 40000);
  s4 := pg_temp.ord(v_a, u3, (v_mon + 6 + time '23:50') at time zone 'Asia/Kolkata', (v_mon + 7 + time '00:10') at time zone 'Asia/Kolkata', (v_mon + 7 + time '00:20') at time zone 'Asia/Kolkata', 40000);
  insert into public.order_events (order_id, status, created_at) values
    (s1, 'ready', (v_mon + time '10:04') at time zone 'Asia/Kolkata'),
    (s2, 'ready', (v_mon + time '11:06') at time zone 'Asia/Kolkata'),
    (s3, 'ready', (v_mon + 6 + time '23:05') at time zone 'Asia/Kolkata'),
    (s4, 'ready', (v_mon + 6 + time '23:52') at time zone 'Asia/Kolkata');
  -- Lines: s1 one as ordered and one reduced; s2 one as ordered and one replaced (its substitute is not a line ordered); s3 one as ordered: 3 of 5.
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount, change) values
    (s1, v_prod, 'Curd', '400 g', 1, 10000, 10000, 10000, 10000, 0, null),
    (s1, v_prod, 'Curd', '400 g', 1, 10000, 10000, 10000, 10000, 0, 'reduced'),
    (s2, v_prod, 'Curd', '400 g', 1, 20000, 20000, 20000, 20000, 0, null),
    (s3, v_prod, 'Curd', '400 g', 1, 40000, 40000, 40000, 40000, 0, null);
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount, change)
  values (s2, v_prod, 'Curd (replaced)', '400 g', 1, 0, 20000, 0, 0, 0, 'substitute') returning id into v_batch;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount, substitute_for)
  values (s2, v_prod, 'Other curd', '400 g', 1, 20000, 20000, 20000, 20000, 0, v_batch);
  -- Item checks: 9 matched, 1 wrong item (and a typed count, which is not a check with an answer): 90 %.
  insert into public.order_check_log (order_id, store_id, how, outcome, at)
  select s1, v_a, 'scan', 'matched', (v_mon + time '10:02') at time zone 'Asia/Kolkata' from generate_series(1, 9);
  insert into public.order_check_log (order_id, store_id, how, outcome, at) values
    (s2, v_a, 'scan', 'wrong_item', (v_mon + time '11:03') at time zone 'Asia/Kolkata'),
    (s2, v_a, 'list', 'set', (v_mon + time '11:04') at time zone 'Asia/Kolkata');
  -- Wastage: one curd thrown out at ₹10 cost, against ₹1,000 of items sold that week.
  update public.inventory_costs set last_unit_cost = 1000 where store_id = v_a and product_id = v_prod;
  insert into public.throw_outs (store_id, product_id, batch_id, quantity, reason, arrived_at, days_held, recorded_at)
  values (v_a, v_prod, (select id from public.stock_batches where store_id = v_a and product_id = v_prod limit 1), 1, 'expired',
          (v_mon - 3 + time '10:00') at time zone 'Asia/Kolkata', 3, (v_mon + 2 + time '10:00') at time zone 'Asia/Kolkata');
  -- Cash: ₹500 collected on s1, ₹450 handed over: ₹50 difference.
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_at, collected_by, legal_entity_id)
  select s1, 'cod', 'cod', 50000, 'captured', 'cash', (v_mon + time '10:15') at time zone 'Asia/Kolkata', v_staff, o.legal_entity_id from public.orders o where o.id = s1;
  insert into public.cash_handovers (store_id, rider_id, amount, created_at) values (v_a, v_staff, 45000, (v_mon + time '22:00') at time zone 'Asia/Kolkata');
  -- Busy pauses: three times paused, one change between two pauses (not a new pause), one in this week (not counted).
  insert into public.store_busy_log (store_id, at, from_state, to_state, reason) values
    (v_a, (v_mon + time '19:00') at time zone 'Asia/Kolkata', 'normal', 'paused_busy', 'over_pause'),
    (v_a, (v_mon + time '19:10') at time zone 'Asia/Kolkata', 'paused_busy', 'paused_no_riders', 'no_riders'),
    (v_a, (v_mon + 1 + time '19:00') at time zone 'Asia/Kolkata', 'stretched', 'paused_busy', 'over_pause'),
    (v_a, (v_mon + 3 + time '20:00') at time zone 'Asia/Kolkata', 'normal', 'paused_no_riders', 'no_riders'),
    (v_a, (v_mon + 7 + time '20:00') at time zone 'Asia/Kolkata', 'normal', 'paused_busy', 'over_pause');
  perform set_config('session_replication_role', 'origin', true);

  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_store_scorecard(8, null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  r := public.admin_store_scorecard(8, v_a);
  if jsonb_array_length(r->'weeks') <> 8 or (r->'weeks'->>7)::date <> v_mon or (r->>'to')::date <> v_mon + 6 then raise exception 'weeks: %', r->'weeks'; end if;
  n := r->'stores'->0->'last';
  if (n->'packing_minutes'->>'value')::numeric <> 5.0 or n->'packing_minutes'->>'status' <> 'green' then raise exception 'packing: %', n; end if;
  if (n->'on_time_pct'->>'value')::numeric <> 66.7 or n->'on_time_pct'->>'status' <> 'red' then raise exception 'on time: %', n; end if;
  if (n->'fill_pct'->>'value')::numeric <> 60.0 or n->'fill_pct'->>'status' <> 'red' then raise exception 'fill: %', n; end if;
  if (n->'check_pct'->>'value')::numeric <> 90.0 or n->'check_pct'->>'status' <> 'red' then raise exception 'checks: %', n; end if;
  -- Items sold that week: 10000 + 10000 + 20000 + 0 + 20000 + 40000 = ₹1,000; ₹10 thrown out: 1 %.
  if (n->'wastage_pct'->>'value')::numeric <> 1.00 or n->'wastage_pct'->>'status' <> 'green' then raise exception 'wastage: %', n; end if;
  if (n->'cash_diff'->>'value')::numeric <> 5000 or n->'cash_diff'->>'status' <> 'green' then raise exception 'cash: %', n; end if;
  if (n->'busy_pauses'->>'value')::numeric <> 3 or n->'busy_pauses'->>'status' <> 'amber' then raise exception 'busy pauses: %', n; end if;
  if r->'stores'->0->'counts' <> '{"green": 3, "amber": 1, "red": 3}'::jsonb then raise exception 'counts: %', r->'stores'->0->'counts'; end if;
  if (r->'stores'->0->'weeks'->7->>'orders')::int <> 3 then raise exception 'orders that week: %', r->'stores'->0->'weeks'->7; end if;
  -- A godown has no busy pauses (no 10-minute orders).
  r := public.admin_store_scorecard(4, v_g);
  if jsonb_array_length(r->'weeks') <> 4 or r->'stores'->0->'last'->'busy_pauses'->>'value' is not null then raise exception 'godown: %', r; end if;
  -- Console 2's lists: s2 left out; cash differences need no lists.
  r := public.report_store_scorecard_core(8, v_a, array[s2], null);
  n := r->'stores'->0->'last';
  if (n->'on_time_pct'->>'value')::numeric <> 100 or n->'cash_diff'->>'value' is not null or not (r->>'lists')::boolean then raise exception 'with lists: %', n; end if;
  -- Targets: a stricter packing target turns it red; amber must be on the worse side.
  perform public.admin_set_scorecard_target('packing_minutes', 4, 4.5);
  r := public.admin_store_scorecard(8, v_a);
  if r->'stores'->0->'last'->'packing_minutes'->>'status' <> 'red' then raise exception 'packing after the new target: %', r->'stores'->0->'last'; end if;
  begin
    perform public.admin_set_scorecard_target('packing_minutes', 5, 4);
    raise exception 'expected BAD_VALUE';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  begin
    perform public.admin_set_scorecard_target('on_time_pct', 93, 95);
    raise exception 'expected BAD_VALUE';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  if not exists (select 1 from public.admin_settings_log where setting = 'scorecard_targets' and after->>'key' = 'packing_minutes') then
    raise exception 'a target change must be in the settings log';
  end if;
  r := public.admin_report_levels();
  if jsonb_array_length(r->'morning') <> 9 or jsonb_array_length(r->'scorecard') <> 12 then raise exception 'levels: %', r; end if;  -- b2bbill (0155): + the B2B shops' five targets

  -- ============================================================ 3. What-if: assumptions and runs
  -- Off until the owner switches it on (every AI feature starts off): the page says so, nothing is recorded.
  if (select mode from public.ai_features where key = 'what_if') <> 'off' or (public.admin_whatif_inputs()->>'open')::boolean then
    raise exception 'What-if must start off';
  end if;
  update public.ai_features set mode = 'admins_only' where key = 'what_if';
  r := public.admin_whatif_inputs();
  if not (r->>'open')::boolean or jsonb_array_length(r->'assumptions') <> 32 or r->'real'->'fees'->'ten_min'->>'delivery_fee' is null  -- b2bbill (0155): + four B2B; whatif (0177): + seven (van, bags, mornings)
     or not exists (select 1 from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_a and e->>'section' = 'ten_min') then
    raise exception 'inputs: %', r - 'categories';
  end if;
  if exists (select 1 from jsonb_array_elements(r->'assumptions') e where e->>'source' not in ('test_set', 'judgement')) then
    raise exception 'assumptions start from the test set or the owner''s judgement';
  end if;
  r := public.admin_whatif_set_assumptions(jsonb_build_object('fee_sensitivity', 4, 'basket_ten_min', jsonb_build_object('low', 25000, 'high', 65000),
                                                             'customers_per_area', jsonb_build_object('dark_store', 4000, 'godown', 20000, 'stores', jsonb_build_object(v_a::text, 3200))));
  if (select a.value from public.whatif_assumptions a where a.key = 'fee_sensitivity') <> '4'::jsonb
     or (select a.source from public.whatif_assumptions a where a.key = 'basket_ten_min') <> 'owner' then
    raise exception 'assumptions not saved';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'what_if_assumptions' and after->>'key' = 'fee_sensitivity') then
    raise exception 'an assumption change must be in the settings log';
  end if;
  foreach v_err in array array['{"fee_sensitivity": "a lot"}', '{"basket_ten_min": {"low": 50000, "high": 40000}}', '{"order_hours": [1, 2]}', '{"bag_share": 140}'] loop
    begin
      perform public.admin_whatif_set_assumptions(v_err::jsonb);
      raise exception 'expected BAD_VALUE for %', v_err;
    exception when others then
      if sqlerrm not like 'BAD_VALUE:%' then raise; end if;
    end;
  end loop;
  begin
    perform public.admin_whatif_set_assumptions('{"nonsense": 1}');
    raise exception 'expected UNKNOWN_VALUE';
  exception when others then
    if sqlerrm <> 'UNKNOWN_VALUE' then raise; end if;
  end;
  perform public.admin_whatif_reset_assumptions();
  if exists (select 1 from public.whatif_assumptions where value is distinct from seed or source <> seed_source) then
    raise exception 'back to the test set''s patterns';
  end if;

  -- A try: the What-if service (role ai_service) reads its inputs and records the try as its
  -- recommendation, as every AI service does; it cannot change the assumptions.
  execute 'set local role ai_service';
  perform public.admin_whatif_inputs();
  v_rec := public.ai_record_recommendation('what_if', 'what_if_change', 'fees',
    '{"label": "fee ₹25, free from ₹299", "weeks": 500, "on_assumptions": true, "change": {"type": "fees", "section": "ten_min", "store_id": null, "values": {"delivery_fee": 2500, "free_delivery_from": 29900}}}',
    '{"orders": {"low": 2890, "high": 3060, "now": 2840}}', 'whatif-sim', '1', 'pending', null, null, null, null, null, 'local', '[]');
  execute 'reset role';
  v_run := public.admin_whatif_run(v_rec);
  if v_run->>'label' <> 'fee ₹25, free from ₹299' or (v_run->>'saved')::boolean or v_run->>'version' <> '1' or (v_run->'results'->'orders'->>'low')::int <> 2890 then
    raise exception 'the try: %', v_run;
  end if;
  if jsonb_array_length(public.admin_whatif_runs()) <> 0 then raise exception 'a try is not saved until asked'; end if;
  perform public.admin_whatif_save_run(v_rec);
  perform public.admin_whatif_save_run(v_rec);
  if jsonb_array_length(public.admin_whatif_runs()) <> 1 then raise exception 'saved ideas'; end if;
  -- Used in Pricing and margins: the recommendation accepted under the admin.
  r := public.admin_whatif_mark_used(v_rec);
  if r->>'used_at' is null or (select (status, decided_by) from public.ai_recommendations where id = v_rec) is distinct from ('accepted'::text, v_admin) then
    raise exception 'used: %', r;
  end if;
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('what_if', 'what_if_change', 'riders', '{"label": "one more rider", "weeks": 100, "change": {"type": "riders"}}',
    '{"orders": {}}', 'whatif-sim', '1', 'pending', null, null, null, null, null, 'local', '[]');
  execute 'reset role';
  begin
    perform public.admin_whatif_mark_used(v_rec);
    raise exception 'expected NOT_A_PRICE';
  exception when others then
    if sqlerrm <> 'NOT_A_PRICE' then raise; end if;
  end;
  perform public.admin_whatif_save_run(v_rec);
  if public.admin_whatif_delete_runs(array[v_rec]) <> 1 then raise exception 'delete from saved ideas'; end if;
  if jsonb_array_length(public.admin_whatif_runs()) <> 1 then raise exception 'deleted ideas leave the list'; end if;
  if not exists (select 1 from public.ai_recommendations where id = v_rec) then raise exception 'the record of what was tried stays'; end if;
  begin
    perform public.admin_whatif_save_run(gen_random_uuid());
    raise exception 'expected NOT_FOUND';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  if not exists (select 1 from public.ai_features where key = 'what_if' and route = '{local}') then
    raise exception 'what_if must be registered (local)';
  end if;

  -- ============================================================ 4. Grants
  if has_function_privilege('anon', 'public.admin_morning(date, uuid)', 'execute')
     or has_function_privilege('anon', 'public.admin_whatif_inputs()', 'execute')
     or not has_function_privilege('ai_service', 'public.admin_whatif_inputs()', 'execute')
     or has_function_privilege('ai_service', 'public.admin_whatif_set_assumptions(jsonb)', 'execute')
     or has_function_privilege('ai_service', 'public.admin_whatif_save_run(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.report_morning_core(date, uuid, uuid[], uuid[])', 'execute')
     or has_function_privilege('authenticated', 'public.report_store_scorecard_core(integer, uuid, uuid[], uuid[])', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_store_scorecard(integer, uuid)', 'execute')
     or has_table_privilege('authenticated', 'public.whatif_runs', 'select')
     or has_table_privilege('authenticated', 'public.morning_levels', 'update') then
    raise exception 'grants';
  end if;
  raise notice 'reports-next OK';
end $$;
rollback;
