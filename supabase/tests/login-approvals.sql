-- Runs after the other tests (smoke.sql's people, the seed stores). The login, ready for the Google
-- Play and Cashfree approvals (0132, build "login"):
-- A. The event code is gone: its tables, functions and trigger no longer exist, nobody can call them,
--    and an account without a phone number (an anonymous sign-up, what the event code used) is
--    refused. What else 0051 made still works (the ordering switch, a phone number added later).
-- B. Reviewer logins (0116), end to end in the database: off by default and when switched off; only
--    the configured numbers, each for its own app; the code kept hashed and never logged; five
--    wrong codes lock a number; every try logged; no SMS to a reviewer number; never a staff,
--    partner, admin, accountant or owner account (added or later); only the service key reaches the
--    login functions. (opening-soon.sql covers the demo store and the delivery reviewer's order.)
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- A. The event code
do $$
declare
  v_role text;
begin
  if to_regclass('public.event_codes') is not null or to_regclass('public.event_signups') is not null then
    raise exception 'the event code tables are still there';
  end if;
  if to_regprocedure('public.event_sign_up()') is not null or to_regprocedure('public.event_sign_up_state()') is not null then
    raise exception 'the event code functions are still there';
  end if;
  if exists (select 1 from pg_trigger where tgname = 'on_auth_user_event_sign_up') then
    raise exception 'the event sign-up trigger is still there';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname ilike '%event_sign%') then
    raise exception 'an event sign-up function is left';
  end if;
  -- An old app's event sign-up (anonymous, with the code in the sign-up data) is refused here even
  -- if the login service let it through.
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "LAUNCH2026", "full_name": "Asha"}');
    raise exception 'expected ANONYMOUS_SIGN_UP_CLOSED';
  exception when others then
    if sqlerrm <> 'ANONYMOUS_SIGN_UP_CLOSED' then raise; end if;
  end;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{}');
    raise exception 'expected ANONYMOUS_SIGN_UP_CLOSED without a code';
  exception when others then
    if sqlerrm <> 'ANONYMOUS_SIGN_UP_CLOSED' then raise; end if;
  end;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'core.refuse_anonymous_sign_up()', 'execute') then
      raise exception '% may run the refusal trigger function', v_role;
    end if;
  end loop;
  -- Phone sign-ups are untouched.
  insert into auth.users (phone) values ('919999900161');
  if not exists (select 1 from public.profiles where phone = '919999900161') then raise exception 'phone sign-up broken'; end if;
  -- The rest of 0051 stays: the ordering switch, the app versions, a phone number confirmed later.
  if to_regprocedure('public.ordering_settings_set(boolean)') is null or to_regprocedure('public.ordering_open()') is null
     or to_regclass('public.app_status') is null or to_regclass('public.ordering_settings') is null
     or not exists (select 1 from pg_trigger where tgname = 'on_auth_user_phone_confirmed') then
    raise exception 'something else of 0051 went with the event code';
  end if;
  raise notice 'event code gone OK';
end $$;

-- B. Reviewer logins
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_central uuid := (select id from public.stores where code = 'RC01');
  v_staff uuid;
  v_member uuid;
  v_login uuid;
  v_delivery uuid;
  v_user uuid;
  v_r jsonb;
  v_n integer;
  v_role text;
  v_bad text[];
begin
  if v_owner is null or v_customer is null or v_central is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  delete from public.reviewer_login_log;
  -- Grants: the login functions only with the service key (the edge functions); the Console's
  -- functions for signed-in people (each checks for an admin).
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.reviewer_login_check(text, text, text)', 'execute')
       or has_function_privilege(v_role, 'public.reviewer_login_ready(uuid, uuid)', 'execute')
       or has_function_privilege(v_role, 'public.reviewer_login_prepare(uuid)', 'execute')
       or has_function_privilege(v_role, 'public.reviewer_login_skips_sms(text)', 'execute') then
      raise exception '% reaches the reviewer login functions', v_role;
    end if;
    foreach v_bad slice 1 in array array[array['public.reviewer_logins'], array['public.reviewer_login_log'], array['public.reviewer_login_settings']] loop
      if has_table_privilege(v_role, v_bad[1], 'select,insert,update,delete') then raise exception '% reaches %', v_role, v_bad[1]; end if;
    end loop;
  end loop;
  if not has_function_privilege('service_role', 'public.reviewer_login_check(text, text, text)', 'execute')
     or not has_function_privilege('service_role', 'public.reviewer_login_prepare(uuid)', 'execute') then
    raise exception 'the edge functions cannot check reviewer logins';
  end if;
  if has_function_privilege('anon', 'public.admin_save_reviewer_login(uuid, text, text, text, text, boolean)', 'execute')
     or has_function_privilege('anon', 'public.admin_set_reviewer_logins_on(boolean)', 'execute') then
    raise exception 'anon reaches the reviewer settings';
  end if;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'core.reviewer_number_blocked(text)', 'execute') or has_function_privilege(v_role, 'core.reviewer_account_blocked(uuid)', 'execute') then
      raise exception '% runs the internal reviewer checks', v_role;
    end if;
  end loop;

  -- Off to start with.
  if (select is_on from public.reviewer_login_settings) then raise exception 'reviewer logins must start off'; end if;

  -- Staff numbers are refused: a store staff member, a support agent, an admin, the owner, and a
  -- customer who works in a (real) store.
  insert into auth.users (phone) values ('919000000111') returning id into v_staff;
  update public.profiles set role = 'store_staff' where id = v_staff;
  insert into auth.users (phone) values ('919000000112') returning id into v_member;
  insert into public.store_members (store_id, user_id, role) values (v_central, v_member, 'staff');
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  foreach v_bad slice 1 in array array[array['9000000111', 'customer'], array['9000000112', 'delivery'], array['9999900099', 'customer']] loop
    begin
      perform public.admin_save_reviewer_login(null, v_bad[1], v_bad[2], '480913', null, true);
      raise exception 'a reviewer login was added for the staff number %', v_bad[1];
    exception when others then
      if sqlerrm <> 'STAFF_NUMBER' then raise; end if;
    end;
  end loop;
  -- A customer's number and a new number are fine.
  v_login := public.admin_save_reviewer_login(null, '9000000121', 'customer', '480913', 'Google Play reviewer', true);
  v_delivery := public.admin_save_reviewer_login(null, '9000000122', 'delivery', '771940', 'Delivery app reviewer', true);
  if not exists (select 1 from public.admin_settings_log where setting = 'reviewer_logins' and after->>'phone' = '919000000121')
     or exists (select 1 from public.admin_settings_log where setting = 'reviewer_logins' and coalesce(after::text, '') like '%480913%') then
    raise exception 'adding a reviewer login must be logged, without its code';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- The delivery reviewer's account is made by the edge function when it is added (the delivery
  -- app sends codes only to numbers that have one): it asks which number.
  v_r := public.reviewer_login_prepare(v_delivery);
  if v_r->>'phone' <> '919000000122' or v_r->>'app' <> 'delivery' or (v_r->>'has_account')::boolean then
    raise exception 'prepare answered wrong: %', v_r;
  end if;
  if public.reviewer_login_prepare(gen_random_uuid()) is not null then raise exception 'prepare answered for a login that does not exist'; end if;

  -- Off: refused and logged. No SMS goes to a reviewer number either way; others get theirs.
  if (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'worked while off'; end if;
  if not public.reviewer_login_skips_sms('+919000000121') or not public.reviewer_login_skips_sms('9000000122')
     or public.reviewer_login_skips_sms('919999900001') then
    raise exception 'the SMS skip is wrong';
  end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.admin_set_reviewer_logins_on(true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- On: the right code for the right app works (no account yet: the edge function makes it).
  v_r := public.reviewer_login_check('+91 90000 00121', '480913', 'customer');
  if not (v_r->>'ok')::boolean or v_r->>'login_id' <> v_login::text then raise exception 'the right code did not work: %', v_r; end if;
  -- The wrong app, a short code, a wrong code: refused, each logged.
  if (public.reviewer_login_check('9000000121', '480913', 'delivery')->>'ok')::boolean then raise exception 'the wrong app worked'; end if;
  if (public.reviewer_login_check('9000000121', '48091', 'customer')->>'ok')::boolean then raise exception 'a short code worked'; end if;
  if (select count(*) from public.reviewer_login_log where login_id = v_login and outcome in ('wrong_app', 'wrong_code')) <> 2 then
    raise exception 'the refused tries were not logged';
  end if;
  -- Five wrong codes lock it (the 15 minutes count from the fifth), and the lock is logged.
  for v_n in 1..4 loop
    perform public.reviewer_login_check('9000000121', '000001', 'customer');
  end loop;
  if (select locked_until from public.reviewer_logins where id = v_login) is null then raise exception 'not locked after five wrong codes'; end if;
  if (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'a locked number logged in'; end if;
  if not exists (select 1 from public.reviewer_login_log where login_id = v_login and outcome = 'locked') then raise exception 'the lock was not logged'; end if;
  update public.reviewer_logins set locked_until = now() - interval '1 second' where id = v_login;

  -- The account is made and linked, then becomes a support agent: the fixed code stops working.
  insert into auth.users (phone) values ('919000000121');
  v_user := (select id from public.profiles where phone = '919000000121');
  perform public.reviewer_login_ready(v_login, v_user);
  if not exists (select 1 from public.reviewer_login_log where login_id = v_login and outcome = 'ok') then raise exception 'the login was not logged'; end if;
  if not (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'the linked customer reviewer was refused'; end if;
  update public.profiles set role = 'support' where id = v_user;
  if (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'a reviewer login opened a support account'; end if;
  if not exists (select 1 from public.reviewer_login_log where login_id = v_login and outcome = 'staff_account') then raise exception 'the staff refusal was not logged'; end if;
  if public.reviewer_login_prepare(v_login) is not null then raise exception 'prepare answered for a staff number'; end if;
  update public.profiles set role = 'customer' where id = v_user;
  -- The owner's account (there is one owner: it moves here for a moment): refused too.
  update public.owners set user_id = v_user;
  if (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'a reviewer login opened an owner account'; end if;
  update public.owners set user_id = v_owner;

  -- Switched off again: nothing works, and the switch is logged.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.admin_set_reviewer_logins_on(false);
  perform set_config('request.jwt.claim.sub', '', true);
  if (public.reviewer_login_check('9000000121', '480913', 'customer')->>'ok')::boolean then raise exception 'worked after switching off'; end if;
  if (select count(*) from public.admin_settings_log where setting = 'reviewer_logins' and after ? 'is_on') < 2 then
    raise exception 'switching on and off was not logged';
  end if;
  -- The codes are never stored or logged in plain.
  if exists (select 1 from public.reviewer_logins where code_hash like '%480913%' or code_salt like '%480913%')
     or exists (select 1 from public.reviewer_login_log where coalesce(detail, '') like '%480913%') then
    raise exception 'a plain code was kept';
  end if;
  raise notice 'reviewer logins OK';
end $$;

rollback;
