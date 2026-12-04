-- Runs after the other tests (runner build, 0164). Everything here is rolled back.
-- A. R63: a nightly backup that fails warns in the Console (newest backup older than the hours
--    setting), on a computer that expects no copy too; 0 switches it off; the setting is checked and logged.
-- B. P4: the timed jobs' run history older than 14 days is deleted (a stand-in for pg_cron's table:
--    CI's database has no pg_cron), and the three jobs once scheduled only by their migrations are
--    scheduled by a function the runner calls at every start.
-- C. Nothing new is callable without a login, nor by the apps.
\set ON_ERROR_STOP on
begin;

-- A.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  st jsonb;
  s jsonb;
begin
  if v_admin is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  delete from public.backup_runs;
  -- None recorded yet (a new system): no warning.
  st := core.backup_copy_state();
  if (st->>'made_warn')::boolean or (st->>'made_warn_hours')::integer <> 36 then raise exception 'no backup yet should not warn: %', st; end if;

  -- On the PC (no copy expected): last night's backup made, then none for two days.
  perform core.backup_made('ration-prod-2026-12-01T22-00-00', 1000, false);
  st := core.backup_copy_state();
  if (st->>'made_warn')::boolean or (st->>'warn')::boolean then raise exception 'a fresh backup should not warn: %', st; end if;
  update public.backup_runs set made_at = now() - interval '40 hours';
  st := core.backup_copy_state();
  if not (st->>'made_warn')::boolean then raise exception 'no backup for 40 hours should warn: %', st; end if;
  if (st->>'warn')::boolean then raise exception 'the copy warning is for the PC copies only: %', st; end if;

  -- The setting: longer, or off.
  update public.server_settings set backup_made_warn_hours = 48;
  if (core.backup_copy_state()->>'made_warn')::boolean then raise exception 'warning hours should follow the setting'; end if;
  update public.server_settings set backup_made_warn_hours = 0;
  if (core.backup_copy_state()->>'made_warn')::boolean then raise exception '0 should switch the warning off'; end if;
  update public.server_settings set backup_made_warn_hours = 36;

  -- A new backup clears it.
  perform core.backup_made('ration-prod-2026-12-03T22-00-00', 1000, false);
  if (core.backup_copy_state()->>'made_warn')::boolean then raise exception 'a new backup should clear the warning'; end if;

  -- Console > Settings > Cloud server: the admin sets it, the change is logged, bad values refused.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  s := public.admin_server_settings_set('{"backup_made_warn_hours": 30}');
  if (s->'settings'->>'backup_made_warn_hours')::integer <> 30 or (s->'backups'->>'made_warn_hours')::integer <> 30 then
    raise exception 'the hours setting should be saved and shown: %', s;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'cloud_server' and after ? 'backup_made_warn_hours' and admin_id = v_admin) then
    raise exception 'the change should be in the settings log';
  end if;
  begin
    perform public.admin_server_settings_set('{"backup_made_warn_hours": 12}');
    raise exception 'fewer than 25 hours (a nightly backup) should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
  begin
    perform public.admin_server_settings_set('{"backup_made_warn_hours": 30.5}');
    raise exception 'a part hour should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
  if (public.admin_server_settings_set('{"backup_made_warn_hours": 0}')->'settings'->>'backup_made_warn_hours')::integer <> 0 then
    raise exception '0 (off) should be accepted';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- B.
create schema if not exists cron;
create table if not exists cron.job_run_details (runid bigint primary key, start_time timestamptz, end_time timestamptz);
create table if not exists runner_test_scheduled (name text, schedule text, command text);
create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into public.runner_test_scheduled values (p_name, p_schedule, p_command) returning 1::bigint;
$$;
do $$
declare
  v_n bigint;
  v_said text;
begin
  insert into cron.job_run_details values (1, now() - interval '20 days', now() - interval '20 days'),
                                          (2, now() - interval '15 days', null),
                                          (3, now() - interval '13 days', now() - interval '13 days'),
                                          (4, now() - interval '1 hour', now() - interval '1 hour');
  v_n := public.purge_cron_history(14);
  if v_n <> 2 or (select array_agg(runid order by runid) from cron.job_run_details) <> array[3, 4]::bigint[] then
    raise exception 'run history older than 14 days should go, the rest stay (% deleted)', v_n;
  end if;
  -- Scheduled first, then looked for (the two in one condition may run in either order).
  v_said := public.schedule_cron_history_job();
  if v_said <> 'scheduled'
     or not exists (select 1 from runner_test_scheduled where name = 'ration-cron-history' and command = 'select public.purge_cron_history(14)') then
    raise exception 'the nightly clean-up should be scheduled';
  end if;
  perform public.schedule_delivery_jobs();
  if (select array_agg(name || ' ' || schedule || ' ' || command order by name) from runner_test_scheduled where name <> 'ration-cron-history')
     <> array['ration-b2b-jobs */5 * * * * select public.run_b2b_jobs()',
              'ration-morning-jobs */5 * * * * select public.run_morning_jobs()',
              'ration-two-day-plan */10 * * * * select public.run_two_day_jobs()'] then
    raise exception 'the three jobs should be scheduled as their migrations did: %', (select array_agg(name) from runner_test_scheduled);
  end if;
end $$;

-- C.
do $$
begin
  if has_function_privilege('anon', 'public.purge_cron_history(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.purge_cron_history(integer)', 'execute')
     or has_function_privilege('service_role', 'public.purge_cron_history(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.schedule_cron_history_job()', 'execute')
     or has_function_privilege('authenticated', 'public.schedule_delivery_jobs()', 'execute')
     or has_function_privilege('anon', 'public.schedule_delivery_jobs()', 'execute')
     or has_function_privilege('authenticated', 'core.backup_copy_state()', 'execute')
     or has_function_privilege('anon', 'public.admin_server_settings_set(jsonb)', 'execute') then
    raise exception 'runner functions open to the apps';
  end if;
end $$;

rollback;
