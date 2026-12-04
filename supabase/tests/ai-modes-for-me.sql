-- Runs after smoke.sql (0100). public.ai_feature_modes_for_me(): each AI feature's mode as THIS caller
-- can use it, the same check as ai_begin_checks: a visitor reads everything off, a customer reads
-- "admins only" as off, and an admin reads it as admins only only once the server counts them as an
-- admin (after the two-step login when they have an authenticator). ai_feature_modes() is unchanged.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  m jsonb;
begin
  if v_admin is null or v_customer is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  update public.ai_features set mode = 'on' where key = 'smart_search';
  update public.ai_features set mode = 'admins_only' where key = 'voice_order';
  update public.ai_features set mode = 'off' where key = 'list_to_cart';

  -- Open to visitors and logged-in callers alike.
  if not has_function_privilege('anon', 'public.ai_feature_modes_for_me()', 'execute')
     or not has_function_privilege('authenticated', 'public.ai_feature_modes_for_me()', 'execute') then
    raise exception 'ai_feature_modes_for_me must be callable by anon and authenticated';
  end if;

  -- The plain switches are as they were, for anything else that reads them.
  m := public.ai_feature_modes();
  if m->>'voice_order' <> 'admins_only' or m->>'smart_search' <> 'on' or m->>'list_to_cart' <> 'off' then
    raise exception 'ai_feature_modes changed: %', m;
  end if;

  -- A visitor (the app key, no login): nothing works without a login, so everything is off.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  m := public.ai_feature_modes_for_me();
  if exists (select 1 from jsonb_each_text(m) e where e.value <> 'off') then
    raise exception 'a visitor sees a feature as usable: %', m;
  end if;
  if not (m ? 'smart_search') then raise exception 'every feature should be listed: %', m; end if;

  -- A customer: On is on, admins only is off.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_customer, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  m := public.ai_feature_modes_for_me();
  if m->>'smart_search' <> 'on' or m->>'voice_order' <> 'off' or m->>'list_to_cart' <> 'off' then
    raise exception 'customer modes wrong: %', m;
  end if;

  -- An admin without an authenticator: riders build (0163, R22): no admin before the second step either,
  -- so admins only reads as off (as with an authenticator, below).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if to_regclass('auth.mfa_factors') is null then
    -- The CI database has no Auth: a stand-in for its factors table (as store-control.sql).
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, friendly_name text,
                                   factor_type text not null default 'totp', status text not null, created_at timestamptz not null default now());
  end if;
  delete from auth.mfa_factors where user_id = v_admin;
  m := public.ai_feature_modes_for_me();
  if m->>'voice_order' <> 'off' or m->>'smart_search' <> 'on' then
    raise exception 'admin (no authenticator) modes wrong: %', m;
  end if;

  -- The bug: an admin with an authenticator, logged in by phone only (no second step, as in the
  -- customer app). The server does not count them as an admin, so the card must not show.
  insert into auth.mfa_factors (user_id, status) values (v_admin, 'verified');
  if public.is_admin() then raise exception 'test setup: a first-step admin should not be an admin'; end if;
  m := public.ai_feature_modes_for_me();
  if m->>'voice_order' <> 'off' or m->>'smart_search' <> 'on' then
    raise exception 'admin before the second step should read admins only as off: %', m;
  end if;
  -- The agreement this fixes: whatever reads usable here is not refused as switched off.
  begin
    perform public.ai_begin_checks('voice_order');
    raise exception 'ai_begin_checks should refuse voice_order before the second step';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;

  -- After the second step: admins only again.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  m := public.ai_feature_modes_for_me();
  if m->>'voice_order' <> 'admins_only' then
    raise exception 'admin after the second step should read admins only: %', m;
  end if;
end;
$$;
rollback;
\echo ok ai-modes-for-me
