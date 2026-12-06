-- closeday build (0187; next-level review point 146): "Close the day" for each store.
-- 1. A store's open lines are Needs you today's for it plus rider cash still at the store and orders not delivered
--    yet; the store's own staff close it (anyway, with a note, when lines are open) and the lines, who and when are
--    saved under that person; a day closes once; an admin closes any store; nobody else may; nothing else changes.
-- 2. A store's day: a close before its opening time belongs to the day before.
-- 3. The morning page: each store "Closed with N open" or "Not closed" (admins only).
-- 4. The quiet alert: a store not closed by the time in Settings opens one (admins, never rings); it closes once the
--    day is closed, or at the next day's alert time; never for days before this build, a demo store or a store
--    switched off. The setting: admins only, 12:00 to 23:59, in the settings log.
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

-- The statement must be refused with this error.
create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'not refused (%): %', p_code, p_sql;
exception when others then
  if sqlerrm not like 'not refused%' and sqlerrm = p_code then
    return;
  end if;
  raise exception 'expected %, got %: %', p_code, sqlerrm, p_sql;
end;
$$;

-- India time on a day, as a moment.
create function pg_temp.ist(p_day date, p_time text) returns timestamptz language sql as $$
  select (p_day + p_time::time) at time zone 'Asia/Kolkata';
$$;

create function pg_temp.line(p_lines jsonb, p_key text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_lines) e where e->>'key' = p_key;
$$;

create temp table cd (k text primary key, id uuid);
grant all on table cd to public;

do $$
declare
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_admin uuid;
  v_staff uuid;
  v_other_staff uuid;
  v_user uuid;
  v_rider uuid;
  v_addr uuid;
  v_busy uuid;
  v_quiet uuid;
  v_late uuid;
  v_shop uuid;
  v_p uuid;
  v_o uuid;
begin
  perform set_config('ration.any_hours', 'on', true);
  insert into auth.users (phone) values ('919999918701') returning id into v_admin;
  update public.profiles set role = 'admin', full_name = 'Close Admin' where id = v_admin;
  insert into auth.users (phone) values ('919999918702') returning id into v_staff;
  update public.profiles set role = 'store_staff', full_name = 'Close Staff' where id = v_staff;
  insert into auth.users (phone) values ('919999918703') returning id into v_other_staff;
  update public.profiles set role = 'store_staff', full_name = 'Other Staff' where id = v_other_staff;
  insert into auth.users (phone) values ('919999918704') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Close Rider' where id = v_rider;
  insert into auth.users (phone) values ('919999918705') returning id into v_user;
  -- Stores of their own, far from the others. Made three days ago, so yesterday counts for them too.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount, created_at)
  values ('Close Busy Store', 'CDS1', 'Market', 24.26, 78.41, 3000, 'dark_store', 0, 0, 0, now() - interval '3 days') returning id into v_busy;
  perform core.pricing_keep_store_fees(v_busy);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount, created_at)
  values ('Close Quiet Store', 'CDS2', 'Market', 24.40, 78.50, 3000, 'godown', 0, 0, 0, now() - interval '3 days') returning id into v_quiet;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount, created_at)
  values ('Close Late Store', 'CDS3', 'Market', 24.10, 78.30, 3000, 'dark_store', 0, 0, 0, now() - interval '3 days') returning id into v_late;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount, created_at)
  values ('Close B2B Shop', 'CDS4', 'Market', 24.15, 78.35, 3000, 'retailer', 0, 0, 0, now() - interval '3 days') returning id into v_shop;
  insert into public.store_members (store_id, user_id, role) values (v_busy, v_staff, 'staff'), (v_late, v_other_staff, 'staff');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_user, '1 Close Lane', 'Sagar', 'Madhya Pradesh', '470001', 24.26, 78.41) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Close Test Rice', 'cds-rice', '1 kg', 10000, 10000, 0, '1006') returning id into v_p;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_busy, v_p, 50, true);

  perform pg_temp.act(v_admin);
  -- An order not delivered yet, and rider cash the store has not handed to the admin.
  v_o := (public.place_order(v_user, v_busy, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2)), 'cod', null, 0, null)->>'order_id')::uuid;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note, created_at, rider_confirm)
  values (v_busy, v_rider, 75000, v_staff, 'Evening', now() - interval '1 hour', true);

  -- The alert looks at days from three days ago on (as if the build ran then).
  update public.close_day_settings set started_on = core.ist_today() - 3;

  insert into cd values ('admin', v_admin), ('staff', v_staff), ('other_staff', v_other_staff), ('user', v_user), ('busy', v_busy),
                        ('quiet', v_quiet), ('late', v_late), ('shop', v_shop), ('order', v_o);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Closing a day
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_staff uuid := (select id from cd where k = 'staff');
  v_busy uuid := (select id from cd where k = 'busy');
  v_late uuid := (select id from cd where k = 'late');
  v_shop uuid := (select id from cd where k = 'shop');
  v_order uuid := (select id from cd where k = 'order');
  st jsonb;
  c jsonb;
  v_status text := (select status::text from public.orders where id = (select id from cd where k = 'order'));
  v_cash bigint := core.store_cash_at((select id from cd where k = 'busy'));
begin
  -- A customer, and staff of another store, may not.
  perform pg_temp.act((select id from cd where k = 'user'));
  perform pg_temp.refused(format('select public.close_day_status(%L)', v_busy), 'FORBIDDEN');
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_busy, 'Done'), 'FORBIDDEN');
  perform pg_temp.act((select id from cd where k = 'other_staff'));
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_busy, 'Done'), 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_close_day_board(null)', 'FORBIDDEN');

  -- The store's own staff see its open lines: Needs you today's and the two of closing (orders, cash at the store).
  perform pg_temp.act(v_staff);
  st := public.close_day_status(v_busy);
  if st->>'day' <> core.ist_today()::text or st->'closed' <> 'null'::jsonb then
    raise exception 'the day before closing: %', st;
  end if;
  if (pg_temp.line(st->'lines', 'orders_open')->>'count')::int <> 1 or pg_temp.line(st->'lines', 'orders_open')->>'href' <> '/orders' then
    raise exception 'the order not delivered: %', st->'lines';
  end if;
  if (pg_temp.line(st->'lines', 'cash_at_store')->>'amount')::bigint <> 75000 or pg_temp.line(st->'lines', 'cash_at_store')->>'group' <> 'money' then
    raise exception 'the cash at the store: %', st->'lines';
  end if;
  -- Open lines need a note; too short a note is refused.
  perform pg_temp.refused(format('select public.close_store_day(%L, null)', v_busy), 'NOTE_REQUIRED');
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_busy, 'ok'), 'BAD_NOTE');
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_busy, repeat('x', 301)), 'BAD_NOTE');
  c := public.close_store_day(v_busy, '  Rider still out with one order; cash goes to the admin tomorrow  ');
  if c->>'closed_by_name' <> 'Close Staff' or c->>'closed_as' <> 'staff' or (c->>'open_count')::int <> jsonb_array_length(c->'open_lines')
     or (c->>'open_count')::int < 2 or c->>'note' <> 'Rider still out with one order; cash goes to the admin tomorrow' then
    raise exception 'the close as saved: %', c;
  end if;
  if (select closed_by from public.store_day_closes where store_id = v_busy) <> v_staff then
    raise exception 'saved under the person who closed it';
  end if;
  -- Once a day.
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_busy, 'Again'), 'ALREADY_CLOSED');
  -- A record only: the order and the cash are as they were.
  if (select status::text from public.orders where id = v_order) <> v_status or core.store_cash_at(v_busy) <> v_cash then
    raise exception 'closing the day changed an order or the cash';
  end if;
  st := public.close_day_status(v_busy);
  if st->'closed'->>'id' <> c->>'id' or st->'lines' <> '[]'::jsonb or jsonb_array_length(st->'log') <> 1 then
    raise exception 'the store''s page once closed: %', st;
  end if;
  -- Store staff do not close another store; a B2B shop has no day to close.
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_late, 'Done'), 'FORBIDDEN');

  -- An admin closes any store: with nothing open, no note is needed.
  perform pg_temp.act((select id from cd where k = 'admin'));
  c := public.close_store_day((select id from cd where k = 'quiet'), null);
  if c->>'closed_as' <> 'admin' or (c->>'open_count')::int <> 0 or c->>'closed_by_name' <> 'Close Admin' then
    raise exception 'an admin''s close: %', c;
  end if;
  perform pg_temp.refused(format('select public.close_store_day(%L, %L)', v_shop, 'Done'), 'NOT_FOUND');

  -- The table is read only through the functions.
  if has_table_privilege('authenticated', 'public.store_day_closes', 'select') or has_table_privilege('authenticated', 'public.store_day_closes', 'insert')
     or has_table_privilege('anon', 'public.close_day_settings', 'select') then
    raise exception 'store_day_closes or close_day_settings is open to the apps';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. A store's day
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_late uuid := (select id from cd where k = 'late');
  d date := core.ist_today();
begin
  if core.store_business_day(v_late, pg_temp.ist(d, '00:30')) <> d then
    raise exception 'a store open all day: 00:30 is that day';
  end if;
  update public.stores set opens_at = '07:00', closes_at = '23:30' where id = v_late;
  if core.store_business_day(v_late, pg_temp.ist(d, '00:30')) <> d - 1 or core.store_business_day(v_late, pg_temp.ist(d, '07:00')) <> d
     or core.store_business_day(v_late, pg_temp.ist(d, '23:45')) <> d then
    raise exception 'a store opening at 7: before 7 is the day before';
  end if;
  update public.stores set opens_at = '00:00', closes_at = '00:00' where id = v_late;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. The next morning
-- ---------------------------------------------------------------------------------------------
do $$
declare
  b jsonb;
  s jsonb;
  v_day date := core.ist_today();
begin
  perform pg_temp.act((select id from cd where k = 'admin'));
  b := public.admin_close_day_board(v_day);
  if (b->>'before_start')::boolean or b->>'alert_at' <> '23:00' then
    raise exception 'the board: %', b - 'stores';
  end if;
  select e into s from jsonb_array_elements(b->'stores') e where e->>'code' = 'CDS1';
  if (s->'close'->>'open_count')::int < 2 then
    raise exception 'the busy store closed with its open lines: %', s;
  end if;
  select e into s from jsonb_array_elements(b->'stores') e where e->>'code' = 'CDS2';
  if (s->'close'->>'open_count')::int <> 0 then
    raise exception 'the quiet store closed with nothing open: %', s;
  end if;
  select e into s from jsonb_array_elements(b->'stores') e where e->>'code' = 'CDS3';
  if s is null or s->'close' <> 'null'::jsonb then
    raise exception 'the late store not closed: %', s;
  end if;
  if exists (select 1 from jsonb_array_elements(b->'stores') e where e->>'code' = 'CDS4') then
    raise exception 'a B2B shop on the board';
  end if;
  -- Not closed first.
  if (b->'stores'->0->'close') <> 'null'::jsonb then
    raise exception 'the stores not closed come first: %', b->'stores'->0;
  end if;
  -- Yesterday nobody closed; a day before this build says so.
  if (public.admin_close_day_board(null)->>'day')::date <> v_day - 1 or not (public.admin_close_day_board(v_day - 10)->>'before_start')::boolean then
    raise exception 'the days of the board';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. The quiet alert and its setting
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_busy uuid := (select id from cd where k = 'busy');
  v_quiet uuid := (select id from cd where k = 'quiet');
  v_late uuid := (select id from cd where k = 'late');
  d date := core.ist_today();
  w text[];
  r jsonb;
  a public.console_alerts%rowtype;
  v_fake uuid;
begin
  -- Before the time, yesterday is the day looked at: nobody closed it, but a store that closed today is past it;
  -- after the time, today. Only the late store, either way.
  select array_agg(x.store_id::text || ' ' || (x.details->>'day')) into w from core.close_day_alerts_wanted(pg_temp.ist(d, '22:59')) x where x.store_id in (v_busy, v_quiet, v_late);
  if w is distinct from array[v_late::text || ' ' || (d - 1)] then
    raise exception 'at 22:59, yesterday not closed: %', w;
  end if;
  select array_agg(x.store_id::text) into w from core.close_day_alerts_wanted(pg_temp.ist(d, '23:01')) x where x.store_id in (v_busy, v_quiet, v_late);
  if w is distinct from array[v_late::text] then
    raise exception 'at 23:01, only the store not closed today: %', w;
  end if;
  if (select x.details->>'day' from core.close_day_alerts_wanted(pg_temp.ist(d, '23:01')) x where x.store_id = v_late) <> d::text then
    raise exception 'the alert names the day';
  end if;
  -- Not for the demo store, a store switched off, or days before the build.
  update public.stores set is_demo = true where id = v_late;
  if exists (select 1 from core.close_day_alerts_wanted(pg_temp.ist(d, '23:01')) x where x.store_id = v_late) then raise exception 'the demo store alerted'; end if;
  update public.stores set is_demo = false, is_open = false where id = v_late;
  if exists (select 1 from core.close_day_alerts_wanted(pg_temp.ist(d, '23:01')) x where x.store_id = v_late) then raise exception 'a store switched off alerted'; end if;
  update public.stores set is_open = true where id = v_late;
  update public.close_day_settings set started_on = d + 1;
  if exists (select 1 from core.close_day_alerts_wanted(pg_temp.ist(d, '23:01')) x where x.store_id = v_late) then raise exception 'a day before the build alerted'; end if;
  update public.close_day_settings set started_on = d - 3;

  -- The setting: admins only, 12:00 to 23:59, logged.
  perform pg_temp.act((select id from cd where k = 'staff'));
  perform pg_temp.refused('select public.admin_set_close_day_settings(''22:00'')', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_close_day_settings()', 'FORBIDDEN');
  perform pg_temp.act((select id from cd where k = 'admin'));
  perform pg_temp.refused('select public.admin_set_close_day_settings(''25:00'')', 'BAD_TIME');
  perform pg_temp.refused('select public.admin_set_close_day_settings(''09:00'')', 'BAD_TIME');
  perform pg_temp.refused('select public.admin_set_close_day_settings(''late'')', 'BAD_TIME');
  r := public.admin_set_close_day_settings('21:30');
  if r->>'alert_at' <> '21:30' or r->>'updated_by_name' <> 'Close Admin' then
    raise exception 'the setting saved: %', r;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'close_day' and admin_id = (select id from cd where k = 'admin')) then
    raise exception 'the setting change is not in the settings log';
  end if;
  if not exists (select 1 from core.close_day_alerts_wanted(pg_temp.ist(d, '21:31')) x where x.store_id = v_late and x.details->>'day' = d::text) then
    raise exception 'the alert follows the setting';
  end if;
  perform public.admin_set_close_day_settings('23:00');

  -- The job: an old alert of the late store's (a day before) closes as the next day's; the late store's own alert
  -- opens; the closed stores get none. Whatever the hour now, the day looked at is today or yesterday.
  insert into public.console_alerts (kind, store_id, details, opened_at, updated_at)
  values ('close_day', v_late, jsonb_build_object('what', 'close_day', 'key', v_late::text || ':' || (d - 3), 'day', d - 3, 'store', 'Close Late Store'), now(), now())
  returning id into v_fake;
  r := public.run_close_day_checks();
  select * into a from public.console_alerts where id = v_fake;
  if a.closed_at is null or a.close_reason <> 'next_day' then
    raise exception 'the old alert: % %', a.closed_at, a.close_reason;
  end if;
  select * into a from public.console_alerts where kind = 'close_day' and store_id = v_late and closed_at is null;
  if a.id is null then
    raise exception 'the late store''s alert did not open: %', r;
  end if;
  if exists (select 1 from public.console_alerts where kind = 'close_day' and store_id in (v_busy, v_quiet) and closed_at is null and details->>'day' = d::text) then
    raise exception 'a closed store alerted for today';
  end if;
  -- Quiet: admins see it on Dashboard > Alerts; it never rings, and staff do not see it.
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) e where e->>'id' = a.id::text) then
    raise exception 'not on Dashboard > Alerts';
  end if;
  if exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) e where e->>'id' = a.id::text) then
    raise exception 'the close-day alert rings';
  end if;
  -- Seen keeps it open, quiet.
  perform public.console_alert_seen(a.id);
  if (select closed_at from public.console_alerts where id = a.id) is not null then
    raise exception 'seen closed it';
  end if;
  perform pg_temp.act((select id from cd where k = 'other_staff'));
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(v_late)) e where e->>'id' = a.id::text) then
    raise exception 'store staff see the admins'' alert';
  end if;
  -- Closing the day closes it.
  perform public.close_store_day(v_late, 'Closed late, all done');
  perform public.run_close_day_checks();
  select * into a from public.console_alerts where id = a.id;
  if a.closed_at is null or a.close_reason <> 'day_closed' then
    raise exception 'closing the day left the alert: % %', a.closed_at, a.close_reason;
  end if;
  -- Nothing without a login.
  if has_function_privilege('anon', 'public.close_store_day(uuid, text)', 'execute') or has_function_privilege('anon', 'public.close_day_status(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.run_close_day_checks()', 'execute') or has_function_privilege('authenticated', 'core.close_day_lines(uuid)', 'execute') then
    raise exception 'a close-day function is open';
  end if;
  -- The timed job is in Built, waiting for you's list.
  if not exists (select 1 from core.setup_jobs() j where j.jobname = 'ration-close-day') then
    raise exception 'ration-close-day not in core.setup_jobs()';
  end if;
end $$;

rollback;
