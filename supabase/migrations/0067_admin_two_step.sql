-- Two-step login for admins (11 Nov 2026): an authenticator app (Supabase Auth's TOTP factors) on
-- top of the phone code, required for every admin in the Business Console (Console 1, and Console 2,
-- which is the same Console). The database enforces it, not only the screens.
--
-- 1. public.two_step_ok(): the session has passed the second step (its login token says aal2), or
--    the person has no authenticator yet (auth.mfa_factors, verified), or the call carries no
--    person's token at all. Calls without an "aal" claim are the service key, the database itself,
--    the runner and Console 2's service (they set their own claims): trusted as before. Supabase
--    Auth writes "aal" into every login token, so a real login is always checked.
-- 2. public.current_role(): an admin whose session has not passed the second step while they have
--    an authenticator is no admin: they keep only the delivery work admins do in the RATION
--    Delivery app ('rider'), which has no second step. So is_admin(), is_staff(), is_support() and
--    every role check say no to admin work until the second step is done.
-- 3. public.is_owner(): the same for the company owner's own session (asked about someone else,
--    or by the database, it answers as before). ordering_open_for() reads the owner directly, so
--    the owner still orders before the launch from the customer app (no second step there).
-- 4. Lost phone: another admin removes the person's authenticator (admin_remove_two_step, People),
--    and they set up a new one at their next login. Nobody removes their own, or the owner's: the
--    owner's is removed by the database owner (select public.admin_remove_two_step('<owner id>')).
--    Each removal is kept in public.two_step_resets. Supabase's authenticator factors have no
--    backup codes; RATION does not add any (the admin reset is the backup).
-- 5. Without auth.mfa_factors (the CI database has no Auth), nobody has an authenticator.

create or replace function public.two_step_ok(p_uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_aal text;
begin
  if p_uid is null then
    return true;
  end if;
  v_aal := coalesce(case when v_claims is not null then v_claims::jsonb ->> 'aal' end, nullif(current_setting('request.jwt.claim.aal', true), ''));
  if v_aal is null or v_aal = 'aal2' then
    return true;
  end if;
  if to_regclass('auth.mfa_factors') is null then
    return true;
  end if;
  return not exists (select 1 from auth.mfa_factors f where f.user_id = p_uid and f.status::text = 'verified');
end;
$$;
-- Called only inside current_role() and is_owner() (they run as the owner).
revoke execute on function public.two_step_ok(uuid) from public, anon, authenticated, service_role;

create or replace function public.current_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is not null then (
      select case when x.r = 'admin' and not public.two_step_ok(auth.uid()) then 'rider'::public.user_role else x.r end
        from (select coalesce((select role from public.profiles where id = auth.uid()), 'customer'::public.user_role) as r) x)
    -- An app or website caller (the app key or a login token) that is nobody in particular.
    when coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') in ('anon', 'authenticated')
      then 'customer'::public.user_role
    -- The service key and the database itself: as before.
    else null
  end;
$$;

create or replace function public.is_owner(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (select 1 from public.owners where user_id = p_uid)
     and (p_uid is distinct from auth.uid() or public.two_step_ok(p_uid));
$$;

create or replace function public.ordering_open_for(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select customer_ordering_open from public.ordering_settings where id), true)
      or (p_uid is not null and exists (select 1 from public.owners where user_id = p_uid));
$$;

-- ---------------------------------------------------------------------------
-- Lost authenticators
-- ---------------------------------------------------------------------------
create table public.two_step_resets (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  removed_by uuid references public.profiles (id) on delete set null,
  removed_at timestamptz not null default now(),
  factors integer not null
);
alter table public.two_step_resets enable row level security;
create policy "two_step_resets admin read" on public.two_step_resets for select using (public.is_admin());
revoke all on table public.two_step_resets from public, anon;
revoke insert, update, delete, truncate on table public.two_step_resets from authenticated, service_role;

-- The admins (and the owner) and whether each has an authenticator (admins only).
create or replace function public.admin_two_step_people()
returns table (user_id uuid, full_name text, phone text, is_owner boolean, has_authenticator boolean, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if to_regclass('auth.mfa_factors') is null then
    return query
      select p.id, p.full_name, p.phone, exists (select 1 from public.owners o where o.user_id = p.id), false, null::timestamptz
        from public.profiles p
       where p.role = 'admin' or exists (select 1 from public.owners o where o.user_id = p.id)
       order by p.full_name nulls last, p.phone;
    return;
  end if;
  return query
    select p.id, p.full_name, p.phone, exists (select 1 from public.owners o where o.user_id = p.id),
           f.since is not null, f.since
      from public.profiles p
      left join lateral (select min(m.created_at) as since from auth.mfa_factors m
                          where m.user_id = p.id and m.status::text = 'verified' having count(*) > 0) f on true
     where p.role = 'admin' or exists (select 1 from public.owners o where o.user_id = p.id)
     order by p.full_name nulls last, p.phone;
end;
$$;
revoke execute on function public.admin_two_step_people() from public, anon, service_role;
grant execute on function public.admin_two_step_people() to authenticated;

-- Removes a person's authenticators (they set up a new one at their next login). Admins, for
-- anyone but themselves and the owner; the database owner for anyone.
create or replace function public.admin_remove_two_step(p_user_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
begin
  if auth.uid() is not null then
    if not public.is_admin() then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
    if p_user_id = auth.uid() then
      raise exception 'CANNOT_REMOVE_SELF' using errcode = 'P0001';
    end if;
    if public.is_owner(p_user_id) then
      raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
    end if;
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if to_regclass('auth.mfa_factors') is not null then
    delete from auth.mfa_factors where user_id = p_user_id;
    get diagnostics v_count = row_count;
  end if;
  insert into public.two_step_resets (user_id, removed_by, factors) values (p_user_id, auth.uid(), v_count);
  return v_count;
end;
$$;
revoke execute on function public.admin_remove_two_step(uuid) from public, anon, service_role;
grant execute on function public.admin_remove_two_step(uuid) to authenticated;
