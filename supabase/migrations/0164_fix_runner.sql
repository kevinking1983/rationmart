-- 0164: the runner build's database part (scheduled bug fixes, 5 Dec 2026; docs/TODO.md R63, P4).
--
-- 1. R63: a nightly backup that fails warned nobody on the PC (production there expects no copy) and,
--    on the cloud server, only after the copy warning's 3 days. The Console now also warns when the
--    newest backup made is older than a setting the owner controls (Settings > Cloud server: "Warn
--    when no backup was made for (hours)", 36 by default, 0 = off), on every system that records its
--    backups (the runner does it with every backup, 0115). Not AI: a fixed rule.
-- 2. P4: the timed jobs' run history (cron.job_run_details) was never cleared, about 10,000 rows a
--    day. A nightly job deletes the rows older than 14 days.
-- 3. Three timed jobs were scheduled only by their migrations, so a database whose pg_cron came later
--    (or lost its jobs) never ran them: the two-day plan (0068), the morning jobs (0144) and the B2B
--    jobs (0151). public.schedule_delivery_jobs() schedules them; the runner calls it with the others
--    at every start (scripts/system/stack.mjs).
--
-- Changed: public.server_settings (new column backup_made_warn_hours).
-- Replaced (latest definition in brackets): core.backup_copy_state (0115), public.admin_server_status
-- (0115), public.admin_server_settings_set (0115).
-- New: public.purge_cron_history, public.schedule_cron_history_job, public.schedule_delivery_jobs.
-- As in 0062: nothing here is callable without a login; the job functions are the database's own.

-- ---------------------------------------------------------------------------------------------
-- 1. R63: warn when no backup was made for too long
-- ---------------------------------------------------------------------------------------------
alter table public.server_settings
  add column if not exists backup_made_warn_hours integer not null default 36
    check (backup_made_warn_hours = 0 or backup_made_warn_hours between 25 and 168);

-- Where the backups and the copies to the owner's PC stand (as 0115), and now also whether the newest
-- backup made is older than the hours setting ('made_warn'; none recorded yet: no warning).
create or replace function core.backup_copy_state()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select backup_copy_warn_days as days, backup_made_warn_hours as hours from public.server_settings where id),
  made as (select name, made_at from public.backup_runs order by made_at desc, name desc limit 1),
  copied as (select name, made_at, copied_at, copied_to from public.backup_runs where copied_at is not null order by copied_at desc limit 1),
  waiting as (select min(made_at) as since from public.backup_runs where expect_copy)
  select jsonb_build_object(
    'warn_days', coalesce((select days from s), 3),
    'expects_copies', (select since is not null from waiting),
    'last_made_name', (select name from made),
    'last_made_at', (select made_at from made),
    'last_copied_name', (select name from copied),
    'last_copied_made_at', (select made_at from copied),
    'last_copied_at', (select copied_at from copied),
    'copied_to', (select copied_to from copied),
    'warn', coalesce((select w.since < now() - make_interval(days => coalesce((select days from s), 3))
                        and coalesce((select copied_at from copied), '-infinity'::timestamptz) < now() - make_interval(days => coalesce((select days from s), 3))
                        from waiting w), false),
    'made_warn_hours', coalesce((select hours from s), 36),
    'made_warn', coalesce((select coalesce((select hours from s), 36) > 0
                                  and m.made_at < now() - make_interval(hours => coalesce((select hours from s), 36))
                             from made m), false));
$$;
revoke execute on function core.backup_copy_state() from public, anon, authenticated, service_role;

-- Settings > Cloud server (as 0115, with the new setting).
create or replace function public.admin_server_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.server_settings%rowtype;
  st public.server_status%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.server_settings where id;
  select * into st from public.server_status where id;
  return jsonb_build_object(
    'settings', jsonb_build_object('laptop_ai_rule', s.laptop_ai_rule, 'laptop_ai_features', to_jsonb(s.laptop_ai_features),
                                   'backup_copy_warn_days', s.backup_copy_warn_days, 'backup_made_warn_hours', s.backup_made_warn_hours),
    'laptop_ai', jsonb_build_object('checked', st.local_ai_checked_at is not null, 'up', st.local_ai_up,
                                    'checked_at', st.local_ai_checked_at, 'changed_at', st.local_ai_changed_at,
                                    'other_providers', to_jsonb(st.other_ai_providers),
                                    'hidden', coalesce((select jsonb_agg(f.key order by f.key) from public.ai_features f
                                                         where core.ai_waits_for_laptop(f.key, f.route)), '[]'::jsonb)),
    -- The features the rule can list: the ones customers see in the website and the apps.
    'customer_features', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'mode', f.mode, 'route', to_jsonb(f.route)) order by f.name)
                                     from public.ai_features f
                                    where f.key in ('voice_order', 'list_to_cart', 'smart_search', 'photo_search', 'photo_reading', 'lens_search')), '[]'::jsonb),
    'backups', core.backup_copy_state());
end;
$$;

create or replace function public.admin_server_settings_set(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_features text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('laptop_ai_rule', 'laptop_ai_features', 'backup_copy_warn_days', 'backup_made_warn_hours'))
     or (p_patch ? 'laptop_ai_rule' and jsonb_typeof(p_patch->'laptop_ai_rule') <> 'boolean')
     or (p_patch ? 'laptop_ai_features' and jsonb_typeof(p_patch->'laptop_ai_features') <> 'array')
     or (p_patch ? 'backup_copy_warn_days' and (jsonb_typeof(p_patch->'backup_copy_warn_days') <> 'number'
                                                or (p_patch->>'backup_copy_warn_days')::numeric not between 1 and 30
                                                or (p_patch->>'backup_copy_warn_days')::numeric <> trunc((p_patch->>'backup_copy_warn_days')::numeric)))
     or (p_patch ? 'backup_made_warn_hours' and (jsonb_typeof(p_patch->'backup_made_warn_hours') <> 'number'
                                                 or not ((p_patch->>'backup_made_warn_hours')::numeric = 0
                                                         or (p_patch->>'backup_made_warn_hours')::numeric between 25 and 168)
                                                 or (p_patch->>'backup_made_warn_hours')::numeric <> trunc((p_patch->>'backup_made_warn_hours')::numeric))) then
    raise exception 'BAD_SETTING' using errcode = 'P0001';
  end if;
  if p_patch ? 'laptop_ai_features' then
    select coalesce(array_agg(distinct x order by x), '{}') into v_features from jsonb_array_elements_text(p_patch->'laptop_ai_features') x;
    if exists (select 1 from unnest(v_features) x where not exists (select 1 from public.ai_features f where f.key = x)) then
      raise exception 'BAD_SETTING' using errcode = 'P0001';
    end if;
  end if;
  update public.server_settings
     set laptop_ai_rule = coalesce((p_patch->>'laptop_ai_rule')::boolean, laptop_ai_rule),
         laptop_ai_features = coalesce(v_features, laptop_ai_features),
         backup_copy_warn_days = coalesce((p_patch->>'backup_copy_warn_days')::integer, backup_copy_warn_days),
         backup_made_warn_hours = coalesce((p_patch->>'backup_made_warn_hours')::integer, backup_made_warn_hours),
         updated_by = auth.uid(), updated_at = now()
   where id;
  return public.admin_server_status();
end;
$$;

revoke execute on function public.admin_server_status(), public.admin_server_settings_set(jsonb) from public, anon;
grant execute on function public.admin_server_status(), public.admin_server_settings_set(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. P4: the timed jobs' run history, 14 days kept
-- ---------------------------------------------------------------------------------------------
-- Deletes the run history older than p_days (14 by default; at least 1). Returns how many rows went.
-- Nothing to do where pg_cron is not installed (CI's database).
create or replace function public.purge_cron_history(p_days integer default 14)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_n bigint := 0;
begin
  if to_regclass('cron.job_run_details') is null then
    return 0;
  end if;
  execute 'delete from cron.job_run_details where coalesce(end_time, start_time) < now() - make_interval(days => $1)'
    using greatest(coalesce(p_days, 14), 1);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_cron_history_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-cron-history', '41 21 * * *', 'select public.purge_cron_history(14)');  -- 03:11 India time
  return 'scheduled';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The three jobs scheduled only by their migrations, now at every start too
-- ---------------------------------------------------------------------------------------------
-- The same names and timetables as 0068, 0144 and 0151 (scheduling again replaces a job of the same name).
create or replace function public.schedule_delivery_jobs()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-two-day-plan', '*/10 * * * *', 'select public.run_two_day_jobs()');
  perform cron.schedule('ration-morning-jobs', '*/5 * * * *', 'select public.run_morning_jobs()');
  perform cron.schedule('ration-b2b-jobs', '*/5 * * * *', 'select public.run_b2b_jobs()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform public.schedule_cron_history_job();
  end if;
end $$;

revoke execute on function public.purge_cron_history(integer), public.schedule_cron_history_job(), public.schedule_delivery_jobs()
  from public, anon, authenticated, service_role;
