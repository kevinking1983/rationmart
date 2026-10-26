-- Adding people from the Business Console, and login codes while SMS sending is off.

-- The latest login code per phone in the test environment (SMS_SENDING=off): the send-sms hook
-- keeps it here instead of sending it, and admins read it out to the person from People. Never
-- written while real SMS are sent.
create table public.login_codes (
  phone text primary key,
  code text not null,
  created_at timestamptz not null default now()
);
alter table public.login_codes enable row level security;
create policy "login codes admin read" on public.login_codes for select using (public.is_admin());

-- Called by the add-person edge function (service role) once the person's phone login exists:
-- sets their role and name, invites them to every section and, for retailer staff, links them
-- to their shop. Someone who already has another role keeps it; change it on People instead.
create or replace function public.admin_add_person(
  p_actor uuid,
  p_phone text,
  p_name text,
  p_role public.user_role,
  p_store_id uuid default null,
  p_member_role text default 'staff'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
begin
  if (select role from public.profiles where id = p_actor) is distinct from 'admin' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_phone !~ '^91[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  select * into v_user from public.profiles where phone = v_phone;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_user.role not in ('customer', p_role) then
    raise exception 'ALREADY_HAS_ROLE:%', v_user.role using errcode = 'P0001';
  end if;
  if p_role = 'partner' then
    if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
      raise exception 'NOT_A_RETAILER' using errcode = 'P0001';
    end if;
    if coalesce(p_member_role, '') not in ('owner', 'staff') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, p_member_role)
    on conflict (store_id, user_id) do update set role = excluded.role;
  end if;
  update public.profiles
     set role = p_role, full_name = coalesce(nullif(trim(p_name), ''), full_name)
   where id = v_user.id;
  insert into public.invites (phone, note, created_by)
  values (v_phone, coalesce('Added in the console: ' || nullif(trim(p_name), ''), 'Added in the console'), p_actor)
  on conflict (phone) do nothing;
  return v_user.id;
end;
$$;
revoke execute on function public.admin_add_person(uuid, text, text, public.user_role, uuid, text) from public, anon, authenticated;
