-- 0132: the login, ready for the Google Play and Cashfree approvals (build "login", pause of 29 Nov 2026).
--
-- 1. The event code is removed (decided 28 Nov 2026). 0051 let guests sign up without a phone number
--    (an anonymous sign-in) with one shared event code. The screens, the PC command and the server
--    part go: the trigger, its two functions and its two tables are dropped, so an old app cannot
--    use it. The login service no longer allows anonymous sign-ins (config.toml), and in case it is
--    switched on again by hand, a new trigger refuses every anonymous sign-up here too. Everything
--    else 0051 made stays: the "Customers can order" switch (ordering_settings and its functions),
--    the app versions (app_status), a phone number confirmed later (profile_phone_confirmed) and
--    handle_new_user. Accounts made by event guests before stay as they are (they add their phone
--    number in Account > Your details, as before).
--
-- 2. Reviewer logins (0116), checked end to end for the Play Console's "App access" and Cashfree:
--    a fixed code is a login without an SMS, so it must never open an account that does more than
--    shop or deliver. A reviewer login can no longer be added for the number of a staff member, a
--    support agent, a shop partner, an admin, the accountant or the owner (STAFF_NUMBER), and if a
--    number becomes one later, the fixed code stops working for it (outcome 'staff_account', logged
--    like every other try). reviewer_login_prepare answers the edge function which number to make a
--    login for (the delivery app logs in only numbers that have an account, so the delivery
--    reviewer's account is made when it is added in the Console).
--
-- Dropped: trigger on_auth_user_event_sign_up; functions event_sign_up(), event_sign_up_state();
-- tables event_signups, event_codes.
-- Replaced: reviewer_login_check(text, text, text), admin_save_reviewer_login(uuid, text, text, text,
-- text, boolean) (both from 0116). Altered: the outcome check of reviewer_login_log (one value more).
-- New: core.refuse_anonymous_sign_up() and its trigger on auth.users, core.reviewer_account_blocked(uuid),
-- core.reviewer_number_blocked(text),
-- reviewer_login_prepare(uuid).

-- ---------------------------------------------------------------------------------------------
-- 1. The event code, removed
-- ---------------------------------------------------------------------------------------------
drop trigger if exists on_auth_user_event_sign_up on auth.users;
drop function if exists public.event_sign_up();
drop function if exists public.event_sign_up_state();
drop table if exists public.event_signups;
drop table if exists public.event_codes;

-- No account without a phone number: an anonymous sign-up (what the event code used) is refused
-- even if the login service's setting is switched on again. The login service then tells the app
-- only that the sign-up failed.
create or replace function core.refuse_anonymous_sign_up()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  raise exception 'ANONYMOUS_SIGN_UP_CLOSED' using errcode = 'P0001';
end;
$$;
revoke execute on function core.refuse_anonymous_sign_up() from public, anon, authenticated, service_role;
drop trigger if exists on_auth_user_anonymous_refused on auth.users;
create trigger on_auth_user_anonymous_refused
  before insert on auth.users
  for each row when (new.is_anonymous)
  execute function core.refuse_anonymous_sign_up();

-- ---------------------------------------------------------------------------------------------
-- 2. Reviewer logins never open a staff account
-- ---------------------------------------------------------------------------------------------
-- Whether a number belongs to someone who does more than shop or deliver: a role other than
-- customer or rider, the owner, or a member of a store that is not the demo store (a delivery
-- reviewer is a member of the demo store only). Such a login has its own SMS code (and admins their
-- authenticator); a fixed code must never stand in for them.
create or replace function core.reviewer_account_blocked(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
     where p.id = p_uid
       and (p.role not in ('customer', 'rider')
            or exists (select 1 from public.owners o where o.user_id = p.id)
            or exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
                        where m.user_id = p.id and not s.is_demo)));
$$;
revoke execute on function core.reviewer_account_blocked(uuid) from public, anon, authenticated, service_role;

-- The same for a number (91 and the 10 digits, as profiles keep it): whether its account is such an account.
create or replace function core.reviewer_number_blocked(p_phone text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.phone = p_phone and core.reviewer_account_blocked(p.id));
$$;
revoke execute on function core.reviewer_number_blocked(text) from public, anon, authenticated, service_role;

alter table public.reviewer_login_log drop constraint if exists reviewer_login_log_outcome_check;
alter table public.reviewer_login_log add constraint reviewer_login_log_outcome_check
  check (outcome in ('ok', 'wrong_code', 'locked', 'off', 'disabled', 'wrong_app', 'staff_account'));

-- As 0116, and a number of a staff account is refused (STAFF_NUMBER).
create or replace function public.admin_save_reviewer_login(p_id uuid, p_phone text, p_app text, p_code text, p_note text, p_enabled boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_code text := nullif(trim(coalesce(p_code, '')), '');
  v_note text := nullif(regexp_replace(trim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
  v_salt text;
  v_row public.reviewer_logins%rowtype;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_code is not null and (v_code !~ '^[0-9]{6}$' or v_code ~ '^(.)\1{5}$' or v_code in ('123456', '654321', '012345', '123123')) then
    raise exception 'WEAK_CODE' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 120 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_code is not null then
    v_salt := encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex');
  end if;
  if p_id is null then
    if v_phone !~ '^91[6-9][0-9]{9}$' then
      raise exception 'INVALID_PHONE' using errcode = 'P0001';
    end if;
    if p_app is null or p_app not in ('customer', 'delivery') or v_code is null then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.reviewer_logins where phone = v_phone) then
      raise exception 'ALREADY_ADDED' using errcode = 'P0001';
    end if;
    -- A fixed code must never open a staff, partner, admin or owner account.
    if core.reviewer_number_blocked(v_phone) then
      raise exception 'STAFF_NUMBER' using errcode = 'P0001';
    end if;
    insert into public.reviewer_logins (phone, app, code_salt, code_hash, note, enabled, user_id, created_by)
    values (v_phone, p_app, v_salt, encode(sha256(convert_to(v_salt || v_code, 'UTF8')), 'hex'), v_note, coalesce(p_enabled, true),
            (select p.id from public.profiles p where p.phone = v_phone), auth.uid())
    returning id into v_id;
    insert into public.invites (phone, channels, note, created_by) values (v_phone, null, 'Reviewer login (app review)', auth.uid())
    on conflict (phone) do nothing;
    insert into public.admin_settings_log (setting, admin_id, before, after)
    values ('reviewer_logins', auth.uid(), null, jsonb_build_object('phone', v_phone, 'app', p_app, 'note', v_note, 'enabled', coalesce(p_enabled, true)));
    return v_id;
  end if;
  select * into v_row from public.reviewer_logins where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.reviewer_logins
     set note = v_note, enabled = coalesce(p_enabled, enabled),
         code_salt = coalesce(v_salt, code_salt),
         code_hash = case when v_code is null then code_hash else encode(sha256(convert_to(v_salt || v_code, 'UTF8')), 'hex') end,
         failed_tries = case when v_code is null then failed_tries else 0 end,
         locked_until = case when v_code is null then locked_until end,
         updated_at = now()
   where id = p_id;
  if v_row.note is distinct from v_note or v_row.enabled is distinct from coalesce(p_enabled, v_row.enabled) or v_code is not null then
    insert into public.admin_settings_log (setting, admin_id, before, after)
    values ('reviewer_logins', auth.uid(),
            jsonb_build_object('phone', v_row.phone, 'note', v_row.note, 'enabled', v_row.enabled),
            -- Never the code itself: only that it changed.
            jsonb_build_object('phone', v_row.phone, 'note', v_note, 'enabled', coalesce(p_enabled, v_row.enabled))
              || case when v_code is not null then jsonb_build_object('code', 'changed') else '{}'::jsonb end);
  end if;
  return p_id;
end;
$$;

-- As 0116, and a number whose account became a staff account since is refused ('staff_account').
create or replace function public.reviewer_login_check(p_phone text, p_code text, p_app text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v public.reviewer_logins%rowtype;
  v_outcome text;
  v_user uuid;
begin
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  select * into v from public.reviewer_logins where phone = v_phone for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  v_outcome := case when not coalesce((select s.is_on from public.reviewer_login_settings s where s.id), false) then 'off'
                    when not v.enabled then 'disabled'
                    when v.app is distinct from p_app then 'wrong_app'
                    when v.locked_until > now() then 'locked'
                    when coalesce(p_code, '') !~ '^[0-9]{6}$' or encode(sha256(convert_to(v.code_salt || p_code, 'UTF8')), 'hex') <> v.code_hash then 'wrong_code'
                    when core.reviewer_number_blocked(v.phone) or core.reviewer_account_blocked(v.user_id) then 'staff_account'
               end;
  if v_outcome = 'wrong_code' then
    update public.reviewer_logins
       set failed_tries = case when failed_tries + 1 >= 5 then 0 else failed_tries + 1 end,
           locked_until = case when failed_tries + 1 >= 5 then now() + interval '15 minutes' else locked_until end
     where id = v.id;
  end if;
  if v_outcome is not null then
    insert into public.reviewer_login_log (login_id, phone, app, outcome, detail)
    values (v.id, v.phone, coalesce(p_app, '?'), v_outcome,
            case when v_outcome = 'wrong_code' and v.failed_tries + 1 >= 5 then 'Locked for 15 minutes'
                 when v_outcome = 'staff_account' then 'A staff, partner or admin number: log in with an SMS code' end);
    return jsonb_build_object('ok', false);
  end if;
  update public.reviewer_logins set failed_tries = 0, locked_until = null where id = v.id;
  v_user := coalesce((select p.id from public.profiles p where p.id = v.user_id), (select p.id from public.profiles p where p.phone = v.phone));
  return jsonb_build_object('ok', true, 'login_id', v.id, 'user_id', v_user, 'phone', v.phone, 'app', v.app);
end;
$$;

-- For the edge function, after an admin added a reviewer login in the Console: the number to make a
-- login for (null when it is not a reviewer login, or when it belongs to a staff account). The
-- function makes the account only; logging in still needs the fixed code.
create or replace function public.reviewer_login_prepare(p_login_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('phone', r.phone, 'app', r.app,
                            'has_account', exists (select 1 from public.profiles p where p.phone = r.phone))
    from public.reviewer_logins r
   where r.id = p_login_id and not core.reviewer_number_blocked(r.phone);
$$;
revoke execute on function public.reviewer_login_prepare(uuid) from public, anon, authenticated;
grant execute on function public.reviewer_login_prepare(uuid) to service_role;

-- Unchanged grants of the replaced functions (create or replace keeps them; written out for review).
revoke execute on function public.reviewer_login_check(text, text, text) from public, anon, authenticated;
grant execute on function public.reviewer_login_check(text, text, text) to service_role;
revoke execute on function public.admin_save_reviewer_login(uuid, text, text, text, text, boolean) from public, anon, service_role;
grant execute on function public.admin_save_reviewer_login(uuid, text, text, text, text, boolean) to authenticated;
