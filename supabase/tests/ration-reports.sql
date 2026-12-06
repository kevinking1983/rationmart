-- reports build (0192): next-level review points 153, 155 and 157. Runs after smoke.sql; everything is rolled back.
-- 1. Point 153, the monthly ration scorecard: the families whose first order was in a month and how many ordered again
--    in each of the next 12 months; each month's families in the three bands of the 17 staple groups (and none);
--    cancelled and B2B orders never count; the store filter; Console 2's lists; admins only.
-- 2. Point 155, complaints per 100 units sold: per product, supplier (through the batch the sale took) and store, by
--    type; the complaint line (above 2 per 100 once 50 are sold) and its settings (admins, in range, logged); a
--    duplicate complaint is counted once; Console 2's lists; the line in Needs you today; nothing else changes.
-- 3. Point 157, where people want us: a location check that finds no store notes its rough cell, day and section
--    once (visitors and customers; never a business or staff; only inside India; at most 5,000 cells a day; a
--    read-only call still answers); the answers do not change; the Console's map (cells, waitlist spots, today's
--    orders per store area, Console 2's lists); admins only.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else json_build_object('role', 'authenticated')::text end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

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

-- An order as the server leaves it (written with the triggers off, as opsreports.sql does).
create function pg_temp.ord(p_number text, p_store uuid, p_user uuid, p_status text, p_channel text, p_created timestamptz,
                            p_delivered timestamptz default null)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, payment_method,
                             created_at, delivered_at, brand_id, legal_entity_id)
  select p_number, p_user, s.id, p_channel, p_status::public.order_status, '{"line1": "1 Report Road"}'::jsonb,
         10000, 10000, 'cod', p_created, p_delivered, s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  return v;
end;
$$;

create function pg_temp.line(p_order uuid, p_product uuid, p_qty integer) returns uuid language sql as $$
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, mrp, unit_price, tax_amount, taxable_value, line_total)
  select p_order, p.id, p.name, p.unit_label, p_qty, p.mrp, p.price, 0, p.price * p_qty, p.price * p_qty from public.products p where p.id = p_product
  returning id;
$$;

-- A product of our own on a shelf of a staple group (null: a shelf of no group).
create function pg_temp.product(p_slug text, p_group text) returns uuid language sql as $$
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (coalesce((select g.category_id from core.notify_category_groups() g where g.group_key = p_group order by g.category_id limit 1),
                   (select c.id from public.categories c where not exists (select 1 from core.notify_category_groups() g where g.category_id = c.id) order by c.id limit 1)),
          'RR ' || p_slug, 'rr-' || p_slug, '1 pc', 1000, 1000, 0, '0000')
  returning id;
$$;

create function pg_temp.month_at(p_ago integer, p_day integer default 5) returns timestamptz language sql as $$
  select ((date_trunc('month', core.ist_today()::timestamp) - make_interval(months => p_ago))::date + (p_day - 1) + time '11:00') at time zone 'Asia/Kolkata';
$$;

create temp table rx (k text primary key, id uuid);
grant all on rx to authenticated, anon;

-- ============================================================ Setup
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_store uuid; v_gd uuid; v_rt uuid;
  v uuid;
  v_k text;
begin
  if v_admin is null or v_staff is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Report Dark Store', 'RRD1', '1 Report Road', 24.50, 71.50, 3000, 'dark_store', '00:00', '00:00') returning id into v_store;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at)
  values ('Report Godown', 'RRG1', '2 Report Road', 24.60, 71.60, 3000, 'godown', 2880, '00:00', '00:00') returning id into v_gd;
  v_rt := (select id from public.stores where kind = 'retailer' order by code limit 1);
  insert into rx values ('admin', v_admin), ('staff', v_staff), ('store', v_store), ('gd', v_gd), ('rt', v_rt);
  -- Families: full (10 groups), part (5), topping (2), none (no staple), a business.
  foreach v_k in array array['full', 'part', 'topping', 'none', 'biz', 'shopper', 'bizuser'] loop
    insert into auth.users (phone) values ('91999991' || lpad((array_position(array['full', 'part', 'topping', 'none', 'biz', 'shopper', 'bizuser'], v_k))::text, 4, '7')) returning id into v;
    update public.profiles set role = 'customer', full_name = 'RR ' || v_k where id = v;
    insert into rx values (v_k, v);
  end loop;
  insert into public.business_profiles (user_id, business_name, gstin, business_type) values ((select id from rx where k = 'bizuser'), 'RR Kirana', ' 29abcde 1234f1zw', 'kirana');
  -- One product in each staple group, one on a shelf of no group.
  for v_k in select key from public.notify_item_groups loop
    insert into rx values ('g_' || v_k, pg_temp.product('g-' || replace(v_k, '_', '-'), v_k));
  end loop;
  insert into rx values ('plain', pg_temp.product('plain', null));
end $$;

-- ============================================================ 1. Point 153: the monthly ration scorecard
do $$
declare
  v_admin uuid := (select id from rx where k = 'admin');
  v_staff uuid := (select id from rx where k = 'staff');
  v_store uuid := (select id from rx where k = 'store');
  v_this date := date_trunc('month', core.ist_today()::timestamp)::date;
  o uuid; o_last uuid;
  g text;
  n integer := 0;
  r jsonb; c jsonb; b jsonb;
begin
  perform set_config('session_replication_role', 'replica', true);
  -- Two months ago: every family's first order. full buys 10 groups, part 5, topping 2, none only a plain item.
  o := pg_temp.ord('RR-F1', v_store, (select id from rx where k = 'full'), 'delivered', 'ten_min', pg_temp.month_at(2));
  for g in select key from public.notify_item_groups order by sort_order limit 10 loop
    perform pg_temp.line(o, (select id from rx where k = 'g_' || g), 1);
  end loop;
  o := pg_temp.ord('RR-P1', v_store, (select id from rx where k = 'part'), 'delivered', 'ten_min', pg_temp.month_at(2));
  for g in select key from public.notify_item_groups order by sort_order limit 5 loop
    perform pg_temp.line(o, (select id from rx where k = 'g_' || g), 2);
  end loop;
  -- The same group twice counts once.
  o := pg_temp.ord('RR-T1', v_store, (select id from rx where k = 'topping'), 'delivered', 'two_day', pg_temp.month_at(2));
  perform pg_temp.line(o, (select id from rx where k = 'g_milk'), 1);
  perform pg_temp.line(o, (select id from rx where k = 'g_bread_eggs'), 1);
  o := pg_temp.ord('RR-T2', v_store, (select id from rx where k = 'topping'), 'delivered', 'ten_min', pg_temp.month_at(2, 9));
  perform pg_temp.line(o, (select id from rx where k = 'g_milk'), 3);
  o := pg_temp.ord('RR-N1', v_store, (select id from rx where k = 'none'), 'delivered', 'ten_min', pg_temp.month_at(2));
  perform pg_temp.line(o, (select id from rx where k = 'plain'), 1);
  -- A taken-off line (0 units) does not count.
  perform pg_temp.line(o, (select id from rx where k = 'g_rice'), 0);
  -- Last month: full and part order again; topping's order was cancelled. This month: full again.
  o := pg_temp.ord('RR-F2', v_store, (select id from rx where k = 'full'), 'delivered', 'ten_min', pg_temp.month_at(1));
  perform pg_temp.line(o, (select id from rx where k = 'g_rice'), 1);
  o := pg_temp.ord('RR-P2', v_store, (select id from rx where k = 'part'), 'delivered', 'ten_min', pg_temp.month_at(1));
  perform pg_temp.line(o, (select id from rx where k = 'g_rice'), 1);
  o := pg_temp.ord('RR-T3', v_store, (select id from rx where k = 'topping'), 'cancelled', 'ten_min', pg_temp.month_at(1));
  perform pg_temp.line(o, (select id from rx where k = 'g_rice'), 1);
  o_last := pg_temp.ord('RR-F3', v_store, (select id from rx where k = 'full'), 'placed', 'ten_min', pg_temp.month_at(0, 1));
  perform pg_temp.line(o_last, (select id from rx where k = 'g_oil_ghee'), 1);
  -- A business's order at the store never counts.
  o := pg_temp.ord('RR-B1', v_store, (select id from rx where k = 'biz'), 'delivered', 'b2b', pg_temp.month_at(2));
  perform pg_temp.line(o, (select id from rx where k = 'g_rice'), 1);
  perform set_config('session_replication_role', 'origin', true);
  insert into rx values ('o_last', o_last);

  -- Admins only.
  perform pg_temp.act(v_staff);
  perform pg_temp.refused('select public.admin_ration_scorecard(null, null)', 'FORBIDDEN');
  if has_function_privilege('authenticated', 'public.report_ration_scorecard_core(date, uuid, uuid[], uuid[])', 'execute') then
    raise exception 'scorecard: the core is open to logins';
  end if;
  perform pg_temp.act(v_admin);
  r := public.admin_ration_scorecard(null, v_store);
  if (r->>'month')::date <> v_this or jsonb_array_length(r->'months') <> 12 or (r->>'groups')::int <> 17 or (r->>'lists')::boolean then
    raise exception 'scorecard: the months: %', r - 'cohorts' - 'bands';
  end if;
  -- (1) The families whose first order was two months ago: 4 (the business is not one); 2 again last month, 1 this
  -- month, the months after not begun.
  c := (select x from jsonb_array_elements(r->'cohorts') x where (x->>'month')::date = (v_this - interval '2 months')::date);
  if (c->>'families')::int <> 4 or (c->'again'->>0)::int <> 2 or (c->'again'->>1)::int <> 1 or c->'again'->2 <> 'null'::jsonb
     or jsonb_array_length(c->'again') <> 12 then
    raise exception 'scorecard: the cohort: %', c;
  end if;
  if exists (select 1 from jsonb_array_elements(r->'cohorts') x where (x->>'month')::date <> (v_this - interval '2 months')::date and (x->>'families')::int > 0) then
    raise exception 'scorecard: families in other months: %', r->'cohorts';
  end if;
  -- (2) Two months ago, the bands: full 1, part 1, topping up 1, none 1.
  b := (select x from jsonb_array_elements(r->'bands') x where (x->>'month')::date = (v_this - interval '2 months')::date);
  if (b->>'families')::int <> 4 or (b->>'full_ration')::int <> 1 or (b->>'part')::int <> 1 or (b->>'topping_up')::int <> 1 or (b->>'none')::int <> 1 then
    raise exception 'scorecard: the bands two months ago: %', b;
  end if;
  if (b->>'avg_groups')::numeric <> 4.3 then raise exception 'scorecard: the average groups: %', b; end if;
  -- Last month: full and part, each with 1 group (topping's order was cancelled).
  b := (select x from jsonb_array_elements(r->'bands') x where (x->>'month')::date = (v_this - interval '1 month')::date);
  if (b->>'families')::int <> 2 or (b->>'topping_up')::int <> 2 then raise exception 'scorecard: last month: %', b; end if;
  -- An earlier month chosen: it is the last one shown; a later one is this month.
  r := public.admin_ration_scorecard((v_this - interval '1 month')::date, v_store);
  if (r->>'month')::date <> (v_this - interval '1 month')::date or (r->'months'->>11)::date <> (r->>'month')::date then raise exception 'scorecard: an earlier month: %', r->'months'; end if;
  if (public.admin_ration_scorecard((v_this + interval '3 months')::date, v_store)->>'month')::date <> v_this then raise exception 'scorecard: a later month'; end if;
  perform pg_temp.refused('select public.admin_ration_scorecard(date ''2019-01-01'', null)', 'BAD_REQUEST');
  -- Another store: none of these families.
  r := public.admin_ration_scorecard(null, (select id from rx where k = 'gd'));
  if exists (select 1 from jsonb_array_elements(r->'cohorts') x where (x->>'families')::int > 0) then raise exception 'scorecard: the store filter'; end if;
  perform pg_temp.act(null);

  -- Console 2's lists: without this month's order, nobody of the cohort ordered this month; with only it, full is a
  -- family of this month (its first order within the list).
  r := public.report_ration_scorecard_core(null, v_store, array[o_last], null);
  c := (select x from jsonb_array_elements(r->'cohorts') x where (x->>'month')::date = (v_this - interval '2 months')::date);
  if not (r->>'lists')::boolean or (c->'again'->>1)::int <> 0 then raise exception 'scorecard: left out: %', c; end if;
  r := public.report_ration_scorecard_core(null, v_store, null, array[o_last]);
  c := (select x from jsonb_array_elements(r->'cohorts') x where (x->>'month')::date = v_this);
  b := (select x from jsonb_array_elements(r->'bands') x where (x->>'month')::date = v_this);
  if (c->>'families')::int <> 1 or (b->>'families')::int <> 1 or (b->>'topping_up')::int <> 1 then raise exception 'scorecard: only: %, %', c, b; end if;
end $$;

-- ============================================================ 2. Point 155: complaints per 100 units sold
do $$
declare
  v_admin uuid := (select id from rx where k = 'admin');
  v_staff uuid := (select id from rx where k = 'staff');
  v_store uuid := (select id from rx where k = 'store');
  v_user uuid := (select id from rx where k = 'shopper');
  v_bad uuid := (select id from rx where k = 'g_dals');      -- 60 sold, 3 complained: 5 per 100, above the line
  v_ok uuid := (select id from rx where k = 'g_atta');       -- 60 sold, 1 complained: 1.67 per 100
  v_few uuid := (select id from rx where k = 'g_spices');    -- 10 sold, 5 complained: too few sold for the line
  v_sup uuid; v_po uuid; v_in uuid; v_batch uuid; v_in2 uuid; v_batch2 uuid;
  v_at timestamptz := now() - interval '3 days';
  o uuid; o_bad uuid; i uuid; i_ok uuid; t uuid; m uuid;
  n integer;
  r jsonb; x jsonb; v_before jsonb;
begin
  perform set_config('session_replication_role', 'replica', true);
  insert into public.suppliers (name) values ('RR Pulses Traders') returning id into v_sup;
  insert into public.purchase_orders (po_number, supplier_id, store_id, status) values ('PO-RR-1', v_sup, v_store, 'received') returning id into v_po;
  -- The dals came in one supplier delivery (its Influx ID and batch); the atta was added by hand (no supplier).
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, reference, influx_id, created_at)
  values (v_store, v_bad, 'intake', 100, 100, 'PO-RR-1 · bill 7', 'IN-RRD1-TEST-1', v_at - interval '1 day') returning id into v_in;
  insert into public.stock_batches (store_id, product_id, quantity_received, quantity_left, source_movement_id, received_at)
  values (v_store, v_bad, 100, 40, v_in, v_at - interval '1 day') returning id into v_batch;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, reference, influx_id, created_at)
  values (v_store, v_ok, 'opening', 100, 100, null, 'IN-RRD1-TEST-2', v_at - interval '1 day') returning id into v_in2;
  insert into public.stock_batches (store_id, product_id, quantity_received, quantity_left, source_movement_id, received_at)
  values (v_store, v_ok, 100, 40, v_in2, v_at - interval '1 day') returning id into v_batch2;
  -- Twelve delivered orders, each with 5 dals and 5 atta (60 each); two with 5 spices (10).
  for n in 1 .. 12 loop
    o := pg_temp.ord('RR-C' || n, v_store, v_user, 'delivered', case when n % 2 = 0 then 'two_day' else 'ten_min' end, v_at, v_at + interval '1 hour');
    i := pg_temp.line(o, v_bad, 5);
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, reference, created_at)
    values (v_store, v_bad, 'sale', -5, 100 - 5 * n, 'RR-C' || n, v_at + interval '1 minute') returning id into m;
    insert into public.batch_allocations (movement_id, batch_id, quantity) values (m, v_batch, -5);
    i_ok := pg_temp.line(o, v_ok, 5);
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, reference, created_at)
    values (v_store, v_ok, 'sale', -5, 100 - 5 * n, 'RR-C' || n, v_at + interval '1 minute') returning id into m;
    insert into public.batch_allocations (movement_id, batch_id, quantity) values (m, v_batch2, -5);
    if n <= 2 then perform pg_temp.line(o, v_few, 5); end if;
    if n = 1 then
      o_bad := o;
      -- Two dals damaged (and the same two named again in a duplicate ticket: counted once), one atta missing.
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
      values ('RRT-1', v_user, o, 'damaged_item', now(), v_at + interval '2 hours') returning id into t;
      insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (t, i, 2);
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
      values ('RRT-2', v_user, o, 'quality', now(), v_at + interval '3 hours') returning id into t;
      insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (t, i, 2);
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
      values ('RRT-3', v_user, o, 'missing_item', now(), v_at + interval '2 hours') returning id into t;
      insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (t, i_ok, 1);
      -- The spices: 5 stale (the freshness promise), and a late-delivery ticket names no items.
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
      values ('RRT-4', v_user, o, 'freshness', now(), v_at + interval '2 hours') returning id into t;
      insert into public.support_ticket_items (ticket_id, order_item_id, quantity)
      select t, oi.id, 5 from public.order_items oi where oi.order_id = o and oi.product_id = v_few;
    elsif n = 2 then
      -- One dal of the wrong kind; the complaint names more than the line had: counted up to the line.
      insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
      values ('RRT-5', v_user, o, 'wrong_item', now(), v_at + interval '2 hours') returning id into t;
      insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (t, i, 1);
    end if;
  end loop;
  -- A business order of dals with a complaint never counts; an order not delivered yet neither.
  o := pg_temp.ord('RR-CB', v_store, (select id from rx where k = 'biz'), 'delivered', 'b2b', v_at, v_at + interval '1 hour');
  i := pg_temp.line(o, v_bad, 50);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
  values ('RRT-6', (select id from rx where k = 'biz'), o, 'shop_issue', now(), v_at + interval '2 hours') returning id into t;
  insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (t, i, 50);
  o := pg_temp.ord('RR-CP', v_store, v_user, 'packing', 'ten_min', now());
  perform pg_temp.line(o, v_bad, 50);
  perform set_config('session_replication_role', 'origin', true);
  insert into rx values ('o_bad', o_bad), ('sup', v_sup);

  -- Settings: admins only, in range, logged under the admin.
  perform pg_temp.act(v_staff);
  perform pg_temp.refused('select public.admin_complaints_report(null, null, null)', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_complaint_settings()', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_set_complaint_settings(3, 50)', 'FORBIDDEN');
  perform pg_temp.act(v_admin);
  x := public.admin_complaint_settings();
  if (x->>'line_per_100')::numeric <> 2 or (x->>'min_sold')::int <> 50 then raise exception 'complaints: the starting settings: %', x; end if;
  perform pg_temp.refused('select public.admin_set_complaint_settings(0, 50)', 'BAD_REQUEST');
  perform pg_temp.refused('select public.admin_set_complaint_settings(2, 0)', 'BAD_REQUEST');
  perform pg_temp.refused('select public.admin_complaints_report(current_date, current_date - 1, null)', 'BAD_REQUEST');

  -- The report, the last 30 days at the store.
  r := public.admin_complaints_report(null, null, v_store);
  if (r->>'to')::date <> core.ist_today() or (r->>'from')::date <> core.ist_today() - 29 or (r->>'lists')::boolean then raise exception 'complaints: the dates: %', r - 'products' - 'suppliers' - 'stores'; end if;
  -- Sold: 60 + 60 + 10 = 130; complained: dals 2 + 1, atta 1, spices 5 = 9.
  if (r->'totals'->>'sold')::int <> 130 or (r->'totals'->>'complained')::int <> 9 or (r->'totals'->>'per_100')::numeric <> 6.92 then
    raise exception 'complaints: totals: %', r->'totals';
  end if;
  if r->'totals'->'types' <> '{"damaged": 2, "stale": 5, "wrong": 1, "missing": 1, "quality": 0}'::jsonb then raise exception 'complaints: types: %', r->'totals'->'types'; end if;
  -- Worst first: the dals above the line first, then the spices (50 per 100, too few sold), then the atta.
  if jsonb_array_length(r->'products') <> 3 or (r->'products'->0->>'product_id')::uuid <> v_bad or (r->'products'->1->>'product_id')::uuid <> v_few
     or (r->'products'->2->>'product_id')::uuid <> v_ok then
    raise exception 'complaints: products order: %', r->'products';
  end if;
  x := r->'products'->0;
  if (x->>'sold')::int <> 60 or (x->>'complained')::int <> 3 or (x->>'per_100')::numeric <> 5 or not (x->>'above')::boolean
     or (x->>'orders')::int <> 2 or x->'types' <> '{"damaged": 2, "stale": 0, "wrong": 1, "missing": 0, "quality": 0}'::jsonb then
    raise exception 'complaints: the dals: %', x;
  end if;
  if (r->'products'->1->>'above')::boolean or (r->'products'->2->>'above')::boolean or (r->>'products_above')::int <> 1 then
    raise exception 'complaints: only the dals are above the line: %', r->'products';
  end if;
  -- Suppliers, worst first: "No supplier on record" (the atta and spices, added by hand: 6 of 70, 8.57) and the dals'
  -- supplier, through the batch of its delivery (3 of 60, 5 per 100); both above the line.
  x := r->'suppliers'->1;
  if jsonb_array_length(r->'suppliers') <> 2 or (x->>'supplier_id')::uuid <> v_sup or (x->>'sold')::int <> 60 or (x->>'complained')::int <> 3
     or (x->>'per_100')::numeric <> 5 or not (x->>'above')::boolean or x->>'name' <> 'RR Pulses Traders' then
    raise exception 'complaints: suppliers: %', r->'suppliers';
  end if;
  x := r->'suppliers'->0;
  if x->>'supplier_id' is not null or x->>'name' <> 'No supplier on record' or (x->>'sold')::int <> 70 or (x->>'complained')::int <> 6
     or (x->>'per_100')::numeric <> 8.57 then
    raise exception 'complaints: no supplier: %', x;
  end if;
  if jsonb_array_length(r->'stores') <> 1 or (r->'stores'->0->>'code') <> 'RRD1' or (r->'stores'->0->>'sold')::int <> 130 or not (r->'stores'->0->>'above')::boolean then
    raise exception 'complaints: stores: %', r->'stores';
  end if;
  -- Dates before the deliveries: nothing.
  r := public.admin_complaints_report(core.ist_today() - 60, core.ist_today() - 40, v_store);
  if (r->'totals'->>'sold')::int <> 0 or jsonb_array_length(r->'products') <> 0 then raise exception 'complaints: other dates: %', r->'totals'; end if;

  -- Needs you today: "1 product above the complaint line", under Stock, to the report filtered to the store.
  x := (select l from jsonb_array_elements(public.admin_needs_you_today(v_store)->'lines') l where l->>'key' = 'complaints_above');
  if x is null or (x->>'count')::int <> 1 or x->>'group' <> 'stock' or x->>'href' <> '/reports/complaints?store=' || v_store then
    raise exception 'complaints: the Needs you today line: %', x;
  end if;

  -- The line lowered to 1.5 per 100: the atta (1.67) is above it too; logged under the admin. Then back.
  v_before := (select to_jsonb(p) - 'updated_at' from public.products p where p.id = v_bad);
  x := public.admin_set_complaint_settings(1.5, 50);
  if (x->>'line_per_100')::numeric <> 1.5 then raise exception 'complaints: settings saved: %', x; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'complaint_settings' and admin_id = v_admin
                   and (after->>'line_per_100')::numeric = 1.5 and (before->>'line_per_100')::numeric = 2) then
    raise exception 'complaints: the change is not in the settings log under the admin';
  end if;
  if (public.admin_complaints_report(null, null, v_store)->>'products_above')::int <> 2 then raise exception 'complaints: the lower line'; end if;
  if (select (l->>'count')::int from jsonb_array_elements(public.admin_needs_you_today(v_store)->'lines') l where l->>'key' = 'complaints_above') <> 2 then
    raise exception 'complaints: Needs you today follows the setting';
  end if;
  perform public.admin_set_complaint_settings(2, 50);
  -- Nothing automatic: the product is as it was.
  if (select to_jsonb(p) - 'updated_at' from public.products p where p.id = v_bad) <> v_before then raise exception 'complaints: the product changed'; end if;
  perform pg_temp.act(null);

  -- Console 2's lists: without the order with the dals' damage, 55 dals sold and 1 complained (1.82 per 100).
  r := public.report_complaints_core(null, null, v_store, array[o_bad], null);
  x := (select p from jsonb_array_elements(r->'products') p where (p->>'product_id')::uuid = v_bad);
  if not (r->>'lists')::boolean or (x->>'sold')::int <> 55 or (x->>'complained')::int <> 1 or (x->>'above')::boolean then
    raise exception 'complaints: left out: %', x;
  end if;
  r := public.report_complaints_core(null, null, v_store, null, array[o_bad]);
  if (r->'totals'->>'sold')::int <> 15 or (r->'totals'->>'complained')::int <> 8 then raise exception 'complaints: only: %', r->'totals'; end if;
end $$;

-- ============================================================ 3. Point 157: where people want us
do $$
declare
  v_admin uuid := (select id from rx where k = 'admin');
  v_staff uuid := (select id from rx where k = 'staff');
  v_store uuid := (select id from rx where k = 'store');
  v_cust uuid := (select id from rx where k = 'shopper');
  v_biz uuid := (select id from rx where k = 'bizuser');
  v_cells integer;
  r jsonb; x jsonb;
  o uuid;
begin
  -- Only our two stores serve anywhere (rolled back): the dark store around (24.50, 71.50), the godown around (24.60, 71.60).
  update public.stores set service_area = null, service_radius_m = 1 where id not in (v_store, (select id from rx where k = 'gd'));
  delete from public.out_of_area_checks;

  -- A visitor (no login) far from both: no answer, and the cell noted once for each section.
  perform pg_temp.act(null);
  set local role anon;
  if exists (select 1 from public.serving_locations(25.0001, 72.0001)) or exists (select 1 from public.serving_store(25.0001, 72.0001)) then
    raise exception 'map: a store answered far away';
  end if;
  perform public.serving_locations(25.0003, 72.0002);  -- the same cell again (about 30 m away)
  reset role;
  if (select count(*) from public.out_of_area_checks) <> 2
     or (select array_agg(section order by section) from public.out_of_area_checks) <> array['ten_min', 'two_day']
     or exists (select 1 from public.out_of_area_checks where day <> core.ist_today() or cell_lat <> floor(25.0001 / 0.0045) or cell_lng <> floor(72.0001 / 0.0045)) then
    raise exception 'map: the visitor''s cell: %', (select jsonb_agg(c) from public.out_of_area_checks c);
  end if;
  if has_table_privilege('anon', 'public.out_of_area_checks', 'select') or has_table_privilege('authenticated', 'public.out_of_area_checks', 'select') then
    raise exception 'map: the cells are readable by apps';
  end if;
  -- Inside the dark store's area but no godown here: the answer is as before, and only 2-day is noted.
  if (select code from public.serving_locations(24.5001, 71.5001) where channel = 'ten_min') <> 'RRD1'
     or (select count(*) from public.serving_locations(24.5001, 71.5001)) <> 1 or (select code from public.serving_store(24.5001, 71.5001)) <> 'RRD1' then
    raise exception 'map: the answer changed';
  end if;
  if (select array_agg(section) from public.out_of_area_checks where cell_lat = floor(24.5001 / 0.0045)) <> array['two_day'] then
    raise exception 'map: inside the dark store''s area: %', (select jsonb_agg(c) from public.out_of_area_checks c);
  end if;
  -- A customer far away: noted (another cell). A business, staff, a point outside India: nothing.
  perform pg_temp.act(v_cust);
  perform public.serving_store(25.1, 72.1);
  perform pg_temp.act(v_biz);
  perform public.serving_locations(25.2, 72.2);
  perform pg_temp.act(v_staff);
  perform public.serving_locations(25.3, 72.3);
  perform pg_temp.act(null);
  perform public.serving_locations(51.5, -0.1);
  if (select count(*) from public.out_of_area_checks) <> 4 or not exists (select 1 from public.out_of_area_checks where cell_lat = floor(25.1 / 0.0045) and section = 'ten_min') then
    raise exception 'map: who is noted: %', (select jsonb_agg(c) from public.out_of_area_checks c);
  end if;
  -- At most 5,000 new cells a day: once full, a new cell is not noted, and the check still answers.
  insert into public.out_of_area_checks (day, section, cell_lat, cell_lng) select core.ist_today(), 'two_day', 1, g from generate_series(1, 4996) g;
  perform public.serving_locations(25.4, 72.4);
  if (select count(*) from public.out_of_area_checks where day = core.ist_today()) <> 5000 then raise exception 'map: the daily limit'; end if;
  delete from public.out_of_area_checks where cell_lat = 1;
  -- An earlier day's cell, counted as a second day for the visitor's cell.
  insert into public.out_of_area_checks (day, section, cell_lat, cell_lng) values (core.ist_today() - 3, 'ten_min', floor(25.0001 / 0.0045), floor(72.0001 / 0.0045));

  -- The map: admins only.
  perform pg_temp.act(v_staff);
  perform pg_temp.refused('select public.admin_expansion_map(null, null)', 'FORBIDDEN');
  if has_function_privilege('authenticated', 'public.report_expansion_map_core(date, date, uuid[], uuid[])', 'execute') then raise exception 'map: the core is open'; end if;
  -- A household's waitlist spot and a business's (not shown); an order at the dark store today (and a cancelled one, not
  -- counted; with the order being packed from section 2, two today).
  insert into public.open_waitlist (name, phone, area, lat, lng, source) values ('RR Home', '919999917781', 'Report Nagar', 25.05, 72.05, 'web');
  insert into public.open_waitlist (name, phone, area, lat, lng, source, for_business, business_name, business_type)
  values ('RR Shop', '919999917782', 'Report Nagar', 25.06, 72.06, 'web', true, 'RR Shop', 'kirana');
  perform set_config('session_replication_role', 'replica', true);
  o := pg_temp.ord('RR-M1', v_store, v_cust, 'placed', 'ten_min', now());
  perform pg_temp.ord('RR-M2', v_store, v_cust, 'cancelled', 'ten_min', now());
  perform set_config('session_replication_role', 'origin', true);
  perform pg_temp.act(v_admin);
  r := public.admin_expansion_map(null, null);
  if (r->>'from')::date <> core.ist_today() - 29 or (r->>'to')::date <> core.ist_today() or (r->>'lists')::boolean then raise exception 'map: dates: %', r - 'cells' - 'stores' - 'waitlist'; end if;
  x := r->'cells'->0;
  if (r->'totals'->>'cells')::int <> 3 or (x->>'days')::int <> 2 or (x->>'ten_min')::int <> 2 or (x->>'two_day')::int <> 1
     or abs((x->>'lat')::numeric - 25.0001) > 0.0045 or abs((x->>'lng')::numeric - 72.0001) > 0.0045 then
    raise exception 'map: cells: %', r->'cells';
  end if;
  if jsonb_array_length(r->'waitlist') <> 1 or (r->'waitlist'->0->>'lat')::numeric <> 25.05 or r->'waitlist'->0 ? 'phone' or r->'waitlist'->0 ? 'name' then
    raise exception 'map: waitlist: %', r->'waitlist';
  end if;
  x := (select s from jsonb_array_elements(r->'stores') s where s->>'code' = 'RRD1');
  if x is null or (x->>'orders_today')::int <> 2 or x->'area'->>'type' <> 'Polygon' or x->>'kind' <> 'dark_store' then raise exception 'map: the dark store: %', x; end if;
  if exists (select 1 from jsonb_array_elements(r->'stores') s where s->>'kind' not in ('dark_store', 'godown')) then raise exception 'map: a shop on the map'; end if;
  -- A date range before the cells: none.
  r := public.admin_expansion_map(core.ist_today() - 20, core.ist_today() - 10);
  if jsonb_array_length(r->'cells') <> 0 then raise exception 'map: other dates: %', r->'cells'; end if;
  perform pg_temp.refused('select public.admin_expansion_map(current_date, current_date - 1)', 'BAD_REQUEST');
  perform pg_temp.act(null);
  -- Console 2's lists follow today's orders.
  r := public.report_expansion_map_core(null, null, array[o], null);
  if (select (s->>'orders_today')::int from jsonb_array_elements(r->'stores') s where s->>'code' = 'RRD1') <> 1 or not (r->>'lists')::boolean then
    raise exception 'map: left out: %', r->'stores';
  end if;
end $$;

rollback;

-- A read-only call (as an app may make) still answers; its note is skipped.
begin;
set transaction read only;
do $$
begin
  perform public.serving_locations(25.0001, 72.0001);
  perform public.serving_store(25.0001, 72.0001);
end $$;
rollback;
