-- Runs after the other tests (0091). The AI programme's foundation, everything rolled back:
-- A. The analytics views: every one readable by the snapshot's role, none with personal columns, nobody
--    else can read them, and the role reads nothing but them and writes nothing (read-only by default,
--    with statement and idle limits, two connections, no login until the owner gives it one).
-- B. The service scorecard (admin_ai_scorecard): the same definitions as ai/service/scorecard.py; admins only.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_view record;
  v_n bigint;
  v_settings text[];
  v_bad text;
  v_ok boolean;
  r record;
  v_t timestamptz := now() - interval '2 hours';
begin
  if v_admin is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- ------------------------------------------------------------------ A. Analytics views and role
  if (select count(*) from information_schema.views where table_schema = 'analytics') < 28 then
    raise exception 'analytics views missing: %', (select count(*) from information_schema.views where table_schema = 'analytics');
  end if;
  select string_agg(table_name || '.' || column_name, ', ') into v_bad
    from information_schema.columns
   where table_schema = 'analytics'
     and column_name in ('phone', 'full_name', 'email', 'address', 'address_snapshot', 'line1', 'line2', 'landmark', 'recipient_name', 'recipient_phone',
                         'customer_note', 'note', 'notes', 'decision_note', 'input_summary', 'final_output', 'error', 'contact_phone', 'contact_name',
                         'payload', 'raw', 'body', 'rating_note', 'business_snapshot', 'gstin');
  if v_bad is not null then raise exception 'personal columns in the analytics views: %', v_bad; end if;

  if (select rolcanlogin from pg_roles where rolname = 'ration_analytics') then
    raise exception 'ration_analytics must start without login (the owner switches it on with a password)';
  end if;
  if (select rolconnlimit from pg_roles where rolname = 'ration_analytics') <> 2 then raise exception 'two connections at most'; end if;
  select s.setconfig into v_settings from pg_db_role_setting s join pg_roles ro on ro.oid = s.setrole where ro.rolname = 'ration_analytics' and s.setdatabase = 0;
  if not ('default_transaction_read_only=on' = any(v_settings)) or not exists (select 1 from unnest(v_settings) x where x like 'statement_timeout=%')
     or not exists (select 1 from unnest(v_settings) x where x like 'idle_in_transaction_session_timeout=%') then
    raise exception 'ration_analytics settings: %', v_settings;
  end if;

  execute 'set local role ration_analytics';
  for v_view in select table_name from information_schema.views where table_schema = 'analytics' loop
    execute format('select count(*) from analytics.%I', v_view.table_name) into v_n;
  end loop;
  if analytics.active_queries() is null then raise exception 'active_queries should answer for the database owner'; end if;
  -- Nothing but the views.
  begin
    perform 1 from public.orders limit 1;
    raise exception 'the analytics role read public.orders';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.profiles limit 1;
    raise exception 'the analytics role read public.profiles';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_ai_scorecard(30);
    raise exception 'the analytics role ran an admin function';
  exception when insufficient_privilege then null;
  end;
  -- And writes nothing, even through a simple (updatable) view.
  begin
    update analytics.stores set name = name where false;
    raise exception 'the analytics role could update through a view';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into analytics.order_ratings (order_id, user_id, rating) values (gen_random_uuid(), gen_random_uuid(), 5);
    raise exception 'the analytics role could insert through a view';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Nobody else reads the views (they are not in the API's schema either).
  foreach v_bad in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
    execute format('set local role %I', v_bad);
    begin
      perform 1 from analytics.orders limit 1;
      raise exception '% read analytics.orders', v_bad;
    exception when insufficient_privilege then null;
    end;
    execute 'reset role';
  end loop;

  -- The views follow the live tables (an order's PIN code only, B2B as a flag).
  select (select count(*) from public.orders) = (select count(*) from analytics.orders),
         (select count(*) from public.order_items) = (select count(*) from analytics.order_items),
         (select count(*) from public.profiles where role = 'customer') = (select count(*) from analytics.customers)
    into v_ok;
  if not v_ok then raise exception 'analytics views do not show every row'; end if;

  -- ------------------------------------------------------------------ B. The service scorecard
  delete from public.ai_recommendations where feature in ('voice_order', 'support_triage');
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, output, status, provider, latency_ms, created_at, decided_by, decided_at, decision_note) values
    ('voice_order', 'cart', 'a', v_user, '{}', 'accepted', 'local', 100, v_t, v_user, v_t + interval '2 minutes', null),
    ('voice_order', 'cart', 'b', v_user, '{}', 'edited', 'local', 300, v_t, v_user, v_t + interval '4 minutes', null),
    ('voice_order', 'cart', 'c', v_user, '{}', 'rejected', 'local', 200, v_t, v_user, v_t + interval '6 minutes', 'wrong item'),
    ('voice_order', 'cart', 'd', v_user, '{}', 'failed', 'local', null, v_t, null, null, null),
    ('support_triage', 'ticket', 'e', v_admin, '{}', 'pending', 'local', 900, v_t, null, null, null),
    ('support_triage', 'ticket', 'f', v_admin, '{}', 'rejected', 'local', 1100, now() - interval '40 days', v_admin, now() - interval '40 days', 'old');

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select * into r from public.admin_ai_scorecard(30) s where s.feature = 'voice_order';
  if r.name <> 'Voice ordering' or r.suggestions <> 4 or r.task_completion <> 0.75 or r.decided <> 0.75 or r.acceptance <> 0.6667
     or r.accepted_unchanged <> 0.3333 or r.ai_ms_median <> 200 or r.decide_min_median <> 4 or r.complaints_per_100 <> 25 then
    raise exception 'scorecard (voice_order): %', to_jsonb(r);
  end if;
  -- Outside the period: the 40-day-old triage suggestion is not counted; nothing decided yet: no acceptance.
  select * into r from public.admin_ai_scorecard(30) s where s.feature = 'support_triage';
  if r.suggestions <> 1 or r.decided <> 0 or r.acceptance is not null or r.decide_min_median is not null or r.complaints_per_100 <> 0 then
    raise exception 'scorecard (support_triage): %', to_jsonb(r);
  end if;
  if (select suggestions from public.admin_ai_scorecard(60) s where s.feature = 'support_triage') <> 2 then
    raise exception 'scorecard period';
  end if;

  -- Admins only; nobody without a login.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_ai_scorecard(30);
    raise exception 'a customer read the scorecard';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_ai_scorecard(integer)', 'execute') then
    raise exception 'anon may run admin_ai_scorecard';
  end if;
  raise notice 'aia: analytics views and role, service scorecard ok';
end;
$$;
rollback;
