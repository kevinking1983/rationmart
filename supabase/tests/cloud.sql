-- Runs after smoke.sql (0115). Production on the cloud server:
-- A. The laptop rule: the customers' AI buttons of the listed features read 'off' after two failed
--    checks of the owner's laptop in a row (one is not enough), and show again at the first answer;
--    a card whose route also has a provider set up elsewhere stays; the rule switched off hides
--    nothing; features not listed are never hidden.
-- B. Backups copied to the owner's PC: the warning after the warning days without a copy, only for
--    backups that wait for a copy (made on the Linux server); a finished copy clears it.
-- C. The settings: admins only, checked values, logged as 'cloud_server'; the runner's functions are
--    not callable from the apps.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  m jsonb;
  s jsonb;
begin
  if v_admin is null or v_customer is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  update public.ai_features set mode = 'on', route = '{local}' where key in ('smart_search', 'voice_order', 'lens_search');
  update public.ai_features set mode = 'on', route = '{local,gemini}' where key = 'list_to_cart';

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_customer, 'role', 'authenticated', 'aal', 'aal1')::text, true);

  -- A. Never checked (the laptop itself, the test system): nothing hidden.
  m := public.ai_feature_modes_for_me();
  if m->>'smart_search' <> 'on' or m->>'voice_order' <> 'on' or m->>'list_to_cart' <> 'on' then
    raise exception 'before any check nothing should be hidden: %', m;
  end if;

  -- One failed check: still shown (a Wi-Fi blip).
  if not core.server_local_ai(false, '{}') then raise exception 'one failed check should not count as down'; end if;
  m := public.ai_feature_modes_for_me();
  if m->>'smart_search' <> 'on' then raise exception 'hidden after one failed check: %', m; end if;

  -- Two in a row: the listed local-only features hide; Lens (not listed) stays.
  if core.server_local_ai(false, '{}') then raise exception 'two failed checks should count as down'; end if;
  m := public.ai_feature_modes_for_me();
  if m->>'smart_search' <> 'off' or m->>'voice_order' <> 'off' or m->>'list_to_cart' <> 'off' then
    raise exception 'the listed features should hide while the laptop does not answer: %', m;
  end if;
  if m->>'lens_search' <> 'on' then raise exception 'a feature the rule does not list must stay: %', m; end if;
  -- The plain switches are unchanged (nothing was switched off; the rule only hides).
  if public.ai_feature_modes()->>'smart_search' <> 'on' then raise exception 'the rule must not change the switches'; end if;

  -- A Gemini key set up on the server: a card that routes to Gemini too still works.
  perform core.server_local_ai(false, '{gemini,ollama}');
  m := public.ai_feature_modes_for_me();
  if m->>'list_to_cart' <> 'on' or m->>'smart_search' <> 'off' then
    raise exception 'a card with another provider set up should stay: %', m;
  end if;
  if (select other_ai_providers from public.server_status) <> '{gemini}' then
    raise exception 'only known providers are kept: %', (select other_ai_providers from public.server_status);
  end if;

  -- The rule switched off: nothing hidden.
  update public.server_settings set laptop_ai_rule = false;
  if public.ai_feature_modes_for_me()->>'smart_search' <> 'on' then raise exception 'the rule off should hide nothing'; end if;
  update public.server_settings set laptop_ai_rule = true;

  -- The laptop answers again: everything shows at the first answer.
  if not core.server_local_ai(true, '{}') then raise exception 'an answer should count as up'; end if;
  m := public.ai_feature_modes_for_me();
  if m->>'smart_search' <> 'on' or m->>'voice_order' <> 'on' or m->>'list_to_cart' <> 'on' then
    raise exception 'the features should show again: %', m;
  end if;
  if (select local_ai_fails from public.server_status) <> 0 or (select local_ai_changed_at from public.server_status) is null then
    raise exception 'status not kept right: %', (select to_jsonb(x) from public.server_status x);
  end if;

  -- A visitor still reads everything off (as 0100).
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if exists (select 1 from jsonb_each_text(public.ai_feature_modes_for_me()) e where e.value <> 'off') then
    raise exception 'a visitor sees a feature as usable';
  end if;
end $$;

-- B. Backups copied to the owner's PC
do $$
declare
  st jsonb;
begin
  delete from public.backup_runs;
  -- Backups made on the laptop (no copy expected): never a warning.
  insert into public.backup_runs (name, made_at, expect_copy) values ('ration-prod-2026-11-01T22-00-00', now() - interval '10 days', false);
  st := core.backup_copy_state();
  if (st->>'warn')::boolean or (st->>'expects_copies')::boolean then raise exception 'laptop backups should not warn: %', st; end if;

  -- The server made backups for 5 days and none was copied: warn (3 days).
  perform core.backup_made('ration-prod-2026-11-20T22-00-00', 1000, true);
  update public.backup_runs set made_at = now() - interval '5 days' where name = 'ration-prod-2026-11-20T22-00-00';
  perform core.backup_made('ration-prod-2026-11-24T22-00-00', 2000, true);
  st := core.backup_copy_state();
  if not (st->>'warn')::boolean or st->>'last_made_name' <> 'ration-prod-2026-11-24T22-00-00' or st->>'last_copied_name' is not null then
    raise exception 'five days without a copy should warn: %', st;
  end if;

  -- The PC copied the newest: no warning; the first copy time is kept on a second report.
  perform core.backup_copied('ration-prod-2026-11-24T22-00-00', 'OWNER-PC');
  st := core.backup_copy_state();
  if (st->>'warn')::boolean or st->>'last_copied_name' <> 'ration-prod-2026-11-24T22-00-00' or st->>'copied_to' <> 'OWNER-PC' then
    raise exception 'a copy should clear the warning: %', st;
  end if;
  update public.backup_runs set copied_at = now() - interval '4 days' where name = 'ration-prod-2026-11-24T22-00-00';
  st := core.backup_copy_state();
  if not (st->>'warn')::boolean then raise exception 'the last copy 4 days ago should warn: %', st; end if;
  update public.server_settings set backup_copy_warn_days = 7;
  if (core.backup_copy_state()->>'warn')::boolean then raise exception 'warning days should follow the setting'; end if;
  update public.server_settings set backup_copy_warn_days = 3;

  -- A copy of a backup made before 0115 (no row yet) is recorded; a made backup keeps its copy.
  perform core.backup_copied('ration-prod-2026-11-25T22-00-00', null);
  if not exists (select 1 from public.backup_runs where name = 'ration-prod-2026-11-25T22-00-00' and copied_at is not null) then
    raise exception 'an unknown backup copy should be recorded';
  end if;
  perform core.backup_made('ration-prod-2026-11-25T22-00-00', 5, true);
  if (select copied_at from public.backup_runs where name = 'ration-prod-2026-11-25T22-00-00') is null then
    raise exception 'recording a backup again must keep its copy';
  end if;
  begin
    perform core.backup_made('../etc/passwd', 1, true);
    raise exception 'a bad name should be refused';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
end $$;

-- C. The settings and who may call what
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  s jsonb;
  v_logged integer;
begin
  -- The runner's functions are not callable from the apps.
  if has_function_privilege('anon', 'core.server_local_ai(boolean, text[])', 'execute')
     or has_function_privilege('authenticated', 'core.backup_copied(text, text)', 'execute')
     or has_function_privilege('authenticated', 'core.backup_made(text, bigint, boolean)', 'execute')
     or has_function_privilege('service_role', 'core.server_local_ai(boolean, text[])', 'execute')
     or has_function_privilege('anon', 'public.admin_server_status()', 'execute')
     or has_function_privilege('anon', 'public.admin_server_settings_set(jsonb)', 'execute') then
    raise exception 'runner or admin functions open to the apps';
  end if;
  if has_table_privilege('anon', 'public.backup_runs', 'select') or has_table_privilege('authenticated', 'public.server_status', 'select')
     or has_table_privilege('authenticated', 'public.server_settings', 'update') then
    raise exception 'cloud server tables open to the apps';
  end if;

  -- A customer is refused.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_customer, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin
    perform public.admin_server_status();
    raise exception 'a customer read the server status';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- An admin reads and changes it.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- riders build (0163, R22): an admin works after the second step.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if to_regclass('auth.mfa_factors') is not null then delete from auth.mfa_factors where user_id = v_admin; end if;
  s := public.admin_server_status();
  if not (s->'settings'->>'laptop_ai_rule')::boolean or (s->'settings'->>'backup_copy_warn_days')::integer <> 3
     or jsonb_array_length(s->'customer_features') < 4 or s->'backups' is null or s->'laptop_ai'->>'up' is null then
    raise exception 'server status wrong: %', s;
  end if;
  select count(*) into v_logged from public.admin_settings_log where setting = 'cloud_server';
  s := public.admin_server_settings_set('{"backup_copy_warn_days": 5, "laptop_ai_features": ["voice_order", "smart_search", "voice_order"]}');
  if (s->'settings'->>'backup_copy_warn_days')::integer <> 5 or s->'settings'->'laptop_ai_features' <> '["smart_search", "voice_order"]'::jsonb then
    raise exception 'settings not saved: %', s;
  end if;
  if (select count(*) from public.admin_settings_log where setting = 'cloud_server' and admin_id = v_admin) <= 0
     or (select count(*) from public.admin_settings_log where setting = 'cloud_server') <> v_logged + 1 then
    raise exception 'the change should be logged once under the admin';
  end if;
  begin
    perform public.admin_server_settings_set('{"backup_copy_warn_days": 0}');
    raise exception 'warning days 0 should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
  begin
    perform public.admin_server_settings_set('{"laptop_ai_features": ["no_such_feature"]}');
    raise exception 'an unknown feature should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
  begin
    perform public.admin_server_settings_set('{"laptop_ai_rule": "yes"}');
    raise exception 'a non-boolean switch should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
  begin
    perform public.admin_server_settings_set('{"something_else": true}');
    raise exception 'an unknown setting should be refused';
  exception when others then
    if sqlerrm <> 'BAD_SETTING' then raise; end if;
  end;
end $$;

rollback;
