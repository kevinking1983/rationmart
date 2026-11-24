-- Two-step login for people who log in by phone only (found by the Console browser test, 24 Nov 2026).
--
-- Supabase Auth names the authenticator entry ("RATION: <name>") after the account's email, and
-- refuses to start the set-up ("AccountName must be set") when the account has none. Admins and the
-- accountant log in with their phone and usually have no email, so they could never finish two-step
-- login (0067), and the Console lets them work only after it.
--
-- public.two_step_name(): called by the Console's "Set up two-step login" screen before it asks for
-- the QR code. For an admin or the accountant (the people two-step login is for) whose account has
-- no email, it gives the account a hidden name that is only ever the label in their authenticator
-- app: console-<12 characters of their id>@two-step.rationmart.invalid. ".invalid" is a name no
-- mail server answers (RFC 2606), so nothing is ever sent to it and nobody can log in with it. It is
-- written straight into the account (no confirmation email), and it is not the email on their
-- profile (public.profiles.email, which people type themselves and which the screens show).
-- Accounts that already have an email keep it: the function returns it unchanged.

create or replace function public.two_step_name()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid and role::text in ('admin', 'accountant')) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  select nullif(trim(u.email), '') into v_email from auth.users u where u.id = v_uid;
  if v_email is not null then
    return v_email;
  end if;
  v_email := 'console-' || left(replace(v_uid::text, '-', ''), 12) || '@two-step.rationmart.invalid';
  update auth.users
     set email = v_email, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
   where id = v_uid;
  return v_email;
end;
$$;
revoke execute on function public.two_step_name() from public, anon, service_role;
grant execute on function public.two_step_name() to authenticated;
