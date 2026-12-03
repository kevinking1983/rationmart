-- 0152: the speed targets, measuring the screens, catalogue pages from Cloudflare (build "speed",
-- 3 Dec 2026; next-level review points 18, 19, 22, the signal of point 23, and point 25's "nothing
-- changed" answers for the category lists).
--
-- 1. The seven speed targets (speed_targets): goals until measured, kept as settings the team changes in
--    Console > Settings > Speed targets (logged in the settings log as "speed_targets"). With them
--    speed_settings: when a report page counts as slow ("Report totals: time to build", 2 seconds) and
--    how long a catalogue purge may wait before the Console shows an alert (5 minutes).
-- 2. Measuring. The customer app and the website send only timings (which screen, milliseconds, the app
--    version and the network type when known) as usage events (analytics_events 'screen_timing', through
--    log_events): no user id is kept on them (stored empty), nothing personal in them. The edge functions
--    log each answer's duration (speed_samples 'server', through speed_log_server, service only); the
--    Console times its morning page and store scorecard (speed_samples 'console', speed_log_console).
--    Weekly, the ten slowest database questions of the week (speed_slow_queries) from pg_stat_statements
--    when the database has it loaded (Supabase's image does); without it the week is recorded as "not
--    available" with the reason, and the list starts by itself once it is.
-- 3. Reports > Speed (admin_speed_report; Console 1 = Console 2): each target with this week's slowest 5%
--    (95th percentile), green or red against its goal, the trend over the last weeks, the report pages'
--    times with the signal "Report totals: time to build", the slow-question list and the purge queue.
-- 4. Catalogue pages from Cloudflare. A change to a product's description or photo (name, slug,
--    description, photos, photo credit, category, brand, on or off sale) or to a category queues a purge of
--    that product's page and its category pages (catalog_purges). The cloudflare-purge function sends them
--    to Cloudflare's API when a Cloudflare API token is configured on production (the owner adds it later),
--    retrying every few seconds; once purged it purges again about 70 seconds later, after the website's own
--    copy (kept up to 60 seconds) has refreshed. After 5 minutes (the setting) unpurged, the Console shows an
--    alert (catalog_purge_alert). Without a token every saved copy simply expires after 5 minutes. Price,
--    MRP, offers, coupons, stock, the most a customer may buy, pack size and weight, the veg mark and the
--    delivery time are never part of a cached page, so nothing here is about them.
-- 5. "Nothing changed" answers for the category lists (categories_if_changed): the app and the website send
--    the tag of the list they hold and get a one-line "no change" when it is the same.
--
-- New: speed_targets, speed_settings, speed_samples, speed_slow_queries, speed_slow_query_runs,
-- speed_query_marks, catalog_purges, catalog_purge_state; the functions below; two triggers
-- (products_catalog_purge on products, categories_catalog_purge on categories); two scheduled jobs
-- (ration-catalog-purge every minute, ration-speed-weekly on Monday mornings).
-- Replaced (latest definitions in brackets): log_events (0095), the analytics_events event check (0095).
-- Nothing else existing is replaced. No AI anywhere here.

-- ---------------------------------------------------------------------------------------------
-- 1. The targets and the speed settings
-- ---------------------------------------------------------------------------------------------
create table public.speed_targets (
  key text primary key check (key in ('server', 'home', 'reopen', 'search', 'add_to_cart', 'checkout_to_payment', 'web_first_page')),
  -- The goal in milliseconds: green at or under it this week (slowest 5%), red over it.
  goal_ms integer not null check (goal_ms between 10 and 60000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.speed_targets (key, goal_ms) values
  ('server', 300), ('home', 2000), ('reopen', 500), ('search', 400), ('add_to_cart', 100),
  ('checkout_to_payment', 1500), ('web_first_page', 2500)
on conflict (key) do nothing;
alter table public.speed_targets enable row level security;  -- no policies: the functions below
revoke all on table public.speed_targets from public, anon, authenticated;
grant select on table public.speed_targets to service_role;
create trigger log_setting_change after update on public.speed_targets
  for each row execute function core.log_setting_change('speed_targets', 'key');

create table public.speed_settings (
  id boolean primary key default true check (id),
  -- The morning page or the store scorecard slower than this (slowest 5% this week): "Report totals: time to build" (point 23).
  report_build_ms integer not null default 2000 check (report_build_ms between 200 and 60000),
  -- A catalogue purge still waiting after this many minutes: the Console's alert.
  purge_alert_minutes integer not null default 5 check (purge_alert_minutes between 1 and 60),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.speed_settings (id) values (true) on conflict do nothing;
alter table public.speed_settings enable row level security;
revoke all on table public.speed_settings from public, anon, authenticated;
grant select on table public.speed_settings to service_role;
create trigger log_setting_change after update on public.speed_settings
  for each row execute function core.log_setting_change('speed_settings');

-- What each target is measured on: the screen named in the timing events, or the server's answers.
create or replace function core.speed_target_screen(p_key text)
returns text language sql immutable as $$
  select case p_key when 'web_first_page' then 'first_page' when 'server' then null else p_key end;
$$;

create or replace function core.speed_settings_json()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'targets', (select jsonb_agg(jsonb_build_object('key', t.key, 'goal_ms', t.goal_ms, 'updated_at', t.updated_at,
                                                    'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = t.updated_by))
                                 order by array_position(array['server', 'home', 'reopen', 'search', 'add_to_cart', 'checkout_to_payment', 'web_first_page'], t.key))
                  from public.speed_targets t),
    'report_build_ms', s.report_build_ms,
    'purge_alert_minutes', s.purge_alert_minutes)
    from public.speed_settings s;
$$;

create or replace function public.admin_speed_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.speed_settings_json();
end;
$$;

-- One target's goal (milliseconds).
create or replace function public.admin_speed_set_target(p_key text, p_goal_ms integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.speed_targets where key = p_key) then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if p_goal_ms is null or p_goal_ms < 10 or p_goal_ms > 60000 then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.speed_targets set goal_ms = p_goal_ms, updated_by = auth.uid(), updated_at = now()
   where key = p_key and goal_ms is distinct from p_goal_ms;
  return core.speed_settings_json();
end;
$$;

-- The report pages' limit and the purge alert's wait (either may be left empty to keep it).
create or replace function public.admin_speed_set(p_report_build_ms integer default null, p_purge_alert_minutes integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p_report_build_ms is not null and p_report_build_ms not between 200 and 60000)
     or (p_purge_alert_minutes is not null and p_purge_alert_minutes not between 1 and 60) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.speed_settings
     set report_build_ms = coalesce(p_report_build_ms, report_build_ms),
         purge_alert_minutes = coalesce(p_purge_alert_minutes, purge_alert_minutes),
         updated_by = auth.uid(), updated_at = now()
   where id and (report_build_ms, purge_alert_minutes) is distinct from
                (coalesce(p_report_build_ms, report_build_ms), coalesce(p_purge_alert_minutes, purge_alert_minutes));
  return core.speed_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Measuring: screen timings as usage events, the server's and the Console's own timings
-- ---------------------------------------------------------------------------------------------
-- As 0095, with 'screen_timing'.
alter table public.analytics_events drop constraint analytics_events_event_check;
alter table public.analytics_events add constraint analytics_events_event_check
  check (event in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                   'checkout_error', 'order_placed', 'app_download', 'screen_timing'));

-- As 0095, with the timings: a 'screen_timing' event keeps only the screen, the milliseconds, the app
-- version and the network type (a fixed list); no user id, store, product or search words are kept on
-- it, whatever the app sends.
create or replace function public.log_events(p_session text, p_app text, p_events jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if p_session is null or length(p_session) not between 8 and 64 or p_app not in ('app', 'web')
     or p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  insert into public.analytics_events (user_id, session_id, app, event, section, store_id, product_id, query, results, available, quantity, payload)
  select case when e->>'event' = 'screen_timing' then null else auth.uid() end, p_session, p_app, e->>'event',
         case when e->>'section' in ('ten_min', 'two_day', 'b2b') then e->>'section' end,
         case when e->>'event' <> 'screen_timing' and e->>'store_id' ~* '^[0-9a-f-]{36}$' then (e->>'store_id')::uuid end,
         case when e->>'event' <> 'screen_timing' and e->>'product_id' ~* '^[0-9a-f-]{36}$' then (e->>'product_id')::uuid end,
         case when e->>'event' <> 'screen_timing' then left(nullif(trim(lower(e->>'query')), ''), 120) end,
         case when e->>'event' <> 'screen_timing' and e->>'results' ~ '^\d{1,6}$' then (e->>'results')::int end,
         case when e->>'event' <> 'screen_timing' and e->>'available' ~ '^-?\d{1,7}$' then (e->>'available')::int end,
         case when e->>'event' <> 'screen_timing' and e->>'quantity' ~ '^\d{1,4}$' then (e->>'quantity')::int end,
         case when e->>'event' = 'screen_timing' then core.speed_timing_payload(e->'payload')
              when jsonb_typeof(e->'payload') = 'object' and length((e->'payload')::text) <= 4000 then e->'payload' end
    from (select value as e from jsonb_array_elements(p_events) limit 50) x
   where e->>'event' in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                         'checkout_error', 'order_placed', 'app_download', 'screen_timing')
     and (e->>'event' <> 'screen_timing' or core.speed_timing_payload(e->'payload') is not null)
     and (e->>'event' <> 'order_placed'
          or (auth.uid() is not null and e->'payload'->>'order_id' ~* '^[0-9a-f-]{36}$'
              and exists (select 1 from public.orders o where o.id = (e->'payload'->>'order_id')::uuid and o.user_id = auth.uid())));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.log_events(text, text, jsonb) from public;
grant execute on function public.log_events(text, text, jsonb) to anon, authenticated;

-- A timing's payload, cleaned: { screen, ms, v (app version), net (network type) }, or null when it is
-- not a timing (unknown screen, milliseconds out of range). Only these keys survive.
create or replace function core.speed_timing_payload(p jsonb)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p) = 'object'
                and p->>'screen' in ('home', 'reopen', 'search', 'add_to_cart', 'checkout_to_payment', 'first_page')
                and p->>'ms' ~ '^\d{1,6}(\.\d+)?$' and (p->>'ms')::numeric <= 120000
              then jsonb_strip_nulls(jsonb_build_object(
                     'screen', p->>'screen',
                     'ms', round((p->>'ms')::numeric)::integer,
                     'v', case when p->>'v' ~ '^[0-9A-Za-z.+-]{1,24}$' then p->>'v' end,
                     'net', case when p->>'net' in ('slow-2g', '2g', '3g', '4g', '5g', 'wifi', 'cellular', 'ethernet', 'none', 'other') then p->>'net' end))
         end;
$$;

-- The server's own timings (edge functions) and the Console's report pages.
create table public.speed_samples (
  id bigint generated always as identity primary key,
  source text not null check (source in ('server', 'console')),
  -- server: the function's name; console: the page (morning, scorecard).
  name text not null check (name ~ '^[a-z0-9-]{1,40}$'),
  ms integer not null check (ms between 0 and 600000),
  status smallint,
  at timestamptz not null default now()
);
create index speed_samples_at on public.speed_samples (source, at);
alter table public.speed_samples enable row level security;  -- no policies: the functions below
revoke all on table public.speed_samples from public, anon, authenticated;
grant select on table public.speed_samples to service_role;

-- An edge function's answer: its name, how long it took and its status (the service key only).
create or replace function public.speed_log_server(p_fn text, p_ms integer, p_status integer default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_fn !~ '^[a-z0-9-]{1,40}$' or p_ms is null or p_ms < 0 then
    return;
  end if;
  insert into public.speed_samples (source, name, ms, status)
  values ('server', p_fn, least(p_ms, 600000), case when p_status between 100 and 599 then p_status end);
end;
$$;

-- A Console report page's time to show its figures (admins; the morning page and the store scorecard).
create or replace function public.speed_log_console(p_page text, p_ms integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_page not in ('morning', 'scorecard') or p_ms is null or p_ms < 0 then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  insert into public.speed_samples (source, name, ms) values ('console', p_page, least(p_ms, 600000));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The weekly list of the slowest database questions
-- ---------------------------------------------------------------------------------------------
-- pg_stat_statements: Supabase's database image loads it (shared_preload_libraries) and creates it in
-- the extensions schema; switched on here too where it is loaded but not created yet. Where it is not
-- loaded (a plain Postgres, as in CI) nothing is created and the weekly list says so.
do $$
begin
  if coalesce(current_setting('shared_preload_libraries', true), '') ~ 'pg_stat_statements'
     and not exists (select 1 from pg_extension where extname = 'pg_stat_statements') then
    create extension pg_stat_statements with schema extensions;
  end if;
exception when others then
  raise notice 'pg_stat_statements not switched on: %', sqlerrm;
end $$;

create table public.speed_slow_query_runs (
  week date primary key,             -- the India week (Monday) the list is about
  available boolean not null,
  note text,                         -- why not available
  taken_at timestamptz not null default now()
);
create table public.speed_slow_queries (
  week date not null references public.speed_slow_query_runs (week) on delete cascade,
  rank smallint not null check (rank between 1 and 10),
  queryid bigint,
  query text not null,               -- as pg_stat_statements keeps it: values replaced by $1, $2 ...
  calls bigint not null,
  mean_ms numeric not null,
  total_ms numeric not null,
  rows bigint,
  primary key (week, rank)
);
-- The counters at the last list, so each week's list counts only that week's calls.
create table public.speed_query_marks (
  queryid bigint primary key,
  calls bigint not null,
  total_ms double precision not null,
  taken_at timestamptz not null default now()
);
alter table public.speed_slow_query_runs enable row level security;
alter table public.speed_slow_queries enable row level security;
alter table public.speed_query_marks enable row level security;
revoke all on table public.speed_slow_query_runs, public.speed_slow_queries, public.speed_query_marks from public, anon, authenticated;
grant select on table public.speed_slow_query_runs, public.speed_slow_queries to service_role;

-- The India week (its Monday) of a moment.
create or replace function core.speed_week(p_at timestamptz)
returns date language sql immutable as $$
  select date_trunc('week', p_at at time zone 'Asia/Kolkata')::date;
$$;

-- Takes the list for p_week (default: the week that just ended): the ten questions with the highest
-- average time per call since the last list (calls and time counted since then), leaving out
-- maintenance and schema statements and the statistics' own query. Replaces that week's list.
create or replace function core.speed_take_slow_queries(p_week date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_week date := coalesce(p_week, core.speed_week(now()) - 7);
  v_schema text;
  v_n integer := 0;
begin
  select n.nspname into v_schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pg_stat_statements';
  delete from public.speed_slow_query_runs where week = v_week;
  if v_schema is null then
    insert into public.speed_slow_query_runs (week, available, note)
    values (v_week, false, 'pg_stat_statements is not switched on in this database');
    return jsonb_build_object('week', v_week, 'available', false);
  end if;
  begin
    create temporary table speed_now on commit drop as select 0::bigint as queryid, ''::text as query, 0::bigint as calls, 0::double precision as total_ms, 0::bigint as rows limit 0;
    execute format(
      'insert into speed_now select s.queryid, s.query, s.calls, s.total_exec_time, s.rows
         from %I.pg_stat_statements s
        where s.dbid = (select oid from pg_database where datname = current_database()) and s.queryid is not null', v_schema);
  exception when others then
    drop table if exists speed_now;
    insert into public.speed_slow_query_runs (week, available, note)
    values (v_week, false, left('pg_stat_statements is not loaded: ' || sqlerrm, 300));
    return jsonb_build_object('week', v_week, 'available', false);
  end;
  insert into public.speed_slow_query_runs (week, available) values (v_week, true);
  insert into public.speed_slow_queries (week, rank, queryid, query, calls, mean_ms, total_ms, rows)
  select v_week, row_number() over (order by d.mean_ms desc, d.queryid), d.queryid, left(d.query, 2000), d.calls,
         round(d.mean_ms::numeric, 2), round(d.total_ms::numeric, 1), d.rows
    from (select x.queryid, x.query,
                 -- Counters lower than the mark mean the statistics were reset: count from zero.
                 case when x.calls >= coalesce(m.calls, 0) then x.calls - coalesce(m.calls, 0) else x.calls end as calls,
                 case when x.calls >= coalesce(m.calls, 0) then x.total_ms - coalesce(m.total_ms, 0) else x.total_ms end as total_ms,
                 x.rows
            from (select queryid, max(query) as query, sum(calls) as calls, sum(total_ms) as total_ms, sum(rows) as rows from speed_now group by queryid) x
            left join public.speed_query_marks m on m.queryid = x.queryid) c
    cross join lateral (select c.queryid, c.query, c.calls, c.total_ms, c.rows, c.total_ms / nullif(c.calls, 0) as mean_ms) d
   where d.calls > 0
     and d.query !~* '^\s*(vacuum|analyze|create|alter|drop|grant|revoke|comment|copy|begin|commit|rollback|set|reset|show|reindex|cluster|checkpoint|discard|deallocate|listen|notify|truncate|lock|savepoint|release)\M'
     and d.query !~* 'pg_stat_statements|speed_take_slow_queries|run_speed_weekly'
   order by d.mean_ms desc, d.queryid
   limit 10;
  get diagnostics v_n = row_count;
  delete from public.speed_query_marks;
  insert into public.speed_query_marks (queryid, calls, total_ms)
  select queryid, sum(calls), sum(total_ms) from speed_now group by queryid;
  drop table if exists speed_now;
  return jsonb_build_object('week', v_week, 'available', true, 'rows', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Catalogue pages from Cloudflare: the purge queue
-- ---------------------------------------------------------------------------------------------
create table public.catalog_purges (
  id bigint generated always as identity primary key,
  -- A website path: a product page (/product/<slug>, purged as that page) or a category
  -- (/category/<slug>, purged with everything under it: its ?sub= and filter addresses).
  path text not null check (path ~ '^/(product|category)/[^/?#[:space:]]+$'),
  reason text not null check (reason in ('product', 'category')),
  -- waiting: not purged yet; settling: purged once, purged again after the website's own copy refreshed;
  -- done; no_token: no Cloudflare API token configured (the 5-minute expiry refreshes it).
  status text not null default 'waiting' check (status in ('waiting', 'settling', 'done', 'no_token')),
  attempts integer not null default 0,
  last_error text,
  queued_at timestamptz not null default now(),
  next_try_at timestamptz not null default now(),
  purged_at timestamptz,
  done_at timestamptz
);
-- One waiting purge per path: more changes before it is sent ride on the same one.
create unique index catalog_purges_waiting on public.catalog_purges (path) where status = 'waiting';
create index catalog_purges_due on public.catalog_purges (next_try_at) where status in ('waiting', 'settling');
create index catalog_purges_queued on public.catalog_purges (queued_at);
alter table public.catalog_purges enable row level security;
revoke all on table public.catalog_purges from public, anon, authenticated;
grant select on table public.catalog_purges to service_role;

create table public.catalog_purge_state (
  id boolean primary key default true check (id),
  -- When the purge function last ran with a Cloudflare API token (null: never; no alert without one).
  token_seen_at timestamptz,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  kicked_at timestamptz
);
insert into public.catalog_purge_state (id) values (true) on conflict do nothing;
alter table public.catalog_purge_state enable row level security;
revoke all on table public.catalog_purge_state from public, anon, authenticated;
grant select on table public.catalog_purge_state to service_role;

-- The category pages of some categories: each one's own and its parents' (/category/<slug>), RATION's
-- categories only (a B2B shop's own have no public page).
create or replace function core.category_purge_paths(p_ids uuid[])
returns text[] language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, c.slug, c.owner_store_id, 0 as depth from public.categories c where c.id = any(p_ids)
    union all
    select p.id, p.parent_id, p.slug, p.owner_store_id, up.depth + 1
      from public.categories p join up on p.id = up.parent_id
     where up.depth < 6
  )
  select coalesce(array_agg(distinct '/category/' || slug), '{}') from up where owner_store_id is null;
$$;

-- Starts the purge function now (at most every 5 seconds; the every-minute job picks up the rest), when
-- the functions are set up (as kick_morning_route, 0144).
create or replace function core.kick_catalog_purge()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  update public.catalog_purge_state set kicked_at = now()
   where id and (kicked_at is null or kicked_at < now() - interval '5 seconds');
  if not found then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return;
  end if;
  perform net.http_post(url := v_url || '/cloudflare-purge', body := '{}'::jsonb,
                        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
                        timeout_milliseconds := 60000);
end;
$$;

-- Queues paths (a waiting purge of the same path takes the new change too) and starts the function.
create or replace function core.catalog_purge_queue(p_paths text[], p_reason text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  insert into public.catalog_purges (path, reason)
  select distinct p, p_reason from unnest(p_paths) p
   where p ~ '^/(product|category)/[^/?#[:space:]]+$'
  on conflict (path) where status = 'waiting' do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform core.kick_catalog_purge();
  end if;
  return n;
end;
$$;

-- A product's description or photo changed: its page (old and new address) and its category pages.
create or replace function core.products_catalog_purge()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_paths text[];
begin
  -- A B2B shop's own items have no public page.
  if old.owner_store_id is not null and new.owner_store_id is not null then
    return null;
  end if;
  v_paths := array['/product/' || new.slug] || case when old.slug is distinct from new.slug then array['/product/' || old.slug] else '{}'::text[] end
             || core.category_purge_paths(array[old.category_id, new.category_id]);
  perform core.catalog_purge_queue(v_paths, 'product');
  return null;
end;
$$;
create trigger products_catalog_purge after update on public.products
  for each row
  when (old.name is distinct from new.name or old.slug is distinct from new.slug or old.description is distinct from new.description
        or old.images is distinct from new.images or old.image_credit is distinct from new.image_credit
        or old.category_id is distinct from new.category_id or old.brand_id is distinct from new.brand_id
        or old.is_active is distinct from new.is_active or old.admin_hidden is distinct from new.admin_hidden)
  execute function core.products_catalog_purge();

-- A category's name, address, description, photo, place or switch changed: its pages and its parents'.
create or replace function core.categories_catalog_purge()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_store_id is not null and old.owner_store_id is not null then
    return null;
  end if;
  perform core.catalog_purge_queue(
    core.category_purge_paths(array[new.id, old.parent_id, new.parent_id])
      || case when old.slug is distinct from new.slug and old.owner_store_id is null then array['/category/' || old.slug] else '{}'::text[] end,
    'category');
  return null;
end;
$$;
create trigger categories_catalog_purge after update on public.categories
  for each row
  when (old.name is distinct from new.name or old.slug is distinct from new.slug or old.description is distinct from new.description
        or old.image_url is distinct from new.image_url or old.icon is distinct from new.icon or old.parent_id is distinct from new.parent_id
        or old.sort_order is distinct from new.sort_order or old.is_active is distinct from new.is_active)
  execute function core.categories_catalog_purge();

-- The purge function takes what is due (up to p_limit, oldest first), each held for a minute meanwhile.
-- second: a path purged once, purged again now that the website's own copy has refreshed.
create or replace function public.catalog_purge_take(p_limit integer default 300)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  update public.catalog_purge_state set last_run_at = now() where id;
  with due as (
    select id from public.catalog_purges
     where status in ('waiting', 'settling') and next_try_at <= now()
     order by next_try_at, id
     limit greatest(1, least(coalesce(p_limit, 300), 1000))
     for update skip locked
  ), held as (
    update public.catalog_purges c set next_try_at = now() + interval '1 minute'
      from due where c.id = due.id
    returning c.id, c.path, c.status
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path, 'second', status = 'settling') order by id), '[]'::jsonb) into v from held;
  return v;
end;
$$;

-- What happened to those: sent (ok), failed (retried in 5 seconds), or no token configured.
create or replace function public.catalog_purge_report(p_ids bigint[], p_ok boolean, p_error text default null, p_token boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if not coalesce(p_token, false) then
    update public.catalog_purges set status = 'no_token', done_at = now(), last_error = null
     where id = any(p_ids) and status in ('waiting', 'settling');
    get diagnostics n = row_count;
    update public.catalog_purge_state set last_error = null where id;
    return n;
  end if;
  update public.catalog_purge_state
     set token_seen_at = now(),
         last_ok_at = case when p_ok then now() else last_ok_at end,
         last_error = case when p_ok then null else left(coalesce(p_error, 'failed'), 300) end
   where id;
  if p_ok then
    update public.catalog_purges
       set status = case when status = 'waiting' then 'settling' else 'done' end,
           purged_at = coalesce(purged_at, now()),
           done_at = case when status = 'settling' then now() end,
           next_try_at = now() + interval '70 seconds',
           last_error = null
     where id = any(p_ids) and status in ('waiting', 'settling');
  else
    update public.catalog_purges
       set attempts = attempts + 1, last_error = left(coalesce(p_error, 'failed'), 300), next_try_at = now() + interval '5 seconds'
     where id = any(p_ids) and status in ('waiting', 'settling');
  end if;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The Console's alert: purges still not sent after the setting's minutes, once a token has been seen.
create or replace function core.catalog_purge_alert_json()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'alert', st.token_seen_at is not null and exists (select 1 from public.catalog_purges c
                                                      where c.status = 'waiting' and c.queued_at < now() - make_interval(mins => s.purge_alert_minutes)),
    'waiting', (select count(*) from public.catalog_purges c where c.status = 'waiting'),
    'late', (select count(*) from public.catalog_purges c where c.status = 'waiting' and c.queued_at < now() - make_interval(mins => s.purge_alert_minutes)),
    'oldest_at', (select min(c.queued_at) from public.catalog_purges c where c.status = 'waiting'),
    'minutes', s.purge_alert_minutes,
    'token_seen_at', st.token_seen_at,
    'last_run_at', st.last_run_at,
    'last_ok_at', st.last_ok_at,
    'last_error', st.last_error,
    'done_week', (select count(*) from public.catalog_purges c where c.status = 'done' and c.done_at >= now() - interval '7 days'))
    from public.speed_settings s cross join public.catalog_purge_state st;
$$;

create or replace function public.catalog_purge_alert()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.catalog_purge_alert_json();
end;
$$;

-- Every minute: starts the purge function when something is due.
create or replace function public.run_catalog_purge()
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.catalog_purges where status in ('waiting', 'settling') and next_try_at <= now()) then
    perform core.kick_catalog_purge();
  end if;
end;
$$;

-- Weekly (Monday 03:17 India time): the week's slow-question list, and old rows cleared (timings after
-- 120 days, purges after 7 days; waiting purges after 2 days when no token was ever seen).
create or replace function public.run_speed_weekly()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  v := core.speed_take_slow_queries(null);
  delete from public.speed_samples where at < now() - interval '120 days';
  delete from public.speed_slow_query_runs where week < core.speed_week(now()) - 7 * 26;
  delete from public.catalog_purges where status in ('done', 'no_token') and coalesce(done_at, queued_at) < now() - interval '7 days';
  delete from public.catalog_purges c where c.status = 'waiting' and c.queued_at < now() - interval '2 days'
     and (select token_seen_at from public.catalog_purge_state) is null;
  return v;
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_speed_jobs()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-catalog-purge', '* * * * *', 'select public.run_catalog_purge()');
  perform cron.schedule('ration-speed-weekly', '47 21 * * 0', 'select public.run_speed_weekly()');  -- Monday 03:17 India time
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-catalog-purge', '* * * * *', 'select public.run_catalog_purge()');
    perform cron.schedule('ration-speed-weekly', '47 21 * * 0', 'select public.run_speed_weekly()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5. "Nothing changed" answers for the category lists
-- ---------------------------------------------------------------------------------------------
-- The category list a customer's app or website shows (store_categories for a store, the section's
-- default list without one; the same rows and rules as those) with its tag. Sent the tag of the list
-- it holds, the answer is one line, { changed: false, etag }, when the list is the same.
create or replace function public.categories_if_changed(p_store_id uuid default null, p_list text default null, p_etag text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
  v_tag text;
begin
  if p_list is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'slug', c.slug, 'image_url', c.image_url,
                                                 'sort_order', c.sort_order, 'icon', c.icon, 'description', c.description)), '[]'::jsonb)
      into v from public.default_list_categories(p_list) c;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'slug', c.slug, 'image_url', c.image_url,
                                                 'sort_order', c.sort_order, 'icon', c.icon, 'description', c.description)), '[]'::jsonb)
      into v from public.store_categories(p_store_id) c;
  end if;
  v_tag := md5(v::text);
  if p_etag is not null and p_etag = v_tag then
    return jsonb_build_object('changed', false, 'etag', v_tag);
  end if;
  return jsonb_build_object('changed', true, 'etag', v_tag, 'categories', v);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Reports > Speed
-- ---------------------------------------------------------------------------------------------
-- The slowest 5% (95th percentile, whole milliseconds) of a target's measurements in [p_from, p_to).
-- The app's Home and its second opening are the app's; the website's first page the website's; search,
-- add to cart and checkout to payment both; the server its edge functions' answers.
create or replace function core.speed_p95(p_key text, p_from timestamptz, p_to timestamptz, p_app text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_key = 'server' then
    (select jsonb_build_object('p95_ms', round(percentile_cont(0.95) within group (order by s.ms))::integer, 'samples', count(*))
       from public.speed_samples s where s.source = 'server' and s.at >= p_from and s.at < p_to)
  else
    (select jsonb_build_object('p95_ms', round(percentile_cont(0.95) within group (order by (e.payload->>'ms')::integer))::integer, 'samples', count(*))
       from public.analytics_events e
      where e.event = 'screen_timing' and e.created_at >= p_from and e.created_at < p_to
        and e.payload->>'screen' = core.speed_target_screen(p_key)
        and (p_app is null or e.app = p_app)
        and (p_key not in ('home', 'reopen') or e.app = 'app')
        and (p_key <> 'web_first_page' or e.app = 'web'))
  end;
$$;

create or replace function public.admin_speed_report(p_weeks integer default 8)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_weeks integer := greatest(2, least(coalesce(p_weeks, 8), 26));
  v_week date := core.speed_week(now());
  v_from timestamptz := v_week::timestamp at time zone 'Asia/Kolkata';
  v_to timestamptz := (v_week + 7)::timestamp at time zone 'Asia/Kolkata';
  v_settings public.speed_settings%rowtype;
  v_list date;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_settings from public.speed_settings;
  select max(week) into v_list from public.speed_slow_query_runs;
  return jsonb_build_object(
    'week', v_week,
    'targets', (select jsonb_agg(x.r order by x.n) from (
      select array_position(array['server', 'home', 'reopen', 'search', 'add_to_cart', 'checkout_to_payment', 'web_first_page'], t.key) as n,
             jsonb_build_object(
               'key', t.key, 'goal_ms', t.goal_ms,
               'p95_ms', (now_.v->>'p95_ms')::integer, 'samples', (now_.v->>'samples')::integer,
               'status', case when coalesce((now_.v->>'samples')::integer, 0) = 0 then null
                              when (now_.v->>'p95_ms')::integer <= t.goal_ms then 'green' else 'red' end,
               'app_p95_ms', case when t.key in ('search', 'add_to_cart', 'checkout_to_payment') then (core.speed_p95(t.key, v_from, v_to, 'app')->>'p95_ms')::integer end,
               'web_p95_ms', case when t.key in ('search', 'add_to_cart', 'checkout_to_payment') then (core.speed_p95(t.key, v_from, v_to, 'web')->>'p95_ms')::integer end,
               'trend', (select jsonb_agg(jsonb_build_object('week', w.week, 'p95_ms', (w.v->>'p95_ms')::integer, 'samples', (w.v->>'samples')::integer) order by w.week)
                           from (select (v_week - 7 * k) as week,
                                        core.speed_p95(t.key, (v_week - 7 * k)::timestamp at time zone 'Asia/Kolkata', (v_week - 7 * k + 7)::timestamp at time zone 'Asia/Kolkata') as v
                                   from generate_series(0, v_weeks - 1) k) w)) as r
        from public.speed_targets t
        cross join lateral (select core.speed_p95(t.key, v_from, v_to) as v) now_) x),
    'reports', (select jsonb_agg(jsonb_build_object(
                  'page', p.page,
                  'p95_ms', r.p95, 'samples', r.n,
                  'red', coalesce(r.p95 > v_settings.report_build_ms, false))
                  order by p.n)
                  from (values (1, 'morning'), (2, 'scorecard')) p(n, page)
                  cross join lateral (select round(percentile_cont(0.95) within group (order by s.ms))::integer as p95, count(*)::integer as n
                                        from public.speed_samples s
                                       where s.source = 'console' and s.name = p.page and s.at >= v_from and s.at < v_to) r),
    'report_build_ms', v_settings.report_build_ms,
    'slow_queries', jsonb_build_object(
      'week', v_list,
      'available', (select available from public.speed_slow_query_runs where week = v_list),
      'note', (select note from public.speed_slow_query_runs where week = v_list),
      'taken_at', (select taken_at from public.speed_slow_query_runs where week = v_list),
      'installed', exists (select 1 from pg_extension where extname = 'pg_stat_statements'),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', q.rank, 'query', q.query, 'calls', q.calls, 'mean_ms', q.mean_ms, 'total_ms', q.total_ms, 'rows', q.rows) order by q.rank)
                          from public.speed_slow_queries q where q.week = v_list), '[]'::jsonb)),
    'purge', core.catalog_purge_alert_json());
end;
$$;

-- Admins can take the slow list now (Reports > Speed, "Take the list now"): for the week so far.
create or replace function public.admin_speed_take_slow_queries()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.speed_take_slow_queries(core.speed_week(now()));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing callable without a login unless granted on purpose)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.speed_target_screen(text), core.speed_settings_json(), core.speed_timing_payload(jsonb), core.speed_week(timestamptz),
  core.speed_take_slow_queries(date), core.category_purge_paths(uuid[]), core.kick_catalog_purge(), core.catalog_purge_queue(text[], text),
  core.products_catalog_purge(), core.categories_catalog_purge(), core.catalog_purge_alert_json(), core.speed_p95(text, timestamptz, timestamptz, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_speed_settings(), public.admin_speed_set_target(text, integer), public.admin_speed_set(integer, integer),
  public.speed_log_console(text, integer), public.catalog_purge_alert(), public.admin_speed_report(integer), public.admin_speed_take_slow_queries()
  from public, anon;
grant execute on function public.admin_speed_settings(), public.admin_speed_set_target(text, integer), public.admin_speed_set(integer, integer),
  public.speed_log_console(text, integer), public.catalog_purge_alert(), public.admin_speed_report(integer), public.admin_speed_take_slow_queries()
  to authenticated, service_role;
-- The edge functions (the service key) only.
revoke execute on function public.speed_log_server(text, integer, integer), public.catalog_purge_take(integer),
  public.catalog_purge_report(bigint[], boolean, text, boolean), public.run_catalog_purge(), public.run_speed_weekly(), public.schedule_speed_jobs()
  from public, anon, authenticated;
grant execute on function public.speed_log_server(text, integer, integer), public.catalog_purge_take(integer),
  public.catalog_purge_report(bigint[], boolean, text, boolean)
  to service_role;
-- The category lists, for everyone (the same lists store_categories and default_list_categories give).
revoke execute on function public.categories_if_changed(uuid, text, text) from public;
grant execute on function public.categories_if_changed(uuid, text, text) to anon, authenticated, service_role;
-- The AI service's role (0040) runs none of these.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.speed_log_server(text, integer, integer), public.catalog_purge_take(integer),
             public.catalog_purge_report(bigint[], boolean, text, boolean), public.speed_log_console(text, integer),
             public.admin_speed_set_target(text, integer), public.admin_speed_set(integer, integer) from ai_service';
  end if;
end $$;
