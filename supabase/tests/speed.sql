-- Runs after smoke.sql (speed build, 0152). The seven speed targets (settings, checks, the settings log),
-- the screen timings as usage events (only the timing kept: no user, store, product or words), the
-- server's and the Console's timings, Reports > Speed (the slowest 5% this week, green or red, the
-- trend, the report pages' "Report totals: time to build" signal), the weekly slow-question list (with
-- pg_stat_statements or without it), the catalogue purge queue (a description change queues the
-- product's page and its category pages; a price or stock change queues nothing; one waiting purge per
-- page; sent, retried, settled, no token; the alert after 5 minutes), the "nothing changed" answer for
-- the category lists, and the grants. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_prod public.products%rowtype;
  v_cat public.categories%rowtype;
  v_parent public.categories%rowtype;
  v_store uuid;
  r jsonb; t jsonb;
  v_err text;
  v_n integer;
  v_ids bigint[];
  v_tag text;
begin
  if v_admin is null or v_customer is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);

  -- ============================================================ 1. The targets as settings
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_speed_settings();
    raise exception 'a customer read the speed settings';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  r := public.admin_speed_settings();
  if jsonb_array_length(r->'targets') <> 7 then
    raise exception 'seven targets expected: %', r->'targets';
  end if;
  if (select jsonb_object_agg(x->>'key', (x->>'goal_ms')::integer) from jsonb_array_elements(r->'targets') x)
     <> '{"server": 300, "home": 2000, "reopen": 500, "search": 400, "add_to_cart": 100, "checkout_to_payment": 1500, "web_first_page": 2500}'::jsonb then
    raise exception 'the approved goals (3 Dec 2026) expected: %', r->'targets';
  end if;
  if (r->>'report_build_ms')::integer <> 2000 or (r->>'purge_alert_minutes')::integer <> 5 then
    raise exception 'report pages 2 s and the purge alert after 5 minutes expected: %', r;
  end if;
  r := public.admin_speed_set_target('search', 350);
  if (select (x->>'goal_ms')::integer from jsonb_array_elements(r->'targets') x where x->>'key' = 'search') <> 350 then
    raise exception 'the search goal was not saved: %', r;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'speed_targets' and admin_id = v_admin
                  and before = '{"key": "search", "goal_ms": 400}'::jsonb and after = '{"key": "search", "goal_ms": 350}'::jsonb) then
    raise exception 'the change is not in the settings log under the admin';
  end if;
  -- Saving the same value writes nothing.
  v_n := (select count(*) from public.admin_settings_log where setting = 'speed_targets');
  perform public.admin_speed_set_target('search', 350);
  if (select count(*) from public.admin_settings_log where setting = 'speed_targets') <> v_n then
    raise exception 'an unchanged save was logged';
  end if;
  foreach v_err in array array['home:5', 'home:70000', 'nope:300'] loop
    begin
      perform public.admin_speed_set_target(split_part(v_err, ':', 1), split_part(v_err, ':', 2)::integer);
      raise exception 'accepted %', v_err;
    exception when others then
      if sqlerrm not in ('BAD_VALUE', 'UNKNOWN_VALUE') then raise; end if;
    end;
  end loop;
  r := public.admin_speed_set(1500, null);
  if (r->>'report_build_ms')::integer <> 1500 or (r->>'purge_alert_minutes')::integer <> 5 then
    raise exception 'only the report limit should change: %', r;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'speed_settings' and after = '{"report_build_ms": 1500}'::jsonb) then
    raise exception 'the speed setting change is not logged';
  end if;
  begin
    perform public.admin_speed_set(null, 0);
    raise exception 'a purge alert after 0 minutes was accepted';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  perform public.admin_speed_set(2000, null);

  -- ============================================================ 2. Timings as usage events
  -- A signed-in customer's app sends timings among its usual events: only the timing is kept.
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  v_n := public.log_events('speed-test-session-1', 'app', jsonb_build_array(
    jsonb_build_object('event', 'screen_timing', 'store_id', gen_random_uuid(), 'product_id', gen_random_uuid(), 'query', 'my secret words',
                       'payload', jsonb_build_object('screen', 'home', 'ms', 1234.6, 'v', '1.4.0', 'net', '4g', 'phone', '9999900001', 'address', 'Flat 2')),
    jsonb_build_object('event', 'screen_timing', 'payload', jsonb_build_object('screen', 'search', 'ms', 380, 'net', 'pigeon')),
    -- Not timings: an unknown screen, out of range, no number.
    jsonb_build_object('event', 'screen_timing', 'payload', jsonb_build_object('screen', 'orders', 'ms', 100)),
    jsonb_build_object('event', 'screen_timing', 'payload', jsonb_build_object('screen', 'home', 'ms', 999999)),
    jsonb_build_object('event', 'screen_timing', 'payload', jsonb_build_object('screen', 'home', 'ms', 'fast')),
    jsonb_build_object('event', 'search', 'query', 'Toor dal', 'results', 3, 'available', 2)));
  if v_n <> 3 then
    raise exception 'two timings and the search expected, % kept', v_n;
  end if;
  if exists (select 1 from public.analytics_events where session_id = 'speed-test-session-1' and event = 'screen_timing'
              and (user_id is not null or store_id is not null or product_id is not null or query is not null)) then
    raise exception 'a timing kept a user, store, product or words';
  end if;
  if (select payload from public.analytics_events where session_id = 'speed-test-session-1' and payload->>'screen' = 'home')
     <> '{"screen": "home", "ms": 1235, "v": "1.4.0", "net": "4g"}'::jsonb then
    raise exception 'the timing payload should be only screen, ms, version and network: %',
      (select payload from public.analytics_events where session_id = 'speed-test-session-1' and payload->>'screen' = 'home');
  end if;
  if (select payload from public.analytics_events where session_id = 'speed-test-session-1' and payload->>'screen' = 'search') <> '{"screen": "search", "ms": 380}'::jsonb then
    raise exception 'an unknown network type should be left out';
  end if;
  -- The usual events keep what they kept (0095).
  if not exists (select 1 from public.analytics_events where session_id = 'speed-test-session-1' and event = 'search' and user_id = v_customer and query = 'toor dal') then
    raise exception 'the search event lost its details';
  end if;

  -- The server's and the Console's timings.
  begin
    perform public.speed_log_console('morning', 500);
    raise exception 'a customer logged a Console timing';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.speed_log_console('orders', 500);
    raise exception 'an unknown Console page was accepted';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  -- This week: the morning page slow (slowest 5% about 2.5 s), the scorecard quick.
  for i in 1..20 loop
    perform public.speed_log_console('morning', case when i = 20 then 4000 else 1000 + i * 50 end);
    perform public.speed_log_console('scorecard', 300);
  end loop;
  perform public.speed_log_server('place-order', 250, 200);
  perform public.speed_log_server('Bad Name', 10, 200);           -- ignored
  insert into public.speed_samples (source, name, ms, status, at)
  select 'server', 'place-order', 100 + g, 200, now() - interval '1 minute' from generate_series(1, 99) g;
  -- Last week, slower.
  insert into public.speed_samples (source, name, ms, status, at)
  select 'server', 'place-order', 400, 200, (core.speed_week(now()) - 3)::timestamp at time zone 'Asia/Kolkata' from generate_series(1, 10);

  -- More app timings this week: Home mostly 1.2 s, one slow; the website's Home is not the app's.
  insert into public.analytics_events (session_id, app, event, payload, created_at)
  select 'speed-test-session-2', 'app', 'screen_timing', jsonb_build_object('screen', 'home', 'ms', case when g = 40 then 9000 else 1200 end), now() - interval '1 minute'
    from generate_series(1, 40) g;
  insert into public.analytics_events (session_id, app, event, payload, created_at)
  select 'speed-test-session-3', 'web', 'screen_timing', jsonb_build_object('screen', 'home', 'ms', 30000), now() - interval '1 minute'
    from generate_series(1, 40) g;
  insert into public.analytics_events (session_id, app, event, payload, created_at)
  select 'speed-test-session-3', 'web', 'screen_timing', jsonb_build_object('screen', 'search', 'ms', 900), now() - interval '1 minute'
    from generate_series(1, 5) g;

  -- ============================================================ 3. Reports > Speed
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_speed_report(8);
    raise exception 'a customer read Reports > Speed';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  r := public.admin_speed_report(8);
  if (r->>'week')::date <> core.speed_week(now()) or jsonb_array_length(r->'targets') <> 7 then
    raise exception 'this India week and seven targets expected: %', r;
  end if;
  select x into t from jsonb_array_elements(r->'targets') x where x->>'key' = 'server';
  -- 100 answers this week: 101..199 ms and one of 250 ms; the slowest 5% starts about 195 ms.
  if (t->>'samples')::integer <> 100 or (t->>'p95_ms')::integer not between 190 and 200 or t->>'status' <> 'green' then
    raise exception 'server: 100 answers, slowest 5%% about 195 ms, green expected: %', t;
  end if;
  if jsonb_array_length(t->'trend') <> 8 or (t->'trend'->-1->>'week')::date <> core.speed_week(now())
     or (t->'trend'->-2->>'p95_ms')::integer <> 400 or (t->'trend'->-2->>'samples')::integer <> 10 then
    raise exception 'the trend should end with this week and show last week''s 400 ms: %', t->'trend';
  end if;
  select x into t from jsonb_array_elements(r->'targets') x where x->>'key' = 'home';
  -- The app's Home only (the website's slow ones do not count): 41 timings including the first test's.
  if (t->>'samples')::integer <> 41 or (t->>'p95_ms')::integer <> 1200 or t->>'status' <> 'green' then
    raise exception 'app Home: 41 timings, slowest 5%% 1200 ms, green expected: %', t;
  end if;
  select x into t from jsonb_array_elements(r->'targets') x where x->>'key' = 'search';
  if t->>'status' <> 'red' or (t->>'app_p95_ms')::integer <> 380 or (t->>'web_p95_ms')::integer <> 900 then
    raise exception 'search: red over 350 ms, the app and the website apart: %', t;
  end if;
  select x into t from jsonb_array_elements(r->'targets') x where x->>'key' = 'reopen';
  if t->>'status' is not null or (t->>'samples')::integer <> 0 then
    raise exception 'a target with no timings has no colour: %', t;
  end if;
  select x into t from jsonb_array_elements(r->'reports') x where x->>'page' = 'morning';
  if not (t->>'red')::boolean or (t->>'samples')::integer <> 20 or (t->>'p95_ms')::integer <= 2000 then
    raise exception 'the morning page over 2 s: "Report totals: time to build" expected: %', t;
  end if;
  select x into t from jsonb_array_elements(r->'reports') x where x->>'page' = 'scorecard';
  if (t->>'red')::boolean or (t->>'p95_ms')::integer <> 300 then
    raise exception 'the scorecard is quick: %', t;
  end if;

  -- ============================================================ 4. The weekly slow-question list
  r := public.run_speed_weekly();
  if (r->>'week')::date <> core.speed_week(now()) - 7 then
    raise exception 'the weekly list is about the week that just ended: %', r;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_stat_statements')
     and coalesce(current_setting('shared_preload_libraries', true), '') ~ 'pg_stat_statements' then
    if not (r->>'available')::boolean or (select count(*) from public.speed_slow_queries where week = (r->>'week')::date) > 10 then
      raise exception 'with pg_stat_statements loaded the list is taken, ten at most: %', r;
    end if;
  else
    if (r->>'available')::boolean or not exists (select 1 from public.speed_slow_query_runs where week = (r->>'week')::date and not available and note is not null) then
      raise exception 'without pg_stat_statements the week says why: %', r;
    end if;
  end if;
  r := public.admin_speed_report(8);
  if (r->'slow_queries'->>'week')::date <> core.speed_week(now()) - 7 or r->'slow_queries'->'available' is null then
    raise exception 'the report shows the latest list: %', r->'slow_queries';
  end if;
  -- An admin can take it for the week so far.
  r := public.admin_speed_take_slow_queries();
  if (r->>'week')::date <> core.speed_week(now()) then
    raise exception 'taken now: this week expected: %', r;
  end if;

  -- ============================================================ 5. The catalogue purge queue
  delete from public.catalog_purges;
  select p.* into v_prod from public.products p join public.categories c on c.id = p.category_id
   where p.owner_store_id is null and c.parent_id is not null and c.owner_store_id is null order by p.slug limit 1;
  select * into v_cat from public.categories where id = v_prod.category_id;
  select * into v_parent from public.categories where id = v_cat.parent_id;
  -- Price, MRP and stock are always live: a change to them purges nothing.
  update public.products set price = price - 1 where id = v_prod.id and price > 1;
  update public.products set mrp = mrp + 100 where id = v_prod.id;
  update public.inventory set quantity = quantity + 1 where product_id = v_prod.id;
  if exists (select 1 from public.catalog_purges) then
    raise exception 'a price or stock change queued a purge: %', (select array_agg(path) from public.catalog_purges);
  end if;
  -- A description change: the product's page and its category pages (its own and its parent's).
  update public.products set description = coalesce(description, '') || ' Now in a new pack.' where id = v_prod.id;
  if (select array_agg(path order by path) from public.catalog_purges where status = 'waiting')
     <> (select array_agg(x order by x) from unnest(array['/product/' || v_prod.slug, '/category/' || v_cat.slug, '/category/' || v_parent.slug]
                                                     || case when v_parent.parent_id is not null then array(select '/category/' || slug from public.categories where id = v_parent.parent_id) else '{}'::text[] end) x) then
    raise exception 'the product''s page and its category pages expected: %', (select array_agg(path order by path) from public.catalog_purges);
  end if;
  -- More changes before it is sent ride on the same waiting purge.
  v_n := (select count(*) from public.catalog_purges);
  update public.products set images = images || array['https://example.com/new.jpg'] where id = v_prod.id;
  update public.products set name = name || ' ' where id = v_prod.id;
  if (select count(*) from public.catalog_purges) <> v_n then
    raise exception 'one waiting purge per page expected';
  end if;
  -- A category change: its pages and its parent's.
  delete from public.catalog_purges;
  update public.categories set description = 'Fresh from the mill.' where id = v_cat.id;
  if not exists (select 1 from public.catalog_purges where path = '/category/' || v_cat.slug and reason = 'category')
     or not exists (select 1 from public.catalog_purges where path = '/category/' || v_parent.slug)
     or exists (select 1 from public.catalog_purges where path like '/product/%') then
    raise exception 'the category''s pages expected: %', (select array_agg(path) from public.catalog_purges);
  end if;

  -- The function's side (the service key only).
  delete from public.catalog_purges;
  update public.products set description = description || '.' where id = v_prod.id;
  perform set_config('request.jwt.claim.sub', '', true);
  -- No token: marked so, never an alert.
  r := public.catalog_purge_take(300);
  v_ids := array(select (x->>'id')::bigint from jsonb_array_elements(r) x);
  if cardinality(v_ids) < 2 or exists (select 1 from jsonb_array_elements(r) x where (x->>'second')::boolean) then
    raise exception 'the waiting purges should be taken: %', r;
  end if;
  if public.catalog_purge_take(300) <> '[]'::jsonb then
    raise exception 'taken purges are held a minute';
  end if;
  perform public.catalog_purge_report(v_ids, false, null, false);
  if exists (select 1 from public.catalog_purges where status <> 'no_token') then
    raise exception 'without a token the purges are marked no_token';
  end if;
  update public.catalog_purges set queued_at = now() - interval '1 hour';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.catalog_purge_alert()->>'alert')::boolean then
    raise exception 'no alert without a token';
  end if;

  -- With a token: a failure retries in seconds; after 5 minutes waiting the Console's alert.
  delete from public.catalog_purges;
  update public.products set description = description || '.' where id = v_prod.id;
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.catalog_purge_take(300);
  v_ids := array(select (x->>'id')::bigint from jsonb_array_elements(r) x);
  perform public.catalog_purge_report(v_ids, false, 'Cloudflare answered 500', true);
  if exists (select 1 from public.catalog_purges where status <> 'waiting' or attempts <> 1 or next_try_at > now() + interval '6 seconds' or last_error is null) then
    raise exception 'a failed purge waits a few seconds and tries again';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.catalog_purge_alert()->>'alert')::boolean then
    raise exception 'no alert before 5 minutes';
  end if;
  update public.catalog_purges set queued_at = now() - interval '6 minutes';
  r := public.catalog_purge_alert();
  if not (r->>'alert')::boolean or (r->>'late')::integer <> cardinality(v_ids) or r->>'last_error' <> 'Cloudflare answered 500' then
    raise exception 'the alert after 5 minutes unpurged expected: %', r;
  end if;
  if not (public.admin_speed_report(8)->'purge'->>'alert')::boolean then
    raise exception 'Reports > Speed shows the alert too';
  end if;
  -- Sent: purged once, then once more after the website's own copy refreshed, then done.
  perform set_config('request.jwt.claim.sub', '', true);
  update public.catalog_purges set next_try_at = now();
  r := public.catalog_purge_take(300);
  perform public.catalog_purge_report(array(select (x->>'id')::bigint from jsonb_array_elements(r) x), true, null, true);
  if exists (select 1 from public.catalog_purges where status <> 'settling' or purged_at is null or next_try_at < now() + interval '60 seconds') then
    raise exception 'purged once, settling for about 70 seconds expected';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.catalog_purge_alert()->>'alert')::boolean then
    raise exception 'a purged page is no longer an alert';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.catalog_purges set next_try_at = now();
  r := public.catalog_purge_take(300);
  if exists (select 1 from jsonb_array_elements(r) x where not (x->>'second')::boolean) or jsonb_array_length(r) = 0 then
    raise exception 'the second purge is marked second: %', r;
  end if;
  perform public.catalog_purge_report(array(select (x->>'id')::bigint from jsonb_array_elements(r) x), true, null, true);
  if exists (select 1 from public.catalog_purges where status <> 'done' or done_at is null) then
    raise exception 'after the second purge: done';
  end if;
  -- A B2B shop's own product has no public page: nothing queued.
  delete from public.catalog_purges;
  select id into v_store from public.stores limit 1;
  update public.products set owner_store_id = v_store where id = v_prod.id;
  delete from public.catalog_purges;
  update public.products set description = 'Our own pack.' where id = v_prod.id;
  if exists (select 1 from public.catalog_purges) then
    raise exception 'a shop''s own item has no public page to purge';
  end if;
  update public.products set owner_store_id = null where id = v_prod.id;
  -- The weekly clean-up keeps the queue small.
  update public.catalog_purges set status = 'done', done_at = now() - interval '8 days';
  perform public.run_speed_weekly();
  if exists (select 1 from public.catalog_purges where done_at < now() - interval '7 days') then
    raise exception 'old purges are cleared weekly';
  end if;

  -- ============================================================ 6. "Nothing changed" for the category lists
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  r := public.categories_if_changed(null, 'dark_store', null);
  if not (r->>'changed')::boolean or jsonb_typeof(r->'categories') <> 'array' or r->>'etag' is null then
    raise exception 'the first answer carries the list and its tag: %', left(r::text, 300);
  end if;
  v_tag := r->>'etag';
  t := public.categories_if_changed(null, 'dark_store', v_tag);
  if t <> jsonb_build_object('changed', false, 'etag', v_tag) then
    raise exception 'the same tag gets the one-line no: %', t;
  end if;
  if (public.categories_if_changed(null, 'dark_store', 'old-tag')->>'changed')::boolean is not true then
    raise exception 'another tag gets the list';
  end if;
  -- The rows are the same as the list the app used before.
  if (select count(*) from public.default_list_categories('dark_store')) <> jsonb_array_length(r->'categories') then
    raise exception 'the list should be the default list''s';
  end if;
  r := public.categories_if_changed(null, null, null);
  if (select count(*) from public.store_categories(null)) <> jsonb_array_length(r->'categories') then
    raise exception 'without a list, RATION''s categories';
  end if;
  reset role;
  -- A category renamed: the tag changes.
  update public.categories set name = name || ' and more'
   where id = (select (x->>'id')::uuid from jsonb_array_elements(r->'categories') x limit 1);
  if (public.categories_if_changed(null, null, r->>'etag')->>'changed')::boolean is not true then
    raise exception 'a renamed category changes the tag';
  end if;

  -- ============================================================ 7. Grants
  if has_function_privilege('anon', 'public.speed_log_server(text, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.speed_log_server(text, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.catalog_purge_take(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.catalog_purge_report(bigint[], boolean, text, boolean)', 'execute')
     or has_function_privilege('anon', 'public.admin_speed_report(integer)', 'execute')
     or has_function_privilege('anon', 'public.run_speed_weekly()', 'execute')
     or has_function_privilege('authenticated', 'public.run_catalog_purge()', 'execute') then
    raise exception 'the service''s and the job''s functions must not be open to logins or visitors';
  end if;
  if not has_function_privilege('service_role', 'public.speed_log_server(text, integer, integer)', 'execute')
     or not has_function_privilege('service_role', 'public.catalog_purge_take(integer)', 'execute')
     or not has_function_privilege('anon', 'public.categories_if_changed(uuid, text, text)', 'execute') then
    raise exception 'the service and visitors lost what they need';
  end if;
  if exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
              and table_name in ('speed_targets', 'speed_settings', 'speed_samples', 'catalog_purges', 'catalog_purge_state', 'speed_slow_queries')
              and grantee in ('anon', 'authenticated')) then
    raise exception 'the speed tables are read only through the functions';
  end if;
end $$;
rollback;
