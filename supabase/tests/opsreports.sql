-- opsreports build (0179): next-level review points 142 and 143. Runs after smoke.sql; everything is rolled back.
-- 1. The settings (bag kilograms, "reached the store" distance): admins only, ranges kept, every change logged.
-- 2. Point 142, the 2-day plan's print sheets: the pick list adds up exactly the plan's live orders (a removed line, a
--    cancelled order and an order moved to another slot left out), sorted by shelf; one label per bag ("bag 1 of 2")
--    with no phone number or address; load sheets in reverse stop order; the checks name the order on no route
--    (no bag label), the orders left off and the stop out of order. Staff of the godown and admins only.
-- 3. Point 143, the online log and "reached the store": a switch is logged, a location update is not; the server
--    notes the store within the set distance only for an order held and not yet picked up, never on a faked
--    position, clears it when the rider leaves, and never marks the order picked up.
-- 4. The rider scorecard: offers sent and missed (an offer past its time not yet swept counts), waiting worked out
--    from the tap and the arrival (an arrival after the tap is not a wait), the delivery picked up without the
--    rider's tap named, on time, ratings, riders by name; Console 2's lists. Admins only.
-- 5. The online log hour by hour: riders online any time and on average, against the orders that came in (morning
--    orders, unpaid checkouts and other stores' orders left out; a rider of another store not counted).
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

create function pg_temp.ord(p_number text, p_store uuid, p_user uuid, p_status text, p_channel text, p_slot timestamptz default null,
                            p_rider uuid default null, p_created timestamptz default now(), p_delivered timestamptz default null,
                            p_promised timestamptz default null)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, payment_method,
                             created_at, delivered_at, promised_at, slot_start, slot_end, rider_id, brand_id, legal_entity_id)
  select p_number, p_user, s.id, p_channel, p_status::public.order_status,
         '{"line1": "42 Secret Lane", "line2": "Flat 9", "landmark": "Big Tree", "pincode": "500001", "phone": "919999917299", "lat": 23.51, "lng": 70.51}'::jsonb,
         10000, 10000, 'cod', p_created, p_delivered, p_promised, p_slot, p_slot + interval '4 hours', p_rider, s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  return v;
end;
$$;

create function pg_temp.line(p_order uuid, p_product uuid, p_qty integer) returns void language sql as $$
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, mrp, unit_price, tax_amount, taxable_value, line_total)
  select p_order, p.id, p.name, p.unit_label, p_qty, p.mrp, p.price, 0, p.price * p_qty, p.price * p_qty from public.products p where p.id = p_product;
$$;

create temp table ox (k text primary key, id uuid);
grant all on ox to authenticated;

-- ============================================================ Setup
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_gd uuid; v_ds uuid; v_other uuid; v_win uuid;
  v_user uuid; v_ra uuid; v_rb uuid; v_rc uuid; v_gstaff uuid;
  v_rice uuid; v_dal uuid; v_salt uuid;
begin
  if v_admin is null or v_staff is null or v_cat is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  -- Stores of our own, far from the others.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at)
  values ('Ops Godown', 'OPG1', '1 Godown Road', 23.50, 70.50, 30000, 'godown', 2880, '00:00', '00:00') returning id into v_gd;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Ops Dark Store', 'OPD1', '2 Store Road', 23.60, 70.60, 5000, 'dark_store', '00:00', '00:00') returning id into v_ds;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Ops Other Store', 'OPD2', '3 Store Road', 23.70, 70.70, 5000, 'dark_store', '00:00', '00:00') returning id into v_other;
  insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity, is_active) values (v_gd, '09:00', '13:00', 30, true) returning id into v_win;
  insert into auth.users (phone) values ('919999917201') returning id into v_user;
  insert into auth.users (phone) values ('919999917202') returning id into v_ra;
  insert into auth.users (phone) values ('919999917203') returning id into v_rb;
  insert into auth.users (phone) values ('919999917204') returning id into v_rc;
  insert into auth.users (phone) values ('919999917205') returning id into v_gstaff;
  update public.profiles set role = 'rider', full_name = 'Aarav Ops' where id = v_ra;
  update public.profiles set role = 'rider', full_name = 'Bhanu Ops' where id = v_rb;
  update public.profiles set role = 'rider', full_name = 'Chetan Ops' where id = v_rc;
  update public.profiles set role = 'store_staff', full_name = 'Godown Hand' where id = v_gstaff;
  insert into public.store_members (store_id, user_id, role) values (v_gd, v_gstaff, 'staff'), (v_other, v_rc, 'delivery');
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Ops Rice', 'ops-rice', '5 kg', 40000, 40000, 0, '1006') returning id into v_rice;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Ops Dal', 'ops-dal', '500 g', 8000, 8000, 0, '0713') returning id into v_dal;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Ops Salt', 'ops-salt', '1 kg', 2000, 2000, 0, '2501') returning id into v_salt;
  insert into public.inventory (store_id, product_id, quantity, listed, bin) values (v_gd, v_rice, 100, true, 'B-02'), (v_gd, v_dal, 100, true, 'A-01'), (v_gd, v_salt, 100, true, null);
  insert into ox values ('admin', v_admin), ('staff', v_staff), ('gd', v_gd), ('ds', v_ds), ('other', v_other), ('win', v_win), ('user', v_user),
    ('ra', v_ra), ('rb', v_rb), ('rc', v_rc), ('gstaff', v_gstaff), ('rice', v_rice), ('dal', v_dal), ('salt', v_salt);
end $$;

-- ============================================================ 1. Settings
do $$
declare
  v_admin uuid := (select id from ox where k = 'admin');
  v_staff uuid := (select id from ox where k = 'gstaff');
  v jsonb;
begin
  perform pg_temp.act(v_staff);
  perform pg_temp.refused('select public.admin_ops_report_rules()', 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_set_ops_report_rules('{"bag_kg": 5}')$q$, 'FORBIDDEN');
  perform pg_temp.act(v_admin);
  v := public.admin_ops_report_rules();
  if (v->>'bag_kg')::numeric <> 8 or (v->>'store_reach_m')::int <> 100 then raise exception 'settings: starting values: %', v; end if;
  perform pg_temp.refused($q$select public.admin_set_ops_report_rules('{"bag_kg": 0}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_ops_report_rules('{"store_reach_m": 5}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_ops_report_rules('{"store_reach_m": "far"}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_ops_report_rules('[]')$q$, 'BAD_RULES');
  v := public.admin_set_ops_report_rules('{"store_reach_m": 120}');
  if (v->>'store_reach_m')::int <> 120 or (v->>'bag_kg')::numeric <> 8 then raise exception 'settings: only the value sent changes: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'ops_report_rules' and admin_id = v_admin
                   and (after->>'store_reach_m')::int = 120 and (before->>'store_reach_m')::int = 100) then
    raise exception 'settings: the change is not in the settings log under the admin';
  end if;
  perform public.admin_set_ops_report_rules('{"store_reach_m": 100}');
  perform pg_temp.act(null);
end $$;

-- ============================================================ 2. Point 142: the print sheets
do $$
declare
  v_admin uuid := (select id from ox where k = 'admin');
  v_staff uuid := (select id from ox where k = 'staff');
  v_gstaff uuid := (select id from ox where k = 'gstaff');
  v_gd uuid := (select id from ox where k = 'gd');
  v_user uuid := (select id from ox where k = 'user');
  v_ra uuid := (select id from ox where k = 'ra');
  v_rb uuid := (select id from ox where k = 'rb');
  v_rice uuid := (select id from ox where k = 'rice');
  v_dal uuid := (select id from ox where k = 'dal');
  v_salt uuid := (select id from ox where k = 'salt');
  v_slot timestamptz := ((core.ist_today() + 2) + time '09:00') at time zone 'Asia/Kolkata';
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid; o6 uuid; o7 uuid;
  v_plan uuid; v_ra_route uuid; v_rb_route uuid;
  v jsonb; x jsonb;
begin
  -- Rows as the planner leaves them (its own checks are tested in two-day.sql).
  perform set_config('session_replication_role', 'replica', true);
  o1 := pg_temp.ord('OPS-1', v_gd, v_user, 'ready', 'two_day', v_slot, v_ra);
  o2 := pg_temp.ord('OPS-2', v_gd, v_user, 'ready', 'two_day', v_slot, v_ra);
  o3 := pg_temp.ord('OPS-3', v_gd, v_user, 'packing', 'two_day', v_slot, v_ra);
  o4 := pg_temp.ord('OPS-4', v_gd, v_user, 'ready', 'two_day', v_slot, v_rb);
  o5 := pg_temp.ord('OPS-5', v_gd, v_user, 'accepted', 'two_day', v_slot);                      -- booked after the plan: on no route
  o6 := pg_temp.ord('OPS-6', v_gd, v_user, 'cancelled', 'two_day', v_slot, v_rb);               -- cancelled after the plan
  o7 := pg_temp.ord('OPS-7', v_gd, v_user, 'accepted', 'two_day', v_slot + interval '1 day', v_rb);  -- moved to another slot
  perform pg_temp.line(o1, v_rice, 2);   -- 10 kg
  perform pg_temp.line(o1, v_dal, 1);    -- + 0.5 kg = 10.5 kg: 2 bags of 8 kg
  perform pg_temp.line(o2, v_rice, 1);
  perform pg_temp.line(o3, v_dal, 3);
  perform pg_temp.line(o4, v_dal, 1);
  perform pg_temp.line(o4, v_salt, 0);   -- taken off while packing
  perform pg_temp.line(o5, v_salt, 4);
  perform pg_temp.line(o6, v_rice, 7);
  perform pg_temp.line(o7, v_salt, 9);
  insert into public.two_day_plans (store_id, window_id, slot_start, slot_end, status, travel, depart_at, release_at)
  values (v_gd, (select id from ox where k = 'win'), v_slot, v_slot + interval '4 hours', 'draft', 'osrm', v_slot - interval '30 minutes', v_slot - interval '10 hours')
  returning id into v_plan;
  insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, finish_at)
  values (v_plan, v_ra, 'bike', 3, 17, 10, 40, v_slot + interval '2 hours') returning id into v_ra_route;
  insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, finish_at)
  values (v_plan, v_rb, 'van', 3, 50, 20, 500, v_slot + interval '2 hours') returning id into v_rb_route;
  -- Route A written out of order, and its stop 3 arriving before its stop 2.
  insert into public.two_day_stops (plan_id, route_id, order_id, seq, eta, drops, kg) values
    (v_plan, v_ra_route, o2, 2, v_slot + interval '40 minutes', 1, 5),
    (v_plan, v_ra_route, o3, 3, v_slot + interval '30 minutes', 1, 1.5),
    (v_plan, v_ra_route, o1, 1, v_slot + interval '10 minutes', 2, 10.5),
    (v_plan, v_rb_route, o4, 1, v_slot + interval '15 minutes', 1, 0.5),
    (v_plan, v_rb_route, o6, 2, v_slot + interval '25 minutes', 1, 35),
    (v_plan, v_rb_route, o7, 3, v_slot + interval '35 minutes', 1, 9);
  perform set_config('session_replication_role', 'origin', true);

  -- Who may print: the godown's staff and admins.
  perform pg_temp.act(v_user);
  perform pg_temp.refused(format('select public.staff_two_day_sheets(%L, %L)', v_gd, v_slot), 'FORBIDDEN');
  perform pg_temp.act(v_staff);  -- staff of another location
  perform pg_temp.refused(format('select public.staff_two_day_sheets(%L, %L)', v_gd, v_slot), 'FORBIDDEN');
  perform pg_temp.act(v_gstaff);
  perform pg_temp.refused(format('select public.staff_two_day_sheets(%L, %L)', v_gd, v_slot + interval '1 day'), 'PLAN_NOT_FOUND');
  v := public.staff_two_day_sheets(v_gd, v_slot);

  -- The pick list: exactly the live orders on the plan (o1-o4): rice 2 + 1, dal 1 + 3 + 1; no salt (its line is 0,
  -- o5 is on no route, o6 is cancelled, o7 is in another slot). Sorted by shelf: A-01 (dal) before B-02 (rice).
  if (v->>'orders')::int <> 4 then raise exception 'sheets: live orders: %', v->'orders'; end if;
  if jsonb_array_length(v->'pick') <> 2 or v->'pick'->0->>'name' <> 'Ops Dal' or (v->'pick'->0->>'quantity')::int <> 5 or (v->'pick'->0->>'orders')::int <> 3
     or v->'pick'->0->>'bin' <> 'A-01' or v->'pick'->1->>'name' <> 'Ops Rice' or (v->'pick'->1->>'quantity')::int <> 3 or (v->'pick'->1->>'orders')::int <> 2 then
    raise exception 'sheets: the pick list: %', v->'pick';
  end if;
  if (v->>'pick_units')::int <> (select sum(i.quantity) from public.order_items i where i.order_id in (o1, o2, o3, o4)) then
    raise exception 'sheets: the pick-list total does not match the orders: %', v->>'pick_units';
  end if;

  -- Bag labels: one entry per live order with its bags (o1 10.5 kg = 2 bags of 8 kg; the rest 1), the route, the rider's
  -- first name and the stop; no phone number and nothing of the address.
  if jsonb_array_length(v->'labels') <> 4 or (v->>'bags')::int <> 5 then raise exception 'sheets: labels: %', v->'labels'; end if;
  x := (select l from jsonb_array_elements(v->'labels') l where l->>'order_number' = 'OPS-1');
  if (x->>'bags')::int <> 2 or (x->>'route_no')::int <> 1 or x->>'rider' <> 'Aarav' or (x->>'seq')::int <> 1 then raise exception 'sheets: label of OPS-1: %', x; end if;
  x := (select l from jsonb_array_elements(v->'labels') l where l->>'order_number' = 'OPS-4');
  if (x->>'bags')::int <> 1 or (x->>'route_no')::int <> 2 or x->>'rider' <> 'Bhanu' then raise exception 'sheets: label of OPS-4: %', x; end if;
  if v::text ~ '(Secret Lane|Flat 9|Big Tree|500001|919999917299|9999917)' then raise exception 'sheets: a phone number or an address on the sheets'; end if;

  -- Load sheets: reverse stop order (last stop loaded first), whatever order the stops were written in.
  if jsonb_array_length(v->'load') <> 2 or (select array_agg((s->>'seq')::int order by o) from jsonb_array_elements(v->'load'->0->'stops') with ordinality s(s, o)) <> array[3, 2, 1]
     or v->'load'->0->>'rider' <> 'Aarav' or jsonb_array_length(v->'load'->1->'stops') <> 1 or v->'load'->1->'stops'->0->>'order_number' <> 'OPS-4' then
    raise exception 'sheets: load sheets: %', v->'load';
  end if;

  -- The checks: OPS-5 on no route (no bag label); OPS-6 cancelled and OPS-7 in another slot (left off); route 1 stop 3
  -- arrives before stop 2.
  if v->'checks'->'no_route' <> jsonb_build_array(jsonb_build_object('order_id', o5, 'order_number', 'OPS-5')) then
    raise exception 'sheets: the order on no route: %', v->'checks'->'no_route';
  end if;
  if (select array_agg(c->>'order_number' || ':' || (c->>'why') order by c->>'order_number') from jsonb_array_elements(v->'checks'->'off_plan') c)
     <> array['OPS-6:cancelled', 'OPS-7:other_slot'] then
    raise exception 'sheets: orders left off: %', v->'checks'->'off_plan';
  end if;
  if jsonb_array_length(v->'checks'->'out_of_order') <> 1 or (v->'checks'->'out_of_order'->0->>'route_no')::int <> 1
     or (v->'checks'->'out_of_order'->0->>'seq')::int <> 3 or (v->'checks'->'out_of_order'->0->>'prev_seq')::int <> 2 then
    raise exception 'sheets: the stop out of order: %', v->'checks'->'out_of_order';
  end if;

  -- The bag size follows Settings: 5 kg bags make OPS-1 three bags.
  perform pg_temp.act(v_admin);
  perform public.admin_set_ops_report_rules('{"bag_kg": 5}');
  v := public.staff_two_day_sheets(v_gd, v_slot);
  if ((select l from jsonb_array_elements(v->'labels') l where l->>'order_number' = 'OPS-1')->>'bags')::int <> 3 then raise exception 'sheets: the bag size is not followed'; end if;
  perform public.admin_set_ops_report_rules('{"bag_kg": 8}');
  -- Nothing changed by printing.
  if (select status from public.orders where id = o1) <> 'ready' or (select rider_id from public.orders where id = o5) is not null then
    raise exception 'sheets: an order changed';
  end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 3. Point 143: online log and "reached the store"
do $$
declare
  v_ra uuid := (select id from ox where k = 'ra');
  v_ds uuid := (select id from ox where k = 'ds');
  v_user uuid := (select id from ox where k = 'user');
  o uuid; o_out uuid;
  v_at timestamptz;
  v_events integer;
  n integer;
begin
  -- A switch is logged; a location update is not.
  perform pg_temp.act(v_ra);
  perform public.rider_set_online(true, 23.90, 70.90);
  if (select count(*) from public.rider_online_log where rider_id = v_ra) <> 1 or not (select online from public.rider_online_log where rider_id = v_ra) then
    raise exception 'online log: going online not logged';
  end if;
  perform public.rider_update_location(23.901, 70.901, 10);
  perform public.rider_set_online(true);
  if (select count(*) from public.rider_online_log where rider_id = v_ra) <> 1 then raise exception 'online log: a location update or no change was logged'; end if;

  -- An order the rider holds and has not picked up, at the dark store (23.60, 70.60); one already picked up.
  perform set_config('session_replication_role', 'replica', true);
  o := pg_temp.ord('OPS-R1', v_ds, v_user, 'ready', 'ten_min', null, v_ra);
  o_out := pg_temp.ord('OPS-R2', v_ds, v_user, 'picked_up', 'ten_min', null, v_ra);
  perform set_config('session_replication_role', 'origin', true);
  v_events := (select count(*) from public.order_events where order_id = o);

  -- About 1 km away: nothing.
  perform public.rider_update_location(23.609, 70.60);
  if exists (select 1 from public.rider_store_arrivals where order_id = o) then raise exception 'reached: noted 1 km away'; end if;
  -- A faked position at the store: nothing.
  perform public.rider_update_location(23.6002, 70.60, null, true);
  if exists (select 1 from public.rider_store_arrivals where order_id = o) then raise exception 'reached: noted on a faked position'; end if;
  -- About 50 m away: noted, once; the order picked up already gets nothing; the order itself does not change.
  perform public.rider_update_location(23.60045, 70.60, null, false);
  select reached_at, distance_m into v_at, n from public.rider_store_arrivals where order_id = o and rider_id = v_ra;
  if v_at is null or n not between 40 and 60 then raise exception 'reached: not noted within 100 m (%, %)', v_at, n; end if;
  if exists (select 1 from public.rider_store_arrivals where order_id = o_out) then raise exception 'reached: noted for an order already picked up'; end if;
  if (select status from public.orders where id = o) <> 'ready' or (select count(*) from public.order_events where order_id = o) <> v_events then
    raise exception 'reached: the order changed (the "Picked up" tap stays required)';
  end if;
  update public.rider_store_arrivals set reached_at = reached_at - interval '5 minutes' where order_id = o;
  v_at := v_at - interval '5 minutes';
  perform public.rider_update_location(23.6001, 70.60);
  if (select reached_at from public.rider_store_arrivals where order_id = o) <> v_at then raise exception 'reached: noted again'; end if;
  -- 150 m (beyond 100 m, within 200 m): kept. 500 m: cleared; back again: noted afresh.
  perform public.rider_update_location(23.60135, 70.60);
  if not exists (select 1 from public.rider_store_arrivals where order_id = o) then raise exception 'reached: cleared within twice the distance'; end if;
  perform public.rider_update_location(23.6045, 70.60);
  if exists (select 1 from public.rider_store_arrivals where order_id = o) then raise exception 'reached: not cleared when the rider left'; end if;
  perform public.rider_update_location(23.6003, 70.60);
  if (select reached_at from public.rider_store_arrivals where order_id = o) <= v_at then raise exception 'reached: the return not noted afresh'; end if;
  if (select status from public.orders where id = o) <> 'ready' then raise exception 'reached: the order changed'; end if;

  -- The distance follows Settings: at 30 m, 50 m away is not at the store.
  delete from public.rider_store_arrivals where order_id = o;
  perform pg_temp.act((select id from ox where k = 'admin'));
  perform public.admin_set_ops_report_rules('{"store_reach_m": 30}');
  perform pg_temp.act(v_ra);
  perform public.rider_update_location(23.60045, 70.60);
  if exists (select 1 from public.rider_store_arrivals where order_id = o) then raise exception 'reached: the distance in Settings not followed'; end if;
  perform pg_temp.act((select id from ox where k = 'admin'));
  perform public.admin_set_ops_report_rules('{"store_reach_m": 100}');

  -- Riders and staff cannot read the records or the reports.
  if has_table_privilege('authenticated', 'public.rider_store_arrivals', 'select') or has_table_privilege('authenticated', 'public.rider_online_log', 'select')
     or has_table_privilege('anon', 'public.rider_online_log', 'select') or has_table_privilege('authenticated', 'public.ops_report_rules', 'select')
     or has_function_privilege('authenticated', 'public.report_rider_scorecard_core(date, uuid[], uuid[])', 'execute')
     or has_function_privilege('authenticated', 'public.report_online_log_core(date, uuid, uuid[], uuid[])', 'execute')
     or has_function_privilege('anon', 'public.admin_rider_scorecard(date)', 'execute')
     or has_function_privilege('anon', 'public.staff_two_day_sheets(uuid, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'core.note_store_reached(uuid, double precision, double precision)', 'execute') then
    raise exception 'grants: the records or the cores are open';
  end if;
  perform pg_temp.act(v_ra);
  perform pg_temp.refused('select public.admin_rider_scorecard(null)', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_online_log(null, null)', 'FORBIDDEN');
  perform pg_temp.act((select id from ox where k = 'gstaff'));
  perform pg_temp.refused('select public.admin_rider_scorecard(null)', 'FORBIDDEN');

  -- Going offline is logged (nothing held: the orders above are taken back first).
  perform set_config('session_replication_role', 'replica', true);
  update public.orders set rider_id = null where id in (o, o_out);
  perform set_config('session_replication_role', 'origin', true);
  perform pg_temp.act(v_ra);
  perform public.rider_set_online(false);
  if (select array_agg(online order by id) from public.rider_online_log where rider_id = v_ra) <> array[true, false] then
    raise exception 'online log: going offline not logged';
  end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 4. The rider scorecard (week of Monday 9 Nov 2026)
do $$
declare
  v_admin uuid := (select id from ox where k = 'admin');
  v_ra uuid := (select id from ox where k = 'ra');
  v_rb uuid := (select id from ox where k = 'rb');
  v_ds uuid := (select id from ox where k = 'ds');
  v_user uuid := (select id from ox where k = 'user');
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid;
  v jsonb; a jsonb; b jsonb;
begin
  perform set_config('session_replication_role', 'replica', true);
  -- d1 on time: reached 10:00, tapped 10:07 (7 minutes). d2 late: reached 12:08, tapped 12:20 (12 minutes).
  d1 := pg_temp.ord('OPS-S1', v_ds, v_user, 'delivered', 'ten_min', null, v_ra, '2026-11-10 09:55+05:30', '2026-11-10 10:15+05:30', '2026-11-10 10:20+05:30');
  d2 := pg_temp.ord('OPS-S2', v_ds, v_user, 'delivered', 'ten_min', null, v_ra, '2026-11-11 12:00+05:30', '2026-11-11 12:40+05:30', '2026-11-11 12:15+05:30');
  -- d3: marked picked up by an admin, not by the rider's tap. d4: "reached" after the tap: not a wait.
  d3 := pg_temp.ord('OPS-S3', v_ds, v_user, 'delivered', 'ten_min', null, v_ra, '2026-11-12 13:00+05:30', '2026-11-12 13:30+05:30', '2026-11-12 13:40+05:30');
  d4 := pg_temp.ord('OPS-S4', v_ds, v_user, 'delivered', 'ten_min', null, v_ra, '2026-11-13 14:00+05:30', '2026-11-13 14:30+05:30', null);
  -- d5: delivered at 00:05 on Monday 16 Nov India time: next week.
  d5 := pg_temp.ord('OPS-S5', v_ds, v_user, 'delivered', 'ten_min', null, v_ra, '2026-11-15 23:40+05:30', '2026-11-16 00:05+05:30', '2026-11-16 00:10+05:30');
  insert into public.order_events (order_id, status, actor_id, created_at) values
    (d1, 'picked_up', v_ra, '2026-11-10 10:07+05:30'), (d2, 'picked_up', v_ra, '2026-11-11 12:20+05:30'), (d2, 'picked_up', v_ra, '2026-11-11 12:25+05:30'),
    (d3, 'picked_up', v_admin, '2026-11-12 13:10+05:30'), (d4, 'picked_up', v_ra, '2026-11-13 14:05+05:30'), (d5, 'picked_up', v_ra, '2026-11-15 23:50+05:30');
  insert into public.rider_store_arrivals (order_id, rider_id, store_id, reached_at, distance_m) values
    (d1, v_ra, v_ds, '2026-11-10 10:00+05:30', 40), (d2, v_ra, v_ds, '2026-11-11 12:08+05:30', 60), (d3, v_ra, v_ds, '2026-11-12 13:02+05:30', 30),
    (d4, v_ra, v_ds, '2026-11-13 14:10+05:30', 20), (d5, v_ra, v_ds, '2026-11-15 23:45+05:30', 20);
  insert into public.delivery_ratings (order_id, user_id, rider_id, stars, created_at) values (d1, v_user, v_ra, 5, '2026-11-10 11:00+05:30'), (d2, v_user, v_ra, 3, '2026-11-11 13:00+05:30');
  -- Offers: A accepted, missed, past its time not swept yet (missed), cancelled (taken by another), one the Sunday
  -- before (not this week); B one missed.
  insert into public.rider_offers (order_id, rider_id, offered_at, expires_at, status, closed_at) values
    (d1, v_ra, '2026-11-10 09:56+05:30', '2026-11-10 09:57+05:30', 'accepted', '2026-11-10 09:56:30+05:30'),
    (d2, v_rb, '2026-11-11 12:01+05:30', '2026-11-11 12:02+05:30', 'missed', '2026-11-11 12:02+05:30'),
    (d2, v_ra, '2026-11-11 12:02+05:30', '2026-11-11 12:03+05:30', 'accepted', '2026-11-11 12:02:30+05:30'),
    (d3, v_ra, '2026-11-12 13:01+05:30', '2026-11-12 13:02+05:30', 'missed', '2026-11-12 13:02+05:30'),
    (d4, v_ra, '2026-11-13 14:01+05:30', '2026-11-13 14:02+05:30', 'offered', null),
    (d4, v_ra, '2026-11-13 14:03+05:30', '2026-11-13 14:04+05:30', 'cancelled', '2026-11-13 14:03:30+05:30'),
    (d5, v_ra, '2026-11-08 23:50+05:30', '2026-11-08 23:51+05:30', 'missed', '2026-11-08 23:51+05:30');
  perform set_config('session_replication_role', 'origin', true);

  perform pg_temp.act(v_admin);
  v := public.admin_rider_scorecard('2026-11-12');
  if v->>'week_start' <> '2026-11-09' or v->>'week_end' <> '2026-11-15' or (v->>'lists')::boolean then raise exception 'scorecard: the week: %', v; end if;
  a := (select r from jsonb_array_elements(v->'riders') r where (r->>'rider_id')::uuid = v_ra);
  b := (select r from jsonb_array_elements(v->'riders') r where (r->>'rider_id')::uuid = v_rb);
  if (a->>'offers_sent')::int <> 5 or (a->>'offers_missed')::int <> 2 then raise exception 'scorecard: A''s offers (a missed offer not counted?): %', a; end if;
  if (b->>'offers_sent')::int <> 1 or (b->>'offers_missed')::int <> 1 or (b->>'deliveries')::int <> 0 then raise exception 'scorecard: B: %', b; end if;
  if (a->>'deliveries')::int <> 4 or (a->>'timed')::int <> 3 or (a->>'on_time')::int <> 2 then raise exception 'scorecard: A''s deliveries: %', a; end if;
  -- Waiting: 7 and 12 minutes (the first tap of d2 counts; d3 has no rider tap; d4's arrival is after its tap).
  if (a->>'waits')::int <> 2 or (a->>'wait_total_min')::numeric <> 19 or (a->>'wait_avg_min')::numeric <> 9.5 then raise exception 'scorecard: waiting worked out wrong: %', a; end if;
  if a->'no_tap' <> jsonb_build_array(jsonb_build_object('order_id', d3, 'order_number', 'OPS-S3')) then raise exception 'scorecard: picked up without the tap: %', a->'no_tap'; end if;
  if (a->>'rating')::numeric <> 4 or (a->>'ratings')::int <> 2 then raise exception 'scorecard: ratings: %', a; end if;
  -- Riders by name, never by a figure.
  if (select array_agg(r->>'name' order by o) from jsonb_array_elements(v->'riders') with ordinality x(r, o) where r->>'name' like '% Ops') <> array['Aarav Ops', 'Bhanu Ops'] then
    raise exception 'scorecard: riders not by name';
  end if;
  -- Console 2's lists: without d2, A has 3 deliveries, one wait of 7 minutes and one rating of 5; B's offer goes with d2.
  v := public.report_rider_scorecard_core('2026-11-09', array[d2], null);
  a := (select r from jsonb_array_elements(v->'riders') r where (r->>'rider_id')::uuid = v_ra);
  if not (v->>'lists')::boolean or (a->>'deliveries')::int <> 3 or (a->>'wait_total_min')::numeric <> 7 or (a->>'rating')::numeric <> 5 or (a->>'offers_sent')::int <> 4
     or exists (select 1 from jsonb_array_elements(v->'riders') r where (r->>'rider_id')::uuid = v_rb) then
    raise exception 'scorecard: the lists: %', v;
  end if;
  v := public.report_rider_scorecard_core('2026-11-09', null, array[d1]);
  a := (select r from jsonb_array_elements(v->'riders') r where (r->>'rider_id')::uuid = v_ra);
  if (a->>'deliveries')::int <> 1 or (a->>'offers_sent')::int <> 1 then raise exception 'scorecard: only these orders: %', a; end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 5. The online log (Tuesday 10 Nov 2026)
do $$
declare
  v_admin uuid := (select id from ox where k = 'admin');
  v_ra uuid := (select id from ox where k = 'ra');
  v_rb uuid := (select id from ox where k = 'rb');
  v_rc uuid := (select id from ox where k = 'rc');
  v_ds uuid := (select id from ox where k = 'ds');
  v_other uuid := (select id from ox where k = 'other');
  v_user uuid := (select id from ox where k = 'user');
  o1 uuid;
  v jsonb; h jsonb;
begin
  perform set_config('session_replication_role', 'replica', true);
  -- A: online 9:30 to 11:00. B: online since the evening before, off at 10:15. C (another store's own rider): 9:00 to 10:00.
  insert into public.rider_online_log (rider_id, online, at) values
    (v_ra, true, '2026-11-10 09:30+05:30'), (v_ra, false, '2026-11-10 11:00+05:30'),
    (v_rb, true, '2026-11-09 20:00+05:30'), (v_rb, false, '2026-11-10 10:15+05:30'),
    (v_rc, true, '2026-11-10 09:00+05:30'), (v_rc, false, '2026-11-10 10:00+05:30');
  -- Orders in at 9:10 and 9:50 (and OPS-S1 of the scorecard at 9:55); not counted: a morning order, an unpaid checkout, another store's order.
  o1 := pg_temp.ord('OPS-L1', v_ds, v_user, 'delivered', 'ten_min', null, null, '2026-11-10 09:10+05:30');
  perform pg_temp.ord('OPS-L2', v_ds, v_user, 'delivered', 'ten_min', null, null, '2026-11-10 09:50+05:30');
  perform pg_temp.ord('OPS-L3', v_ds, v_user, 'delivered', 'morning', null, null, '2026-11-10 09:20+05:30');
  perform pg_temp.ord('OPS-L4', v_ds, v_user, 'pending_payment', 'ten_min', null, null, '2026-11-10 09:30+05:30');
  perform pg_temp.ord('OPS-L5', v_other, v_user, 'delivered', 'ten_min', null, null, '2026-11-10 09:40+05:30');
  perform set_config('session_replication_role', 'origin', true);

  perform pg_temp.act(v_admin);
  perform pg_temp.refused(format('select public.admin_online_log(%L, %L)', date '2026-11-10', gen_random_uuid()), 'STORE_NOT_FOUND');
  v := public.admin_online_log('2026-11-10', v_ds);
  if (v->'store'->>'id')::uuid <> v_ds or jsonb_array_length(v->'hours') <> 24 then raise exception 'online log: shape: %', v; end if;
  -- Only our riders: smoke's riders went online only today.
  h := v->'hours'->8;
  if (h->>'riders')::int <> 1 or (h->>'avg_online')::numeric <> 1.0 or (h->>'orders')::int <> 0 then raise exception 'online log: 8 am: %', h; end if;
  h := v->'hours'->9;
  if (h->>'riders')::int <> 2 or (h->>'avg_online')::numeric <> 1.5 or (h->>'orders')::int <> 3 then raise exception 'online log: 9 am: %', h; end if;
  h := v->'hours'->10;
  if (h->>'riders')::int <> 2 or (h->>'avg_online')::numeric <> 1.3 or (h->>'orders')::int <> 0 then raise exception 'online log: 10 am: %', h; end if;
  h := v->'hours'->11;
  if (h->>'riders')::int <> 0 or (h->>'avg_online')::numeric <> 0 then raise exception 'online log: 11 am: %', h; end if;
  h := v->'hours'->0;
  if (h->>'riders')::int <> 1 then raise exception 'online log: B online as the day began: %', h; end if;
  -- Console 2's lists: orders follow them; riders online stay.
  v := public.report_online_log_core('2026-11-10', v_ds, array[o1], null);
  if (v->'hours'->9->>'orders')::int <> 2 or (v->'hours'->9->>'riders')::int <> 2 or not (v->>'lists')::boolean then raise exception 'online log: the lists: %', v->'hours'->9; end if;
  perform pg_temp.act(null);
end $$;

rollback;
