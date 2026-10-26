-- Test environment logins live in infra/test-env/testers.csv (fixed codes, never shown on screen).
-- People added or removed in the Business Console are queued here; the test-env start command
-- writes them into testers.csv, activates the codes and clears the queue.

-- Replaced by tester_codes: codes are no longer shown in the console.
drop table if exists public.login_codes;

create table public.tester_codes (
  phone text primary key check (phone ~ '^91[6-9][0-9]{9}$'),
  -- testers.csv roles: customer, business, rider, staff, partner, support, admin
  role text not null,
  name text,
  code text not null check (code ~ '^[0-9]{6}$'),
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
-- No policies: only the add-person / remove-person functions and the start command (service role)
-- read or write it, so no screen can show a code.
alter table public.tester_codes enable row level security;

-- Called by the remove-person edge function (service role). Takes away everything the person can
-- do beyond browsing: role, shop links and invite, and queues their removal from testers.csv.
-- The function then deletes the login when nothing else refers to the person (orders, tickets…).
create or replace function public.admin_remove_person(p_actor uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.profiles%rowtype;
begin
  if (select role from public.profiles where id = p_actor) is distinct from 'admin' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_actor = p_user_id then
    raise exception 'CANNOT_REMOVE_SELF' using errcode = 'P0001';
  end if;
  select * into v_user from public.profiles where id = p_user_id;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_user.role = 'admin' and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'LAST_ADMIN' using errcode = 'P0001';
  end if;
  update public.profiles set role = 'customer' where id = p_user_id;
  delete from public.store_members where user_id = p_user_id;
  if v_user.phone is not null then
    delete from public.invites where phone = v_user.phone;
    insert into public.tester_codes (phone, role, name, code, removed)
    values (v_user.phone, 'customer', v_user.full_name, '000000', true)
    on conflict (phone) do update set removed = true, created_at = now();
  end if;
end;
$$;
revoke execute on function public.admin_remove_person(uuid, uuid) from public, anon, authenticated;
