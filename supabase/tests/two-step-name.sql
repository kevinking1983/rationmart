-- Runs after smoke.sql (0092). The authenticator entry's name for people who log in by phone only.
-- Rolled back. Supabase Auth needs an email to name the entry; an admin or the accountant without
-- one gets a hidden name (never a real address, never their profile's email); everyone else is refused.
\set ON_ERROR_STOP on
begin;
-- The CI database stubs Supabase Auth's accounts table without these columns; the real one has them.
alter table auth.users add column if not exists email text;
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists updated_at timestamptz;
insert into auth.users (phone) values ('919999907101'), ('919999907102'), ('919999907103');
update public.profiles set role = 'admin' where phone in ('919999907101', '919999907102');
update public.profiles set role = 'accountant' where phone = '919999907103';
update auth.users set email = 'owner@example.com' where phone = '919999907102';
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999907101');
  v_mailed uuid := (select id from public.profiles where phone = '919999907102');
  v_ca uuid := (select id from public.profiles where phone = '919999907103');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_name text;
  v_again text;
  v_ok boolean;
begin
  if v_admin is null or v_mailed is null or v_ca is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- An admin who logs in by phone only: a hidden name, kept on the account, confirmed (no email sent).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_name := public.two_step_name();
  if v_name <> 'console-' || left(replace(v_admin::text, '-', ''), 12) || '@two-step.rationmart.invalid' then
    raise exception 'hidden name: %', v_name;
  end if;
  if (select email from auth.users where id = v_admin) is distinct from v_name then raise exception 'name kept on the account'; end if;
  if (select email_confirmed_at from auth.users where id = v_admin) is null then raise exception 'name confirmed without an email'; end if;
  if (select email from public.profiles where id = v_admin) is not null then raise exception 'the profile email stays the person''s own (empty)'; end if;
  v_again := public.two_step_name();
  if v_again <> v_name then raise exception 'the same name again: %', v_again; end if;

  -- An admin who has an email keeps it.
  perform set_config('request.jwt.claim.sub', v_mailed::text, true);
  if public.two_step_name() <> 'owner@example.com' then raise exception 'an existing email is kept'; end if;

  -- The accountant has two-step login too.
  perform set_config('request.jwt.claim.sub', v_ca::text, true);
  if public.two_step_name() not like 'console-%@two-step.rationmart.invalid' then raise exception 'accountant gets a hidden name'; end if;

  -- A customer (no two-step login) is refused; so is a call without a login.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_ok := false;
  begin
    perform public.two_step_name();
  exception when others then
    v_ok := sqlerrm = 'NOT_ALLOWED';
  end;
  if not v_ok then raise exception 'a customer must be refused'; end if;
  if (select email from auth.users where id = v_user) is not null then raise exception 'a customer''s account is left alone'; end if;

  perform set_config('request.jwt.claim.sub', '', true);
  v_ok := false;
  begin
    perform public.two_step_name();
  exception when others then
    v_ok := sqlerrm = 'NOT_AUTHENTICATED';
  end;
  if not v_ok then raise exception 'no login must be refused'; end if;

  -- Only signed-in people may call it.
  if has_function_privilege('anon', 'public.two_step_name()', 'execute') then raise exception 'anon must not call two_step_name'; end if;
  if not has_function_privilege('authenticated', 'public.two_step_name()', 'execute') then raise exception 'signed-in people call two_step_name'; end if;
end;
$$;
rollback;
\echo ok two-step-name
