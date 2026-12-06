-- money build (0189), the owner's decisions of 6 Dec 2026:
-- 1. Rider cash (To-discuss #228): a rider hands cash to a store within 24 hours by default (was 12); no time limit
--    from the store to the admin: no "not handed in time" store alert and no timer on the admin's confirmation (a
--    handing waits on the list until an admin confirms it); a store is alerted only by the amount it holds.
-- 2. Automatic B2B prices read once a day: 24 hours from 4 pm India time to start, both adjustable; the hourly job asks
--    for a reading only when one is due (a missed one made up within 3 hours); still Off.
-- 3. Console 2's line price on a standing order stays on the bill until the next reading of the price sources (one
--    that finished with the rule On), then the line follows the live price; the bill's timeline line is under the
--    person who made the order leave.
-- Console 2's own edit and Delivered (owner.update_order) are tested in ration-owner (db/tests/owner-functions.sql).
-- Everything is rolled back. Runs after smoke.sql.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

-- ============================================================ 1. Rider cash: the owner's values
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_store uuid;
  v_rider uuid;
  v_h uuid;
  v_s uuid;
  v jsonb;
begin
  if v_admin is null or v_staff is null then raise exception 'test people missing (run after smoke.sql)'; end if;
  -- The starting values: 24 hours, Rs 5,000, Rs 25,000; the store's time limit is gone.
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_cash_rules();
  if (v->>'rider_handover_hours')::int <> 24 or (v->>'rider_cash_limit')::bigint <> 500000 or (v->>'store_alert_amount')::bigint <> 2500000
     or v ? 'store_handover_hours' then
    raise exception 'rider cash: the owner''s values: %', v;
  end if;
  if (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'cash_rules' and column_name = 'rider_handover_hours') <> '24' then
    raise exception 'rider cash: the default is 24 hours';
  end if;
  -- Still adjustable, and a value sent for the store's old time changes nothing.
  v := public.admin_set_cash_rules('{"rider_handover_hours": 36, "store_handover_hours": 5}');
  if (v->>'rider_handover_hours')::int <> 36 or v ? 'store_handover_hours' then raise exception 'rider cash: adjustable: %', v; end if;
  v := public.admin_set_cash_rules('{"rider_handover_hours": 24}');
  perform pg_temp.act(null, null);

  -- A store of its own: a rider handover not confirmed for 20 hours (inside 24: no alert) and one for 30 (alerted);
  -- Rs 9,000 of rider cash received 5 days ago (below the alert amount: no alert however old); a handing to the admin
  -- waiting 5 days (no alert, still on the list).
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind) values ('Money Cash Store', 'MNY1', 'Market', 21.25, 81.63, 3000, 'dark_store')
  returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into auth.users (phone) values ('919999918901') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Money Rider' where id = v_rider;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, created_at, rider_answered_at, rider_amount, rider_store_ok)
  values (v_store, v_rider, 900000, v_staff, now() - interval '5 days', now() - interval '5 days', 900000, true);
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, created_at) values (v_store, v_rider, 20000, v_staff, now() - interval '20 hours') returning id into v_h;
  insert into public.store_cash_handovers (store_id, amount, note, recorded_by, recorded_at) values (v_store, 100000, 'Given to the admin', v_staff, now() - interval '5 days')
  returning id into v_s;
  perform public.run_cash_checks();
  if exists (select 1 from public.console_alerts where kind = 'cash' and closed_at is null and (store_id = v_store or details->>'key' in (v_store::text, v_s::text, v_h::text))) then
    raise exception 'rider cash: alerted inside 24 hours or for time at the store: %',
      (select jsonb_agg(details) from public.console_alerts where kind = 'cash' and closed_at is null and (store_id = v_store or details->>'key' in (v_store::text, v_s::text)));
  end if;
  update public.cash_handovers set created_at = now() - interval '30 hours' where id = v_h;
  perform public.run_cash_checks();
  if not exists (select 1 from public.console_alerts where kind = 'cash' and closed_at is null and details->>'what' = 'rider_unconfirmed' and details->>'key' = v_h::text
                   and (details->>'hours')::int = 24) then
    raise exception 'rider cash: not confirmed in 24 hours is alerted';
  end if;
  if exists (select 1 from core.cash_alerts_wanted(now()) w where w.what in ('store_late', 'admin_unconfirmed')) then
    raise exception 'rider cash: the store''s time limit is gone';
  end if;
  -- The handing waits on the list until an admin confirms it.
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.cash_overview(v_store);
  if (select count(*) from jsonb_array_elements(v->'to_admin') t where (t->>'id')::uuid = v_s and t->>'match' = 'waiting' and not t ? 'late') <> 1
     or (v->'stores'->0) ? 'late' or (v->'stores'->0->>'at_store')::bigint <> 820000 then
    raise exception 'rider cash: Ops > Cash: %', v;
  end if;
  -- Above the store alert amount: alerted (the amount is the only store alert).
  perform pg_temp.act(null, null);
  update public.cash_handovers set amount = 2700000, rider_amount = 2700000 where store_id = v_store and amount = 900000;
  perform public.run_cash_checks();
  if not exists (select 1 from public.console_alerts where kind = 'cash' and closed_at is null and details->>'what' = 'store_amount' and details->>'key' = v_store::text) then
    raise exception 'rider cash: a store above its alert amount is alerted';
  end if;
  raise notice 'money: rider cash OK';
end $$;

-- ============================================================ 2. Automatic B2B prices read once a day
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v jsonb;
  v_day date := (now() at time zone 'Asia/Kolkata')::date - 3;
begin
  if (select enabled or every_hours <> 24 or at_hour <> 16 from public.b2b_auto_price_settings) then raise exception 'b2b: Off, every 24 hours from 4 pm to start'; end if;
  -- The reading times: 24 hours from 4 pm is 4 pm each day; 6 hours is 4 pm, 10 pm, 4 am, 10 am; 5 hours starts again at 4 pm.
  if core.b2b_prices_slot(pg_temp.ist(v_day::text || ' 16:43'), 24, 16) <> pg_temp.ist(v_day::text || ' 16:00')
     or core.b2b_prices_slot(pg_temp.ist(v_day::text || ' 15:43'), 24, 16) <> pg_temp.ist((v_day - 1)::text || ' 16:00')
     or core.b2b_prices_slot(pg_temp.ist(v_day::text || ' 03:43'), 6, 16) <> pg_temp.ist((v_day - 1)::text || ' 22:00')
     or core.b2b_prices_slot(pg_temp.ist(v_day::text || ' 15:43'), 5, 16) <> pg_temp.ist(v_day::text || ' 12:00')
     or core.b2b_prices_next(pg_temp.ist(v_day::text || ' 13:00'), 5, 16) <> pg_temp.ist(v_day::text || ' 16:00')
     or core.b2b_prices_next(pg_temp.ist(v_day::text || ' 16:43'), 24, 16) <> pg_temp.ist((v_day + 1)::text || ' 16:00') then
    raise exception 'b2b: the reading times';
  end if;
  -- Off: never due.
  delete from public.b2b_price_runs;
  if core.b2b_prices_due(pg_temp.ist(v_day::text || ' 16:43')) or public.run_b2b_auto_prices() <> 'off' then raise exception 'b2b: Off asks nothing'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  if pg_temp.refusal('select public.admin_set_b2b_auto_prices(''{"at_hour": -1}'')') <> 'BAD_REQUEST'
     or pg_temp.refusal('select public.admin_set_b2b_auto_prices(''{"every_hours": 25}'')') <> 'BAD_REQUEST' then
    raise exception 'b2b: the hour and how often are checked';
  end if;
  v := public.admin_set_b2b_auto_prices('{"enabled": true}');
  if (v->>'at_hour')::int <> 16 or (v->>'every_hours')::int <> 24 or v->>'next_at' is null then raise exception 'b2b: the settings: %', v; end if;
  -- On, once a day: due at 4:43 pm (the job's minute), not at 3:43 pm; the job asks once; a reading missed is made up
  -- until 7 pm, not later.
  if core.b2b_prices_due(pg_temp.ist(v_day::text || ' 15:43')) or not core.b2b_prices_due(pg_temp.ist(v_day::text || ' 16:43'))
     or not core.b2b_prices_due(pg_temp.ist(v_day::text || ' 18:43')) or core.b2b_prices_due(pg_temp.ist(v_day::text || ' 19:43')) then
    raise exception 'b2b: due once a day at 4 pm';
  end if;
  insert into public.b2b_price_runs (trigger, asked_at) values ('schedule', pg_temp.ist(v_day::text || ' 16:43'));
  if core.b2b_prices_due(pg_temp.ist(v_day::text || ' 17:43')) or core.b2b_prices_due(pg_temp.ist((v_day + 1)::text || ' 09:43'))
     or not core.b2b_prices_due(pg_temp.ist((v_day + 1)::text || ' 16:43')) then
    raise exception 'b2b: asked once a day';
  end if;
  -- A button reading does not stand for the day's timed one.
  insert into public.b2b_price_runs (trigger, asked_at) values ('button', pg_temp.ist((v_day + 1)::text || ' 16:10'));
  if not core.b2b_prices_due(pg_temp.ist((v_day + 1)::text || ' 16:43')) then raise exception 'b2b: a button reading is extra'; end if;
  -- Every 6 hours from 9 am: 9 am, 3 pm, 9 pm, 3 am.
  v := public.admin_set_b2b_auto_prices('{"every_hours": 6, "at_hour": 9}');
  if not core.b2b_prices_due(pg_temp.ist((v_day + 1)::text || ' 21:43')) or core.b2b_prices_due(pg_temp.ist((v_day + 1)::text || ' 20:43')) then
    raise exception 'b2b: every 6 hours from 9 am';
  end if;
  if (select count(*) from public.admin_settings_log where setting = 'b2b_auto_prices' and admin_id = v_admin and after ? 'at_hour') <> 1 then
    raise exception 'b2b: the time is in the settings log under the admin';
  end if;
  perform pg_temp.act(null, null);
  -- The cron line is unchanged (where pg_cron is there).
  if to_regnamespace('cron') is not null then
    if (select schedule from cron.job where jobname = 'ration-b2b-prices') <> '13 * * * *' then raise exception 'b2b: the cron line'; end if;
  end if;
  raise notice 'money: B2B prices once a day OK';
end $$;

-- ============================================================ 3. A typed price on a standing order kept until the next reading
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_a uuid; v_rava uuid; v_oil uuid; v_biz uuid; v_addr uuid;
  v_so1 uuid; v_so2 uuid; v_so3 uuid;
  v_d date;
  v_list jsonb;
  v_o1 uuid; v_o2 uuid; v_o3 uuid;
  v_line uuid;
  v_o public.orders%rowtype;
begin
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Money Standing Shop', 'MNS1', 'Market', 24.5, 86.5, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_a;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'MN Idli Rava', 'mn-idli-rava', '25 kg', 130000, 115000, true, array['https://img.test/mn-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'MN Sunflower Oil', 'mn-oil', '15 L tin', 220000, 195000, true, array['https://img.test/mn-oil.jpg'], '1512', 5) returning id into v_oil;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_a, v_rava, 100, true), (v_a, v_oil, 100, true);
  insert into auth.users (phone) values ('919999918911') returning id into v_biz;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_biz, 'Shop 4, Station Road', 'Bengaluru', 'Karnataka', '560034', 24.5, 86.501) returning id into v_addr;
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.save_business_details(jsonb_build_object('business_name', 'Hotel Money', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Money Foods',
    'business_type', 'restaurant', 'billing_same', true, 'billing_state', '29', 'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
    'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '23:30'))));
  v_d := core.b2b_open_from(now()) + 7;
  v_d := v_d + ((8 - extract(isodow from v_d)::int) % 7);
  v_list := jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2), jsonb_build_object('product_id', v_oil, 'quantity', 1)));
  v_so1 := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_so2 := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '08:00', 'window_to', '09:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_so3 := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '09:00', 'window_to', '10:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  perform pg_temp.act(null, null);
  perform core.standing_messages(pg_temp.ist((v_d - 1)::text || ' 19:00'));
  if (core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:00'))->>'made')::int <> 3 then raise exception 'standing: three orders made at the cut-off'; end if;
  select d.order_id into v_o1 from public.standing_order_days d where d.standing_order_id = v_so1 and d.on_date = v_d;
  select d.order_id into v_o2 from public.standing_order_days d where d.standing_order_id = v_so2 and d.on_date = v_d;
  select d.order_id into v_o3 from public.standing_order_days d where d.standing_order_id = v_so3 and d.on_date = v_d;

  -- Console 2 types the rava at Rs 1,100 on each (as its edit does: the price and when it was typed).
  delete from public.b2b_price_runs;
  update public.order_items set unit_price = 110000, price_kept_at = now() - interval '1 hour' where order_id in (v_o1, v_o2, v_o3) and product_id = v_rava;
  perform public.set_line_amounts(i.id, i.quantity) from public.order_items i where i.order_id in (v_o1, v_o2, v_o3) and i.product_id = v_rava;
  perform public.recompute_order_totals(o) from unnest(array[v_o1, v_o2, v_o3]) o;
  -- The prices move after: rava 1,250, oil 2,050.
  update public.products set price = 125000 where id = v_rava;
  update public.products set price = 205000 where id = v_oil;

  -- No reading since: the bill keeps the typed rava price, the oil follows the live price; the bill's line is under
  -- the person who made it leave.
  perform pg_temp.act(v_admin, 'authenticated');
  perform public.advance_order(v_o1, 'picked_up', v_admin, null);
  select * into v_o from public.orders where id = v_o1;
  if v_o.standing_billed_at is null or v_o.subtotal <> 2 * 110000 + 205000
     or (select unit_price from public.order_items where order_id = v_o1 and product_id = v_rava) <> 110000 then
    raise exception 'standing: the typed price stays until the next reading: %', v_o.subtotal;
  end if;
  if (select actor_id from public.order_events where order_id = v_o1 and note like 'Bill made at the prices now%') is distinct from v_admin then
    raise exception 'standing: the bill is logged under the person';
  end if;
  -- A reading while the rule is Off changes no price: the typed price still stands.
  insert into public.b2b_price_runs (trigger, asked_at, finished_at, rule_on) values ('button', now(), now(), false);
  perform public.advance_order(v_o2, 'picked_up', v_admin, null);
  if (select unit_price from public.order_items where order_id = v_o2 and product_id = v_rava) <> 110000 then
    raise exception 'standing: a reading with the rule Off resets nothing';
  end if;
  -- After a reading with the rule On: the line follows the live price again.
  insert into public.b2b_price_runs (trigger, asked_at, finished_at, rule_on) values ('schedule', now(), now(), true);
  perform public.advance_order(v_o3, 'delivered', v_admin, null);
  select * into v_o from public.orders where id = v_o3;
  if v_o.subtotal <> 2 * 125000 + 205000 or v_o.standing_billed_at is null
     or (select billed_amount from public.standing_order_days where order_id = v_o3) <> v_o.total then
    raise exception 'standing: after the next reading the live price: %', v_o.subtotal;
  end if;
  perform pg_temp.act(null, null);
  -- Nothing new is open to the apps.
  if has_function_privilege('authenticated', 'core.standing_price_kept(timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'core.b2b_prices_due(timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'core.standing_bill(uuid)', 'execute')
     or has_function_privilege('anon', 'public.admin_set_b2b_auto_prices(jsonb)', 'execute') then
    raise exception 'grants: a helper is open';
  end if;
  raise notice 'money: standing orders OK';
end $$;
rollback;
