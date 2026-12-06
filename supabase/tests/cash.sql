-- cash build (0171): review point 128, rider cash confirmed at every hand.
-- 1. The settings: admins only, ranges kept, every change in the settings log ('cash_rules').
-- 2. The rider confirms each handover (amount and store): a different answer is "Doesn't match" for an admin and
--    changes nothing; once only; only the rider's own; an admin's check takes it off the list.
-- 3. The store hands rider cash to the admin (never more than it holds) and an admin, not the same person,
--    confirms what they took; per store: received, handed, still at the store.
-- 4. The alerts: a handover not done or not confirmed in time (rider to store), a rider above the limit, a store
--    above its alert amount; each closes by itself once settled. No time limit from the store to the admin (money
--    build, 0189): a handing waits on the list until an admin confirms it, with no alert.
-- 5. Pausing a rider above the limit (never below it, never by itself): no new orders, orders with them carry on,
--    the app says so; an admin unpauses. Everything here is rolled back. Runs after smoke.sql.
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

create function pg_temp.alert(p_what text, p_key text) returns public.console_alerts language sql as $$
  select * from public.console_alerts where kind = 'cash' and details->>'what' = p_what and details->>'key' = p_key
   order by closed_at is null desc, closed_at desc, opened_at desc limit 1;
$$;

create temp table cx (k text primary key, id uuid);
grant all on cx to authenticated;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_user uuid;
  v_addr uuid;
  v_store uuid;
  v_rider uuid;
  v_other uuid;
  v_p uuid;
  v_o uuid;
  v jsonb;
begin
  if v_admin is null or v_staff is null or v_cat is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.any_hours', 'on', true);
  -- A store of its own, far from the others (the staff member works there too), with its own customer, product
  -- and riders, so no other test's cash or stores count.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount)
  values ('Cash Test Store', 'CSH1', 'Market', 22.71, 75.85, 3000, 'dark_store', 0, 0, 0) returning id into v_store;
  perform core.pricing_keep_store_fees(v_store);
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into auth.users (phone) values ('919999917104') returning id into v_user;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_user, '1 Cash Lane', 'Indore', 'Madhya Pradesh', '452001', 22.71, 75.85) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Cash Test Rice', 'csh-rice', '1 kg', 10000, 10000, 0, '1006') returning id into v_p;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_p, 50, true);
  insert into auth.users (phone) values ('919999917101') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Cash Rider' where id = v_rider;
  insert into auth.users (phone) values ('919999917102') returning id into v_other;
  update public.profiles set role = 'rider', full_name = 'Other Rider' where id = v_other;
  perform pg_temp.act(v_admin, 'authenticated');
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2)), 'cod', null, 0, null)->>'order_id')::uuid;
  -- ₹6,000 collected 20 hours ago (older than the 12-hour handover time), by our rider.
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 600000, 'captured', 'cash', v_rider, now() - interval '20 hours');
  -- A second admin, for the admin's own record the first admin wrote (never confirmed by the same person).
  insert into auth.users (phone) values ('919999917103') returning id into v_p;
  update public.profiles set role = 'admin', full_name = 'Second Admin' where id = v_p;
  insert into cx values ('store', v_store), ('rider', v_rider), ('other', v_other), ('order', v_o), ('admin', v_admin), ('staff', v_staff), ('admin2', v_p),
    ('user', v_user), ('addr', v_addr);
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 1. Settings
do $$
declare
  v_admin uuid := (select id from cx where k = 'admin');
  v_staff uuid := (select id from cx where k = 'staff');
  v jsonb;
begin
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused('select public.admin_cash_rules()', 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_set_cash_rules('{"rider_cash_limit": 1}')$q$, 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_cash_rules();
  if (v->>'rider_cash_limit')::bigint <> 500000 or (v->>'store_alert_amount')::bigint <> 2500000
     or (v->>'rider_handover_hours')::int <> 24 or v ? 'store_handover_hours' then  -- money build (0189): 24 hours, no store time
    raise exception 'settings: the starting values: %', v;
  end if;
  perform pg_temp.refused($q$select public.admin_set_cash_rules('{"rider_cash_limit": 5}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_cash_rules('{"rider_handover_hours": 0}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_cash_rules('{"rider_handover_hours": "x"}')$q$, 'BAD_RULES');
  v := public.admin_set_cash_rules('{"store_alert_amount": 100000}');
  if (v->>'store_alert_amount')::bigint <> 100000 or (v->>'rider_cash_limit')::bigint <> 500000 then
    raise exception 'settings: only the value sent changes: %', v;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'cash_rules' and admin_id = v_admin
                   and (after->>'store_alert_amount')::bigint = 100000 and (before->>'store_alert_amount')::bigint = 2500000) then
    raise exception 'settings: the change is not in the settings log under the admin';
  end if;
  -- The times below are worked out on a 12-hour rider handover time.
  perform public.admin_set_cash_rules('{"rider_handover_hours": 12}');
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 2. The rider confirms each handover
do $$
declare
  v_admin uuid := (select id from cx where k = 'admin');
  v_staff uuid := (select id from cx where k = 'staff');
  v_rider uuid := (select id from cx where k = 'rider');
  v_other uuid := (select id from cx where k = 'other');
  v_store uuid := (select id from cx where k = 'store');
  h1 uuid;
  h2 uuid;
  v jsonb;
begin
  -- The store records two handovers (₹2,000 and ₹1,000): each waits for the rider.
  perform pg_temp.act(v_staff, 'authenticated');
  h1 := public.staff_record_handover(v_store, v_rider, 200000, 'Evening');
  h2 := public.staff_record_handover(v_store, v_rider, 100000, null);
  insert into cx values ('h1', h1), ('h2', h2);
  if not (select rider_confirm from public.cash_handovers where id = h1) then raise exception 'confirm: a new handover is not asked'; end if;

  perform pg_temp.act(v_rider, 'authenticated');
  v := public.rider_cash_status();
  if jsonb_array_length(v->'to_confirm') <> 2 or (v->>'held')::bigint <> 300000 or v->'paused' <> 'null'::jsonb then
    raise exception 'confirm: the rider''s app: %', v;
  end if;
  -- (both recorded in this one transaction, so their order on the list is not fixed)
  if not exists (select 1 from jsonb_array_elements(v->'to_confirm') x where x->>'store' = 'Cash Test Store' and (x->>'amount')::bigint = 200000) then
    raise exception 'confirm: the store and amount shown: %', v->'to_confirm';
  end if;
  -- Someone else's handover: not found.
  perform pg_temp.act(v_other, 'authenticated');
  perform pg_temp.refused(format('select public.rider_confirm_handover(%L, 200000, true)', h1), 'NOT_FOUND');
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused(format('select public.rider_confirm_handover(%L, 200000, true)', h1), 'FORBIDDEN');
  -- The rider says ₹1,500 for the first (a mismatch) and confirms the second.
  perform pg_temp.act(v_rider, 'authenticated');
  v := public.rider_confirm_handover(h1, 150000, true, 'I gave 1500');
  if (v->>'matches')::boolean then raise exception 'confirm: a different amount matched'; end if;
  v := public.rider_confirm_handover(h2, 100000, true, null);
  if not (v->>'matches')::boolean then raise exception 'confirm: the same amount did not match'; end if;
  perform pg_temp.refused(format('select public.rider_confirm_handover(%L, 200000, true)', h1), 'ALREADY_ANSWERED');
  perform pg_temp.refused(format('select public.rider_confirm_handover(%L, -1, true)', h2), 'BAD_REQUEST');
  if jsonb_array_length(public.rider_cash_status()->'to_confirm') <> 0 or jsonb_array_length(public.rider_cash_status()->'answered') <> 2 then
    raise exception 'confirm: the answered ones leave the list: %', public.rider_cash_status();
  end if;
  -- Nothing changed by itself: the store's record stays ₹2,000.
  if (select amount from public.cash_handovers where id = h1) <> 200000 then raise exception 'confirm: the rider''s answer changed the store''s record'; end if;

  -- "Doesn't match" for an admin (not for the store's staff), and on the day's handover list.
  perform pg_temp.act(v_staff, 'authenticated');
  v := public.cash_overview(v_store);
  if v->'mismatches' <> 'null'::jsonb or v->'riders' <> 'null'::jsonb then raise exception 'confirm: staff see the admins'' lists: %', v; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.cash_overview(v_store);
  if jsonb_array_length(v->'mismatches') <> 1 or (v->'mismatches'->0->>'id')::uuid <> h1 or (v->'mismatches'->0->>'rider_amount')::bigint <> 150000 then
    raise exception 'confirm: the mismatch is not shown to the admin: %', v->'mismatches';
  end if;
  v := public.staff_cash_handovers((now() at time zone 'Asia/Kolkata')::date, v_rider, v_store);
  if (select count(*) from jsonb_array_elements(v) x where x->>'rider_match' = 'mismatch') <> 1
     or (select count(*) from jsonb_array_elements(v) x where x->>'rider_match' = 'confirmed') <> 1 then
    raise exception 'confirm: the day''s list: %', v;
  end if;
  -- The admin checks it (a note needed); it leaves the list. A matching handover cannot be "checked".
  perform pg_temp.refused(format('select public.admin_check_handover(%L, %L)', h1, ''), 'REASON_REQUIRED');
  perform pg_temp.refused(format('select public.admin_check_handover(%L, %L)', h2, 'Counted'), 'NOT_A_MISMATCH');
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused(format('select public.admin_check_handover(%L, %L)', h1, 'Counted'), 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  perform public.admin_check_handover(h1, 'Counted the drawer: ₹2,000 is right');
  if jsonb_array_length(public.cash_overview(v_store)->'mismatches') <> 0 then raise exception 'confirm: a checked mismatch stays on the list'; end if;
  if (select checked_by from public.cash_handovers where id = h1) <> v_admin then raise exception 'confirm: the check is not under the admin'; end if;
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 3. The store hands cash to the admin
do $$
declare
  v_admin uuid := (select id from cx where k = 'admin');
  v_staff uuid := (select id from cx where k = 'staff');
  v_store uuid := (select id from cx where k = 'store');
  s1 uuid;
  s2 uuid;
  v jsonb;
  x jsonb;
begin
  -- Received ₹3,000 from riders; handing ₹4,000 is refused.
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused(format('select public.staff_record_store_cash(%L, 400000, null)', v_store), 'MORE_THAN_AT_STORE:300000');
  perform pg_temp.refused(format('select public.staff_record_store_cash(%L, 100000, null)', (select id from public.stores where code <> 'RC01' and id <> v_store order by code limit 1)), 'FORBIDDEN');
  s1 := public.staff_record_store_cash(v_store, 250000, 'Given to the admin at 6 pm');
  insert into cx values ('s1', s1);
  -- The admin's own record: another amount needs a note, and the admin's amount is what left the store.
  perform pg_temp.refused(format('select public.admin_confirm_store_cash(%L, 250000, null)', s1), 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  perform pg_temp.refused(format('select public.admin_confirm_store_cash(%L, 200000, null)', s1), 'REASON_REQUIRED');
  v := public.admin_confirm_store_cash(s1, 200000, 'Took ₹2,000; ₹500 was not there');
  if (v->>'matches')::boolean then raise exception 'store: a different amount matched'; end if;
  perform pg_temp.refused(format('select public.admin_confirm_store_cash(%L, 200000, null)', s1), 'ALREADY_ANSWERED');
  -- The admin cannot confirm their own record.
  s2 := public.staff_record_store_cash(v_store, 10000, 'Admin wrote it');
  perform pg_temp.refused(format('select public.admin_confirm_store_cash(%L, 10000, null)', s2), 'SAME_PERSON');
  insert into cx values ('s2', s2);
  v := public.cash_overview(v_store);
  x := v->'stores'->0;
  -- Received ₹3,000; handed ₹2,000 (admin's) + ₹100 (waiting) = ₹2,100; still at the store ₹900.
  if (x->>'received')::bigint <> 300000 or (x->>'handed')::bigint <> 210000 or (x->>'at_store')::bigint <> 90000
     or (x->>'confirmed')::bigint <> 200000 or (x->>'waiting')::bigint <> 10000 then
    raise exception 'store: the figures: %', x;
  end if;
  if (select count(*) from jsonb_array_elements(v->'to_admin') t where t->>'match' = 'mismatch') <> 1 then
    raise exception 'store: the admin''s different amount is not "Doesn''t match": %', v->'to_admin';
  end if;
  -- The store's staff see their store's figures too.
  perform pg_temp.act(v_staff, 'authenticated');
  if (public.cash_overview(v_store)->'stores'->0->>'at_store')::bigint <> 90000 then raise exception 'store: staff do not see their store'; end if;
  perform pg_temp.act((select id from cx where k = 'rider'), 'authenticated');
  perform pg_temp.refused('select public.cash_overview(null)', 'FORBIDDEN');
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 4. The alerts
do $$
declare
  v_admin uuid := (select id from cx where k = 'admin');
  v_staff uuid := (select id from cx where k = 'staff');
  v_rider uuid := (select id from cx where k = 'rider');
  v_store uuid := (select id from cx where k = 'store');
  v_o uuid := (select id from cx where k = 'order');
  h3 uuid;
  a public.console_alerts;
  v jsonb;
begin
  -- A handover 14 hours ago the rider never confirmed; the first handover and the store's first handing 3 days old.
  perform pg_temp.act(v_staff, 'authenticated');
  h3 := public.staff_record_handover(v_store, v_rider, 50000, null);
  update public.cash_handovers set created_at = now() - interval '14 hours' where id = h3;
  update public.cash_handovers set created_at = now() - interval '3 days' where id = (select id from cx where k = 'h1');
  update public.store_cash_handovers set recorded_at = now() - interval '3 days' where id = (select id from cx where k = 's2');
  -- ₹4,500 more collected just now: the rider holds 6,000 + 4,500 - 3,500 = ₹7,000, above the ₹5,000 limit.
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 450000, 'captured', 'cash', v_rider, now());
  perform pg_temp.act(null, null);
  v := public.run_cash_checks();

  -- Rider to store, not done in time: ₹6,000 collected 20 hours ago minus ₹3,500 handed = ₹2,500 older than 12 hours.
  a := pg_temp.alert('rider_late', v_rider::text);
  if a.id is null or a.closed_at is not null or (a.details->>'amount')::bigint <> 250000 then raise exception 'alerts: rider_late: %', to_jsonb(a); end if;
  -- Rider to store, not confirmed in time.
  a := pg_temp.alert('rider_unconfirmed', h3::text);
  if a.id is null or a.closed_at is not null or a.store_id <> v_store then raise exception 'alerts: rider_unconfirmed: %', to_jsonb(a); end if;
  -- Above the rider cash limit.
  a := pg_temp.alert('rider_limit', v_rider::text);
  if a.id is null or (a.details->>'held')::bigint <> 700000 or (a.details->>'limit')::bigint <> 500000 then raise exception 'alerts: rider_limit: %', to_jsonb(a); end if;
  -- money build (0189): no time limit from the store to the admin: no "not handed in time" alert and no timer on the
  -- admin's confirmation; the 3-day-old ₹100 waits on the list.
  if exists (select 1 from public.console_alerts where kind = 'cash' and details->>'what' in ('store_late', 'admin_unconfirmed')) then
    raise exception 'alerts: a store time limit opened an alert';
  end if;
  perform pg_temp.act(v_admin, 'authenticated');
  if (select count(*) from jsonb_array_elements(public.cash_overview(v_store)->'to_admin') t
       where (t->>'id')::uuid = (select id from cx where k = 's2') and t->>'match' = 'waiting' and not t ? 'late') <> 1 then
    raise exception 'alerts: the handing waiting for the admin should stay on the list: %', public.cash_overview(v_store)->'to_admin';
  end if;
  perform pg_temp.act(null, null);
  -- Above the store's alert amount (₹1,000): ₹900 + ₹500 now = ₹1,400.
  a := pg_temp.alert('store_amount', v_store::text);
  if a.id is null or (a.details->>'at_store')::bigint <> 140000 then raise exception 'alerts: store_amount: %', to_jsonb(a); end if;
  -- Running again opens nothing twice.
  perform public.run_cash_checks();
  if (select count(*) from public.console_alerts where kind = 'cash' and closed_at is null and details->>'key' in (v_rider::text, v_store::text, h3::text, (select id from cx where k = 's2')::text)) <> 4 then
    raise exception 'alerts: opened twice: %', (select jsonb_agg(details) from public.console_alerts where kind = 'cash' and closed_at is null);
  end if;
  -- The admins see them (Dashboard > Alerts); the store's staff do not.
  perform pg_temp.act(v_admin, 'authenticated');
  if (select count(*) from jsonb_array_elements(public.console_alerts_open(null)) x where x->>'kind' = 'cash' and x->'details'->>'key' = v_rider::text) <> 2 then
    raise exception 'alerts: not on the admins'' list';
  end if;
  perform public.console_alert_seen((pg_temp.alert('rider_late', v_rider::text)).id);
  if (pg_temp.alert('rider_late', v_rider::text)).closed_at is not null then raise exception 'alerts: Seen closed a cash alert that still holds'; end if;
  perform pg_temp.act(v_staff, 'authenticated');
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) x where x->>'kind' = 'cash') then raise exception 'alerts: store staff see the cash alerts'; end if;

  -- Settled: the rider confirms, hands ₹2,500 over, the admin confirms, the store hands the rest.
  perform pg_temp.act(v_rider, 'authenticated');
  perform public.rider_confirm_handover(h3, 50000, true);
  perform pg_temp.act(v_staff, 'authenticated');
  perform public.staff_record_handover(v_store, v_rider, 250000, 'The old cash');
  perform pg_temp.act((select id from cx where k = 'admin2'), 'authenticated');
  perform public.admin_confirm_store_cash((select id from cx where k = 's2'), 10000, null);
  perform pg_temp.act(null, null);
  perform public.run_cash_checks();
  if (pg_temp.alert('rider_late', v_rider::text)).close_reason is distinct from 'cash_settled' then raise exception 'alerts: rider_late did not close once handed over'; end if;
  if (pg_temp.alert('rider_unconfirmed', h3::text)).close_reason is distinct from 'cash_settled' then raise exception 'alerts: rider_unconfirmed did not close once confirmed'; end if;
  -- Still ₹4,500 with the rider (below the limit) and ₹3,900 at the store (above ₹1,000).
  if (pg_temp.alert('rider_limit', v_rider::text)).closed_at is null then raise exception 'alerts: rider_limit stays below the limit'; end if;
  if (pg_temp.alert('store_amount', v_store::text)).closed_at is not null or ((pg_temp.alert('store_amount', v_store::text)).details->>'at_store')::bigint <> 390000 then
    raise exception 'alerts: store_amount not kept current: %', to_jsonb(pg_temp.alert('store_amount', v_store::text));
  end if;
  -- money build (0189): old cash at a store is never "late"; only the amount alerts.
  update public.cash_handovers set created_at = now() - interval '3 days' where id = (select id from cx where k = 'h2');
  perform public.run_cash_checks();
  if exists (select 1 from public.console_alerts where kind = 'cash' and details->>'what' = 'store_late') then raise exception 'alerts: store_late opened'; end if;
end $$;

-- ============================================================ 5. Pausing a rider
do $$
declare
  v_admin uuid := (select id from cx where k = 'admin');
  v_staff uuid := (select id from cx where k = 'staff');
  v_rider uuid := (select id from cx where k = 'rider');
  v_other uuid := (select id from cx where k = 'other');
  v_o uuid := (select id from cx where k = 'order');
  v_store uuid := (select id from cx where k = 'store');
  v_user uuid := (select id from cx where k = 'user');
  v_addr uuid := (select id from cx where k = 'addr');
  v_p uuid := (select id from public.products where slug = 'csh-rice');
  v_o2 uuid;
  v jsonb;
begin
  perform set_config('ration.any_hours', 'on', true);
  perform pg_temp.act(v_admin, 'authenticated');
  -- An order already with the rider.
  update public.orders set rider_id = v_rider where id = v_o;
  -- Below the limit (₹4,500 of ₹5,000): refused.
  perform pg_temp.refused(format('select public.admin_freeze_rider(%L, %L)', v_rider, 'Too much cash'), 'NOT_OVER_LIMIT');
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 100000, 'captured', 'cash', v_rider, now());
  perform public.run_cash_checks();
  -- Never paused by itself: above the limit, only the alert.
  if core.rider_frozen(v_rider) then raise exception 'pause: paused by itself'; end if;
  if (pg_temp.alert('rider_limit', v_rider::text)).closed_at is not null then raise exception 'pause: no alert above the limit'; end if;
  perform pg_temp.refused(format('select public.admin_freeze_rider(%L, %L)', v_rider, ''), 'REASON_REQUIRED');
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused(format('select public.admin_freeze_rider(%L, %L)', v_rider, 'Too much cash'), 'FORBIDDEN');
  perform pg_temp.act(v_admin, 'authenticated');
  if not public.rider_serves_store(v_rider, v_store) then raise exception 'pause: the rider served no store before'; end if;
  v := public.admin_freeze_rider(v_rider, 'Holding ₹5,500: hand it over at the store first');
  if (v->>'held')::bigint <> 550000 then raise exception 'pause: %', v; end if;
  if (select frozen_by from public.rider_cash_freezes where rider_id = v_rider and unfrozen_at is null) <> v_admin then raise exception 'pause: not under the admin'; end if;
  perform pg_temp.refused(format('select public.admin_freeze_rider(%L, %L)', v_rider, 'Again'), 'ALREADY_PAUSED');
  -- No new orders: no store served (the pool, taking from it, the automatic assignment and the rounds ask this).
  if public.rider_serves_store(v_rider, v_store) then raise exception 'pause: a paused rider still serves the store'; end if;
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform pg_temp.act(v_staff, 'authenticated');
  perform pg_temp.refused(format('select public.staff_assign_rider(%L, %L)', v_o2, v_rider), 'RIDER_PAUSED');
  perform public.staff_assign_rider(v_o2, v_other);  -- another rider: as before
  -- The order already with them carries on.
  if (select rider_id from public.orders where id = v_o) <> v_rider then raise exception 'pause: the order with the rider was taken away'; end if;
  -- The app says so, with the reason.
  perform pg_temp.act(v_rider, 'authenticated');
  v := public.rider_cash_status();
  if v->'paused' = 'null'::jsonb or v->'paused'->>'reason' <> 'Holding ₹5,500: hand it over at the store first' then raise exception 'pause: the app: %', v; end if;
  perform pg_temp.refused(format('select public.admin_unfreeze_rider(%L, null)', v_rider), 'FORBIDDEN');
  -- An admin unpauses (even while still above the limit); the pause stays in the log.
  perform pg_temp.act(v_admin, 'authenticated');
  if (select count(*) from jsonb_array_elements(public.cash_overview(null)->'riders') x where (x->>'rider_id')::uuid = v_rider and x->'paused' <> 'null'::jsonb) <> 1 then
    raise exception 'pause: not shown on Ops > Cash';
  end if;
  perform public.admin_unfreeze_rider(v_rider, 'Handed over, talked to him');
  perform pg_temp.refused(format('select public.admin_unfreeze_rider(%L, null)', v_rider), 'NOT_PAUSED');
  if not public.rider_serves_store(v_rider, v_store) then raise exception 'pause: still paused after unpausing'; end if;
  if (select count(*) from public.rider_cash_freezes where rider_id = v_rider and unfrozen_by = v_admin) <> 1 then raise exception 'pause: the log'; end if;
  perform pg_temp.act(null, null);
end $$;

-- Grants: nothing here without a login; the job is the database's own.
do $$
begin
  if has_function_privilege('anon', 'public.rider_cash_status()', 'execute')
     or has_function_privilege('anon', 'public.cash_overview(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.run_cash_checks()', 'execute')
     or has_function_privilege('authenticated', 'public.schedule_cash_checks_job()', 'execute')
     or has_function_privilege('authenticated', 'core.cash_alerts_wanted(timestamptz)', 'execute') then
    raise exception 'grants: a cash function is open';
  end if;
  if (select count(*) from pg_policies where tablename in ('store_cash_handovers', 'rider_cash_freezes', 'cash_rules')) <> 0
     or has_table_privilege('authenticated', 'public.store_cash_handovers', 'select') then
    raise exception 'grants: the new tables are readable directly';
  end if;
end $$;

rollback;
