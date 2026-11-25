-- Runs after the other tests (0101). Console loose ends, everything rolled back:
-- A. Every settings change is logged (which setting, who, before, after, when): through the admin
--    functions, a direct admin write (freshness days), AI features, and with no login ("System");
--    a save that changes nothing logs nothing; the log is read by admins only, per setting and dates.
-- B. QR-code downloads: rationmart.in/get-app's scans counted apart from the phone taps, and the total.
-- C. The control room: "Customers looked for it" carries its day; until noon (India time) a
--    "yesterday" list follows it.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid;
  v_x uuid;
  v_x_name text;
  v jsonb;
  v_items jsonb;
  v_n integer;
  v_last bigint;
  v_cod boolean;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_morning boolean := (now() at time zone 'Asia/Kolkata')::time < time '12:00';
  v_tables text[] := array['admin_settings', 'analytics_alert_settings', 'busy_rules', 'catalog_settings', 'delivery_rules', 'door_rules',
                           'freshness_rules', 'login_code_settings', 'order_wait_rules', 'ordering_settings', 'payment_settings',
                           'pricing_settings', 'rider_pay_rates', 'rider_rules', 'shelf_guide_settings', 'size_settings',
                           'staffing_settings', 'stock_level_settings', 'store_ops_settings', 'support_settings',
                           'wallet_credit_settings', 'app_status', 'ai_features'];
  t text;
begin
  select id into v_store from public.stores where kind = 'dark_store' order by code limit 1;
  if v_admin is null or v_user is null or v_store is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  delete from public.admin_settings_log;

  -- ------------------------------------------------------------------ A. Settings log
  -- Every settings table has the trigger (app download logs in its own function, 0095).
  foreach t in array v_tables loop
    if not exists (select 1 from pg_trigger where tgname = 'log_setting_change' and tgrelid = ('public.' || t)::regclass) then
      raise exception 'settings table % is not logged', t;
    end if;
  end loop;
  -- Only bookkeeping changed: nothing logged.
  foreach t in array array['payment_settings', 'busy_rules', 'delivery_rules', 'door_rules', 'rider_rules', 'store_ops_settings', 'wallet_credit_settings'] loop
    execute format('update public.%I set updated_at = now() - interval ''1 day''', t);
  end loop;
  if exists (select 1 from public.admin_settings_log) then raise exception 'a bookkeeping-only update was logged'; end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Payment options: "who turned cash on delivery off, and when?"
  select cod_on into v_cod from public.payment_settings;
  perform public.admin_update_payment_settings(jsonb_build_object('cod_on', not v_cod));
  select count(*) into v_n from public.admin_settings_log
   where setting = 'payment_options' and admin_id = v_admin and (before->>'cod_on')::boolean = v_cod and (after->>'cod_on')::boolean = not v_cod
     and before ?& array['cod_on'] and not (before ? 'upi_on') and not (after ? 'updated_at') and at = now();
  if v_n <> 1 then raise exception 'payment change not logged as one row with only cod_on: %', (select jsonb_agg(l) from public.admin_settings_log l); end if;
  -- The same save again: nothing new.
  perform public.admin_update_payment_settings(jsonb_build_object('cod_on', not v_cod));
  if (select count(*) from public.admin_settings_log where setting = 'payment_options') <> 1 then raise exception 'a save with no change was logged'; end if;

  -- More of the Console's settings, each under its own name.
  perform public.admin_update_wallet_credit_settings((select max_credit + 100 from public.wallet_credit_settings), (select confirm_above from public.wallet_credit_settings));
  perform public.admin_update_store_ops_settings(jsonb_build_object('cold_wait_min', (select cold_wait_min + 1 from public.store_ops_settings)));
  perform public.admin_set_busy_rules(jsonb_build_object('is_on', not (select is_on from public.busy_rules)));
  perform public.admin_set_rider_rules(jsonb_build_object('pool_radius_m', (select pool_radius_m + 100 from public.rider_rules)));
  perform public.admin_update_missing_item_rules((select coalesce(missing_claims, 3) + 1 from public.support_settings), (select coalesce(missing_claims_days, 30) from public.support_settings));
  perform public.ordering_settings_set(not (select customer_ordering_open from public.ordering_settings));
  perform public.admin_settings_set(jsonb_build_object('freshness_promise', false));
  foreach t in array array['wallet_credit', 'cold_chain', 'busy_rule', 'rider_rules', 'support', 'customer_ordering', 'console_options'] loop
    if not exists (select 1 from public.admin_settings_log where setting = t and admin_id = v_admin) then
      raise exception 'setting % not logged: %', t, (select jsonb_agg(l.setting) from public.admin_settings_log l);
    end if;
  end loop;
  -- A jsonb settings column is compared key by key.
  if (select after from public.admin_settings_log where setting = 'console_options' order by id desc limit 1) <> '{"freshness_promise": false}'::jsonb then
    raise exception 'console options: only the key that changed: %', (select after from public.admin_settings_log where setting = 'console_options' order by id desc limit 1);
  end if;
  if (select (before->>'cold_wait_min')::int + 1 = (after->>'cold_wait_min')::int from public.admin_settings_log where setting = 'cold_chain') is not true then
    raise exception 'cold chain before/after wrong';
  end if;
  -- AI features: the row's name is kept.
  perform public.admin_update_ai_feature('admin_assistant', jsonb_build_object('notes', 'console-ops test'));
  if not exists (select 1 from public.admin_settings_log where setting = 'ai_features' and after->>'key' = 'admin_assistant' and before->>'key' = 'admin_assistant'
                   and after->>'notes' = 'console-ops test') then
    raise exception 'AI feature change not logged with its key: %', (select jsonb_agg(l) from public.admin_settings_log l where setting = 'ai_features');
  end if;
  -- Freshness days: written by the admin directly (row rules); added, changed and removed are all logged.
  delete from public.freshness_rules where category_slug = 'console-ops-test';
  insert into public.freshness_rules (category_slug, days) values ('console-ops-test', 3);
  update public.freshness_rules set days = 4 where category_slug = 'console-ops-test';
  delete from public.freshness_rules where category_slug = 'console-ops-test';
  select count(*) into v_n from public.admin_settings_log
   where setting = 'freshness_days' and admin_id = v_admin
     and ((before is null and after = '{"category_slug": "console-ops-test", "days": 3}'::jsonb)
       or (before = '{"category_slug": "console-ops-test", "days": 3}'::jsonb and after = '{"category_slug": "console-ops-test", "days": 4}'::jsonb)
       or (before = '{"category_slug": "console-ops-test", "days": 4}'::jsonb and after is null));
  if v_n <> 3 then raise exception 'freshness days: added, changed, removed: %', (select jsonb_agg(l) from public.admin_settings_log l where setting = 'freshness_days'); end if;
  -- No login (a timed job, a migration): logged as the system.
  perform set_config('request.jwt.claim.sub', '', true);
  update public.delivery_rules set stop_min = stop_min + 1 where id;
  if not exists (select 1 from public.admin_settings_log where setting = 'delivery_rules' and admin_id is null and before ? 'stop_min') then
    raise exception 'a change with no login not logged';
  end if;

  -- Reading the log: admins, newest first, per setting, by days, in pages.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_settings_changes();
  if jsonb_array_length(v) <> (select count(*) from public.admin_settings_log) then raise exception 'the one list should hold every change: %', jsonb_array_length(v); end if;
  if (v->0->>'id')::bigint <> (select max(id) from public.admin_settings_log where at = (select max(at) from public.admin_settings_log)) then raise exception 'newest first'; end if;
  v := public.admin_settings_changes('payment_options');
  if jsonb_array_length(v) <> 1 or v->0->>'admin_name' is null or v->0->>'admin_phone' <> '919999900099' or (v->0->>'by_system')::boolean then
    raise exception 'per setting: %', v;
  end if;
  v := public.admin_settings_changes('delivery_rules');
  if not (v->0->>'by_system')::boolean then raise exception 'system change should say so: %', v; end if;
  v := public.admin_settings_changes(null, v_today, v_today, null, 2);
  if jsonb_array_length(v) <> 2 then raise exception 'limit 2: %', v; end if;
  v_last := (v->1->>'id')::bigint;
  if exists (select 1 from jsonb_array_elements(public.admin_settings_changes(null, v_today, v_today, v_last, 50)) e where (e->>'id')::bigint >= v_last) then
    raise exception 'the next page should start after the last shown';
  end if;
  if jsonb_array_length(public.admin_settings_changes(null, v_today - 3, v_today - 2)) <> 0 then raise exception 'days filter'; end if;
  begin
    perform public.admin_settings_changes(null, v_today, v_today - 1);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- A customer cannot read it, nor write the log or change a setting.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_settings_changes();
    raise exception 'a customer read the settings log';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'set local role authenticated';
  begin
    insert into public.admin_settings_log (setting, after) values ('payment_options', '{}');
    raise exception 'a logged-in user wrote the settings log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.admin_settings_log;
    raise exception 'a customer read the settings log table';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Without a login: refused before it starts.
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  begin
    perform public.admin_settings_changes();
    raise exception 'a visitor read the settings log';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  raise notice 'A. settings log OK';

  -- ------------------------------------------------------------------ B. QR scans counted too
  -- The website's /get-app route sends a scan as a usage event (from a visitor: no login).
  execute 'set local role anon';
  v_n := public.log_events('qr-console-ops-1', 'web', '[{"event": "app_download", "payload": {"from": "qr", "device": "android"}}]'::jsonb)
       + public.log_events('qr-console-ops-2', 'web', '[{"event": "app_download", "payload": {"from": "qr", "device": "ios"}}]'::jsonb)
       + public.log_events('console-ops-tap', 'web', '[{"event": "app_download", "payload": {"from": "popup", "device": "android"}}, {"event": "app_download", "payload": {"from": "top_bar", "device": "android"}}]'::jsonb);
  execute 'reset role';
  if v_n <> 4 then raise exception 'expected 4 download events, got %', v_n; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_app_downloads(v_today, v_today);
  if (v->>'scans')::int < 2 or (v->>'taps')::int < 2 or (v->>'total')::int <> (v->>'scans')::int + (v->>'taps')::int
     or (v->>'clicks')::int <> (v->>'taps')::int
     or (v->>'from_popup')::int + (v->>'from_top_bar')::int <> (v->>'taps')::int then
    raise exception 'taps, scans and total wrong: %', v;
  end if;
  if (select (d->>'scans')::int < 2 or (d->>'total')::int <> (d->>'taps')::int + (d->>'scans')::int from jsonb_array_elements(v->'days') d where d->>'day' = v_today::text) then
    raise exception 'per day wrong: %', v;
  end if;
  -- Scans are not visits that tapped.
  if (v->>'visits')::int > (select count(distinct session_id) from public.analytics_events
                              where event = 'app_download' and payload->>'from' is distinct from 'qr' and created_at >= core.ist_day_start()) then
    raise exception 'visits count scans: %', v;
  end if;
  raise notice 'B. QR scans OK';

  -- ------------------------------------------------------------------ C. Control room: yesterday until noon
  select i.product_id, p.name into v_x, v_x_name from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store order by p.name desc limit 1;
  update public.inventory set quantity = 0, reserved = 0 where store_id = v_store and product_id = v_x;
  delete from public.analytics_events where product_id = v_x and event = 'product_view';
  -- Looked at yesterday morning only.
  insert into public.analytics_events (session_id, app, event, store_id, product_id, created_at)
  select 'console-ops-' || g, 'app', 'product_view', v_store, v_x, core.ist_day_start(v_today - 1) + interval '10 hours' from generate_series(1, 80) g;
  v_items := public.report_admin_control_room_core(null, null)->'items';
  if exists (select 1 from jsonb_array_elements(v_items) it, jsonb_array_elements(it->'examples') e
              where it->>'kind' = 'wanted_out' and e->>'label' like v_x_name || ' · %') then
    raise exception 'yesterday''s views in today''s list';
  end if;
  if v_morning then
    if not exists (select 1 from jsonb_array_elements(v_items) it, jsonb_array_elements(it->'examples') e
                    where it->>'kind' = 'wanted_out_yesterday' and it->>'day' = (v_today - 1)::text
                      and it->>'title' = 'Out of stock and customers looked for it yesterday' and e->>'label' like v_x_name || ' · % · 80 view(s)') then
      raise exception 'before noon: yesterday''s list with its day should show: %', v_items;
    end if;
  elsif exists (select 1 from jsonb_array_elements(v_items) it where it->>'kind' = 'wanted_out_yesterday') then
    raise exception 'after noon: no yesterday list: %', v_items;
  end if;
  -- Looked at today too: today's list, with today's day, before yesterday's.
  insert into public.analytics_events (session_id, app, event, store_id, product_id, created_at)
  select 'console-ops-now-' || g, 'app', 'product_view', v_store, v_x, now() from generate_series(1, 80) g;
  v_items := public.report_admin_control_room_core(null, null)->'items';
  if not exists (select 1 from jsonb_array_elements(v_items) it, jsonb_array_elements(it->'examples') e
                  where it->>'kind' = 'wanted_out' and it->>'day' = v_today::text and e->>'label' like v_x_name || ' · % · 80 view(s)') then
    raise exception 'today''s list with its day: %', v_items;
  end if;
  if v_morning and (select min(o) filter (where it->>'kind' = 'wanted_out') > min(o) filter (where it->>'kind' = 'wanted_out_yesterday')
                      from jsonb_array_elements(v_items) with ordinality x(it, o)) then
    raise exception 'yesterday''s list should follow today''s';
  end if;
  -- Other rows carry no day; the Console's own call answers the same.
  if exists (select 1 from jsonb_array_elements(v_items) it where it->>'kind' not like 'wanted_out%' and it ? 'day') then
    raise exception 'only the looked-for lists carry a day';
  end if;
  if (public.admin_control_room()->'items') <> v_items then raise exception 'admin_control_room differs from the core'; end if;
  raise notice 'C. control room OK (morning: %)', v_morning;
end $$;
rollback;
