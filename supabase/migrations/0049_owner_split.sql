-- 0049: the owner split. The company owner's own order and simulation tools leave the public
-- schema, and every order counts the same everywhere.
--
-- * The company owner: public.owners (one person), recorded by the database owner only (never from
--   the apps), and public.is_owner(). Only the owner changes the global roles (admin, support,
--   store staff, rider) or adds and removes people with them; a shop's own team tools stay as they
--   are, for shops only. Shop and location links change only through these functions (no direct
--   writes). Nobody changes, removes or demotes an owner except that owner. The last-admin rule
--   stays.
-- * The order tools (create, edit, void, unvoid), the ride simulations, act_as and the admin log
--   leave the public schema. Their tables move, with their rows, into the holding schema
--   import_hold (with the owner's settings), which no app role can reach; their functions go.
-- * Every order counts as real: the special cases for simulated orders go (stock balancing,
--   batches, reports, reorder and basket suggestions). rider_locations.sim_until is now the
--   neutral hold_until.
-- * The dashboard and the reports run on internal cores that take lists of orders to leave out
--   (p_exclude) or to keep only (p_only), for services with database access. The public functions
--   keep their checks and pass no lists.
-- * Quiet mode (ration.silent) and restoring (ration.restoring) stay as they are.

-- ---------------------------------------------------------------------------
-- The company owner
-- ---------------------------------------------------------------------------
-- Recorded by the database owner (the runner's "owner <phone>", which replaces the one before). No
-- app role reads or changes it. One person: the company owner.
create table public.owners (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);
create unique index owners_one on public.owners ((true));
alter table public.owners enable row level security;  -- no policies
revoke all on table public.owners from public, anon, authenticated, service_role;

create or replace function public.is_owner(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (select 1 from public.owners where user_id = p_uid);
$$;
revoke execute on function public.is_owner(uuid) from public, anon;
grant execute on function public.is_owner(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Global roles: only the owner; an owner is changed only by that owner
-- ---------------------------------------------------------------------------

-- Changing someone's role drops location links that no longer fit it.
create or replace function public.staff_set_role(p_user_id uuid, p_role public.user_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.is_owner(p_user_id) and p_user_id is distinct from auth.uid() then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  if p_role <> 'admin' and (select role from public.profiles where id = p_user_id) = 'admin'
     and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'LAST_ADMIN' using errcode = 'P0001';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
  perform public.queue_tester_role(p_user_id);
  delete from public.store_members m using public.stores s
   where m.store_id = s.id and m.user_id = p_user_id
     and not ((p_role = 'store_staff' and s.kind in ('dark_store', 'godown'))
           or (p_role = 'partner' and s.kind = 'retailer')
           or (p_role = 'rider' and m.role = 'delivery'));
end;
$$;

-- Retailers: owner or staff, who become 'partner'. Dark stores and godowns: RATION store staff
-- (a customer account becomes store staff).
create or replace function public.admin_add_store_member(p_store_id uuid, p_phone text, p_role text default 'staff')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select * into v_user from public.profiles where phone = v_digits;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if public.is_owner(v_user.id) and v_user.id is distinct from auth.uid() then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  if v_kind is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_kind = 'retailer' then
    if v_user.role in ('admin', 'store_staff', 'rider', 'support') then
      raise exception 'ROLE_CONFLICT' using errcode = 'P0001';
    end if;
    update public.profiles set role = 'partner' where id = v_user.id;
    insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, coalesce(nullif(p_role, 'delivery'), 'staff'))
    on conflict (store_id, user_id) do update set role = excluded.role;
    perform public.queue_tester_role(v_user.id);
  else
    if v_user.role not in ('customer', 'store_staff') then
      raise exception 'ROLE_CONFLICT' using errcode = 'P0001';
    end if;
    update public.profiles set role = 'store_staff' where id = v_user.id;
    insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, 'staff')
    on conflict (store_id, user_id) do update set role = 'staff';
    perform public.queue_tester_role(v_user.id);
  end if;
  return v_user.id;
end;
$$;

-- Called by the add-person edge function (service role) once the person's phone login exists.
-- Adding store staff needs their location; retailer staff need their shop.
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
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.is_owner(p_actor) then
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
  if public.is_owner(v_user.id) and v_user.id is distinct from p_actor then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  if v_user.role not in ('customer', p_role) then
    raise exception 'ALREADY_HAS_ROLE:%', v_user.role using errcode = 'P0001';
  end if;
  if p_role = 'partner' then
    if v_kind is distinct from 'retailer' then
      raise exception 'NOT_A_RETAILER' using errcode = 'P0001';
    end if;
    if coalesce(p_member_role, '') not in ('owner', 'staff') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, p_member_role)
    on conflict (store_id, user_id) do update set role = excluded.role;
  elsif p_role = 'store_staff' then
    if v_kind is null or v_kind not in ('dark_store', 'godown') then
      raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
    end if;
    insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, 'staff')
    on conflict (store_id, user_id) do update set role = 'staff';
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

-- Called by the remove-person edge function (service role). Takes away everything the person can
-- do beyond browsing: role, shop links and invite.
create or replace function public.admin_remove_person(p_actor uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.profiles%rowtype;
begin
  if not public.is_owner(p_actor) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_actor = p_user_id then
    raise exception 'CANNOT_REMOVE_SELF' using errcode = 'P0001';
  end if;
  select * into v_user from public.profiles where id = p_user_id;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if public.is_owner(p_user_id) then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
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

-- Shop and location links change only through the functions here, each with its rule: nobody
-- writes them directly (an admin could otherwise give anyone a location's staff powers, or take a
-- rider's role away by adding and removing a shop link).
drop policy "store_members admin write" on public.store_members;

-- A shop's own team tools keep their rules, work on shops (retailers) only, and never touch an owner.

-- Called by the add-person edge function (service role) once the login exists: the shop's owner or
-- staff add a delivery partner to their shop. A RATION rider cannot become a shop's rider.
create or replace function public.partner_add_delivery_partner(p_actor uuid, p_phone text, p_name text, p_store_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
begin
  if not exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
                  where m.store_id = p_store_id and m.user_id = p_actor and m.role in ('owner', 'staff') and s.kind = 'retailer')
     and (select role from public.profiles where id = p_actor) is distinct from 'admin' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
    raise exception 'NOT_A_RETAILER' using errcode = 'P0001';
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
  if public.is_owner(v_user.id) and v_user.id is distinct from p_actor then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  if v_user.role not in ('customer', 'rider')
     or (v_user.role = 'rider' and not exists (select 1 from public.store_members where user_id = v_user.id and role = 'delivery')) then
    raise exception 'ALREADY_HAS_ROLE:%', v_user.role using errcode = 'P0001';
  end if;
  update public.profiles set role = 'rider', full_name = coalesce(nullif(trim(p_name), ''), full_name) where id = v_user.id;
  insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, 'delivery')
  on conflict (store_id, user_id) do update set role = 'delivery';
  return v_user.id;
end;
$$;

-- The shop removes a delivery partner; someone who no longer rides for any shop becomes an ordinary
-- account again (a shop's rider only: RATION riders have no shop links).
create or replace function public.partner_remove_delivery_partner(p_store_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_store_member(p_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if public.is_owner(p_user_id) and p_user_id is distinct from auth.uid() then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  delete from public.store_members where store_id = p_store_id and user_id = p_user_id and role = 'delivery';
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.store_members where user_id = p_user_id and role = 'delivery') then
    update public.profiles set role = 'customer' where id = p_user_id and role = 'rider';
    perform public.queue_tester_role(p_user_id);
  end if;
end;
$$;

-- Called by the add-person edge function (service role) once the login exists: a shop's owner adds
-- staff to their shop. Only ordinary accounts (or people already working for a shop) can be added.
create or replace function public.partner_add_staff(p_actor uuid, p_phone text, p_name text, p_store_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
begin
  if not exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
                  where m.store_id = p_store_id and m.user_id = p_actor and m.role = 'owner' and s.kind = 'retailer')
     and not ((select role from public.profiles where id = p_actor) = 'admin' and (select kind from public.stores where id = p_store_id) = 'retailer') then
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
  if public.is_owner(v_user.id) and v_user.id is distinct from p_actor then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  if v_user.role not in ('customer', 'partner') then
    raise exception 'ALREADY_HAS_ROLE:%', v_user.role using errcode = 'P0001';
  end if;
  update public.profiles set role = 'partner', full_name = coalesce(nullif(trim(p_name), ''), full_name) where id = v_user.id;
  -- an owner stays an owner
  insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, 'staff')
  on conflict (store_id, user_id) do update set role = case when store_members.role = 'owner' then 'owner' else 'staff' end;
  insert into public.invites (phone, note, created_by)
  values (v_phone, coalesce('Added by a shop: ' || nullif(trim(p_name), ''), 'Added by a shop'), p_actor)
  on conflict (phone) do nothing;
  return v_user.id;
end;
$$;

-- The shop's owner removes staff (not owners, not themselves); admins remove anyone. Someone who no
-- longer works for any shop becomes an ordinary account again. Shops only: RATION locations' staff
-- are the owner's to change.
create or replace function public.partner_remove_member(p_store_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := (select m.role from public.store_members m join public.stores s on s.id = m.store_id
                   where m.store_id = p_store_id and m.user_id = p_user_id and s.kind = 'retailer');
begin
  if v_role is null or v_role not in ('owner', 'staff') then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_admin()
     and not (v_role = 'staff' and p_user_id <> auth.uid()
              and exists (select 1 from public.store_members where store_id = p_store_id and user_id = auth.uid() and role = 'owner')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.is_owner(p_user_id) and p_user_id is distinct from auth.uid() then
    raise exception 'OWNER_PROTECTED' using errcode = 'P0001';
  end if;
  delete from public.store_members where store_id = p_store_id and user_id = p_user_id;
  if not exists (select 1 from public.store_members where user_id = p_user_id and role in ('owner', 'staff')) then
    update public.profiles set role = 'customer' where id = p_user_id and role = 'partner';
    perform public.queue_tester_role(p_user_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The holding schema: the owner tools' records, with their rows
-- ---------------------------------------------------------------------------
create schema import_hold;
comment on schema import_hold is 'Rows moved out of public by migration 0049, held for import elsewhere. No app role can reach them.';

-- Nothing in the apps reads them any more.
drop policy "admin_order_log admin read" on public.admin_order_log;
drop policy "voided_orders admin read" on public.voided_orders;
drop policy "admin_simulations admin read" on public.admin_simulations;
drop policy "simulated_orders admin read" on public.simulated_orders;
drop policy "simulated_stock_offsets admin read" on public.simulated_stock_offsets;
-- The held rows stand on their own: no links into public (emptying public, as a restore does, must
-- not empty them too) and no triggers.
alter table public.admin_order_log drop constraint admin_order_log_admin_id_fkey;
alter table public.voided_orders drop constraint voided_orders_voided_by_fkey;
alter table public.admin_simulations drop constraint admin_simulations_created_by_fkey;
drop trigger admin_simulations_set_updated_at on public.admin_simulations;

alter table public.admin_order_log set schema import_hold;
alter table public.voided_orders set schema import_hold;
alter table public.admin_simulations set schema import_hold;
alter table public.simulated_orders set schema import_hold;
alter table public.simulated_stock_offsets set schema import_hold;

-- The owner's settings (the owner tools' keys as saved, and when the simulator last reported in):
-- one row.
create table import_hold.owner_settings (
  id boolean primary key default true check (id),
  settings jsonb not null,
  moved_at timestamptz not null default now()
);
insert into import_hold.owner_settings (settings)
select (s.settings - 'freshness_promise') || jsonb_build_object('sim_worker_seen_at', s.sim_worker_seen_at)
  from public.admin_settings s where s.id;

revoke all on schema import_hold from public, anon, authenticated, service_role;
revoke all on all tables in schema import_hold from public, anon, authenticated, service_role;
revoke all on all sequences in schema import_hold from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke all on schema import_hold from ai_service';
    execute 'revoke all on all tables in schema import_hold from ai_service';
    execute 'revoke all on all sequences in schema import_hold from ai_service';
    execute 'revoke all on table public.owners from ai_service';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Settings: only the shared keys stay
-- ---------------------------------------------------------------------------
create or replace function public.admin_setting_defaults()
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'freshness_promise', true            -- 10-minute and 2-day: promise and pick by the categories' freshness days
  );
$$;

create or replace function public.admin_settings_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.admin_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.admin_settings where id;
  return public.admin_setting_defaults() || coalesce(v.settings, '{}'::jsonb);
end;
$$;

create or replace function public.admin_settings_set(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_clean jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Only known keys, each with the type of its default; only known keys are kept.
  select coalesce(jsonb_object_agg(k, p_settings->k), '{}'::jsonb) into v_clean
    from jsonb_object_keys(coalesce(p_settings, '{}'::jsonb)) k
   where public.admin_setting_defaults() ? k
     and jsonb_typeof(p_settings->k) = jsonb_typeof(public.admin_setting_defaults()->k);
  update public.admin_settings
     set settings = (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
                       from jsonb_each(settings || v_clean) e where public.admin_setting_defaults() ? e.key),
         updated_at = now(), updated_by = auth.uid()
   where id;
  return public.admin_settings_get();
end;
$$;

update public.admin_settings
   set settings = (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
                     from jsonb_each(settings) e where public.admin_setting_defaults() ? e.key);
alter table public.admin_settings drop column sim_worker_seen_at;

-- ---------------------------------------------------------------------------
-- The owner tools' functions leave the public schema
-- ---------------------------------------------------------------------------
-- Simulated-stock balancing
drop trigger stock_movements_simulated on public.stock_movements;
drop function public.stock_movements_simulated();
drop function public.clear_simulated_stock(uuid);
drop function public.balance_simulated_stock(uuid, boolean, text);
drop function public.sim_absorb_movement(uuid, text, uuid);
drop function public.restate_stock_balances(uuid, uuid, timestamptz);
-- Create
drop function public.admin_create_order(uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, boolean, text);
drop function public.admin_create_order_base(uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, boolean, text);
drop function public.create_order_as_admin(uuid, uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, timestamptz, boolean, text, uuid);
-- Edit
drop function public.admin_update_order(uuid, jsonb, jsonb, jsonb, uuid, boolean, text);
drop function public.admin_update_order_silent(uuid, jsonb, jsonb, jsonb, uuid, boolean, text);
drop function public.admin_update_order_tickets(uuid, jsonb, jsonb, jsonb, uuid, boolean, text);
drop function public.admin_update_order_base(uuid, jsonb, jsonb, jsonb, boolean, boolean, text);
-- Void and unvoid
drop function public.admin_void_order(uuid, text);
drop function public.admin_void_simulated();
drop function public.void_order_as_admin(uuid, uuid, text, boolean);
drop function public.void_order_as_admin_base(uuid, uuid, text, boolean);
drop function public.admin_unvoid_order(uuid);
drop function public.admin_unvoid_order_base(uuid);
-- Simulations
drop function public.admin_start_simulation(jsonb);
drop function public.admin_start_simulation_base(jsonb);
drop function public.admin_stop_simulation(uuid);
drop function public.sim_run_step(uuid, jsonb);
drop function public.sim_run_step_base(uuid, jsonb);
drop function public.sim_worker_heartbeat();
drop function public.sim_set_plan(uuid, jsonb);
drop function public.sim_fail(uuid, text);
drop function public.sim_reference(text);
-- Helpers only they used
drop function public.act_as(uuid);
drop function public.admin_log(text, uuid, text, jsonb, jsonb, jsonb, text, uuid);
drop function public.admin_pick_products(uuid, text, integer);
drop function public.jsonb_changes(jsonb, jsonb);

-- ---------------------------------------------------------------------------
-- Every order counts as real
-- ---------------------------------------------------------------------------

-- The register logs every change of inventory.quantity.
create or replace function public.inventory_log_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_delta integer := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
begin
  if v_delta = 0 then
    return null;
  end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, note, actor_id)
  values (new.store_id, new.product_id,
          coalesce(nullif(current_setting('ration.stock_kind', true), ''), case when tg_op = 'INSERT' then 'opening' else 'adjustment' end),
          v_delta, new.quantity,
          nullif(current_setting('ration.stock_cost', true), '')::bigint,
          nullif(current_setting('ration.stock_ref', true), ''),
          nullif(current_setting('ration.stock_note', true), ''),
          auth.uid());
  return null;
end;
$$;

-- Picking (stock out) as in 0041: every line, order lines included, goes through the batches.
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  v_days integer;
  b record;
  a record;
begin
  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind = 'intake' and (v_code is not null or v_expiry is not null) then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
      values (new.store_id, new.product_id, coalesce(v_code, 'Received ' || to_char(new.created_at, 'YYYY-MM-DD')), v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at)
      returning id into v_batch;
      update public.stock_batches set quantity_left = quantity_left + new.quantity where id = v_batch;
      insert into public.batch_allocations (movement_id, batch_id, quantity) values (new.id, v_batch, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind = 'return' and new.reference is not null then
      -- Goods coming back from an order go back to the batches that order took them from.
      for a in
        select x.batch_id, -sum(x.quantity)::int as taken
          from public.batch_allocations x join public.stock_movements m on m.id = x.movement_id
         where m.reference = new.reference and m.store_id = new.store_id and m.product_id = new.product_id and m.id <> new.id
         group by x.batch_id having -sum(x.quantity) > 0
         order by max(x.created_at) desc
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.taken);
        perform public.batch_move(a.batch_id, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    if v_left > 0 then
      perform public.batch_move(coalesce(v_batch, public.stock_pool(new.store_id, new.product_id)), new.id, v_left);
    end if;
    return null;
  end if;

  -- Out: the named batch first, then active batches, first to expire first (no expiry last). Order
  -- lines put batches that would break the freshness promise last.
  if new.kind = 'sale' and (select kind from public.stores where id = new.store_id) in ('dark_store', 'godown') then
    v_days := public.product_freshness_days(new.product_id);
  end if;
  v_left := -new.quantity;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < current_date + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < current_date + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;

-- Delivered orders (complete my basket, the ration plan).
create or replace function public.real_delivered_orders(p_since timestamptz)
returns table (id uuid, user_id uuid, store_id uuid, delivered_at timestamptz) language sql stable security definer set search_path = public as $$
  select o.id, o.user_id, o.store_id, coalesce(o.delivered_at, o.created_at)
    from public.orders o
   where o.status = 'delivered' and o.created_at >= p_since;
$$;

-- Admin: approve (the change is made now) or reject. The person who prepared it cannot approve it.
-- The ticket's log keeps the order as it was before and after an approved change.
create or replace function public.admin_decide_order_edit(p_edit_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.support_order_edits%rowtype;
  v_order public.orders%rowtype;
  v_ticket_number text;
  v_before jsonb;
  v_stock_before jsonb;
  v_after jsonb;
  v_details jsonb := jsonb_build_object('edit_id', p_edit_id, 'approved', p_approve, 'note', p_note);
  l record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.support_order_edits where id = p_edit_id for update;
  if not found or v.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if v.requested_by = auth.uid() then
    raise exception 'SELF_APPROVAL' using errcode = 'P0001';
  end if;

  if p_approve then
    select * into v_order from public.orders where id = v.order_id for update;
    if not found then
      raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
    end if;
    -- The order must still be as the agent saw it.
    if exists (select 1 from jsonb_array_elements(v.lines) e left join public.order_items i on i.id = (e->>'item_id')::uuid
                where i.id is null or i.quantity <> (e->>'from')::int) then
      raise exception 'STALE_EDIT' using errcode = 'P0001';
    end if;
    perform set_config('ration.silent', 'on', true);
    v_ticket_number := (select ticket_number from public.support_tickets where id = v.ticket_id);
    v_before := public.admin_order_snapshot(v.order_id);
    v_stock_before := public.order_stock_rows(v.order_id);

    for l in select (e->>'item_id')::uuid as item_id, (e->>'to')::int as qty from jsonb_array_elements(v.lines) e loop
      update public.order_items
         set original_quantity = coalesce(original_quantity, quantity),
             change = case when l.qty = 0 then 'removed' else 'reduced' end
       where id = l.item_id;
      perform public.set_line_amounts(l.item_id, l.qty);
    end loop;
    -- Totals follow the lines; the fees stay as they were.
    update public.orders o
       set subtotal = x.subtotal, total = greatest(0, x.subtotal - o.discount) + o.delivery_fee + o.handling_fee + o.tip
      from (select coalesce(sum(line_total), 0) as subtotal from public.order_items where order_id = v.order_id) x
     where o.id = v.order_id;
    update public.payments p set amount = o.total from public.orders o where o.id = v.order_id and p.order_id = o.id and p.status = 'created';

    -- Stock: reservations always follow; a delivered order's items go back naming the ticket.
    perform public.apply_order_stock_change(v_stock_before, public.order_stock_rows(v.order_id), true,
                                            v_order.order_number, 'Support ticket ' || v_ticket_number);

    perform public.record_ticket_change(v.order_id, v.ticket_id, v_before);
    v_after := public.admin_order_snapshot(v.order_id);
    v_details := v_details || jsonb_build_object('order_id', v.order_id, 'order_number', v_order.order_number,
                                                 'stock_register_updated', v_order.status = 'delivered',
                                                 'before', v_before, 'after', v_after);
  end if;

  update public.support_order_edits
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(),
         decided_note = nullif(trim(p_note), ''), decided_at = now()
   where id = p_edit_id;
  perform public.support_ticket_reopen_if_free(v.ticket_id);
  perform public.support_log(v.ticket_id, 'order_edit_decided', v_details);
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (v.ticket_id, auth.uid(), 'system',
          case when p_approve then 'Order change approved and made.' else 'Order change rejected.' end || coalesce(' ' || nullif(trim(p_note), ''), ''), true);
end;
$$;

update public.metric_definitions set definition = 'Orders delivered in the period (by delivery time).' where key = 'orders';

-- While a position is held (hold_until in the future), the rider's own phone does not overwrite it.
alter table public.rider_locations rename column sim_until to hold_until;

create or replace function public.rider_update_location(p_lat double precision, p_lng double precision, p_heading real default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.rider_locations (rider_id, lat, lng, heading)
  values (auth.uid(), p_lat, p_lng, p_heading)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now()
   where rider_locations.hold_until is null or rider_locations.hold_until < now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Report cores with order lists
-- ---------------------------------------------------------------------------
-- Each core holds its report's logic and takes two lists of order ids: p_exclude (leave these out)
-- and p_only (only these). Null means no list. Rows that belong to an order (its lines, payments,
-- refunds, stock lines, tickets, freshness flags) follow their order; with p_only, rows and figures
-- that belong to no order (low stock, customers, write-offs, expiring batches, out-of-stock items
-- people looked for, overdue purchase orders) are left out. Only the database owner and services
-- with database access run the cores; the public functions keep their checks and pass no lists. A
-- core answers as the person in request.jwt.claim.sub where its report depends on who asks (the
-- dashboard).

-- Whether an order passes the lists. A null entry in a list never matches.
create or replace function public.report_order_passes(p_order_id uuid, p_exclude uuid[], p_only uuid[])
returns boolean language sql immutable as $$
  select (p_exclude is null or not coalesce(p_order_id = any (p_exclude), false))
     and (p_only is null or coalesce(p_order_id = any (p_only), false));
$$;

-- Without a location: admins see everything, staff the locations they work at.
create or replace function public.report_staff_dashboard_core(p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select id from public.stores
     where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)
  )
  select jsonb_build_object(
    'active_orders', (select count(*) from public.orders o where o.status in ('placed','accepted','packing','ready','picked_up','out_for_delivery') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'orders_today', (select count(*) from public.orders o where o.created_at >= date_trunc('day', now()) and o.status not in ('cancelled','pending_payment') and o.store_id in (select id from s)
                        and public.report_order_passes(o.id, p_exclude, p_only)),
    'revenue_today', (select coalesce(sum(o.total), 0) from public.orders o where o.created_at >= date_trunc('day', now()) and o.status not in ('cancelled','pending_payment','refunded') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'delivered_today', (select count(*) from public.orders o where o.delivered_at >= date_trunc('day', now()) and o.store_id in (select id from s)
                           and public.report_order_passes(o.id, p_exclude, p_only)),
    -- Not about orders: none with p_only.
    'low_stock', case when p_only is null then (select count(*) from public.inventory where quantity - reserved <= 5 and store_id in (select id from s)) end,
    'customers', case when p_only is null and public.is_admin() then (select count(*) from public.profiles where role = 'customer') end
  );
$$;

create or replace function public.staff_dashboard(p_store_id uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_admin()
                or (public.current_role() = 'store_staff'
                    and exists (select 1 from public.stores where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)))
              then public.report_staff_dashboard_core(p_store_id, null, null) end;
$$;

create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
begin
  return (
    with o as (
      select o.* from public.orders o
       where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), lines as (
      select o.store_id, i.product_id, i.quantity, i.line_total, c.unit_cost
        from o join public.order_items i on i.order_id = o.id
        left join public.order_item_costs c on c.order_item_id = i.id
       where i.quantity > 0
    ), refunds as (
      select o.store_id,
             coalesce((select sum(sr.amount) from public.support_refunds sr where sr.order_id = o.id), 0)
             + coalesce((select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id
                          where p.order_id = o.id and r.status = 'processed'
                            and not exists (select 1 from public.support_refunds sr where sr.refund_id = r.id)), 0) as amount
        from o
    ), writeoffs as (
      -- Not about orders: none with p_only.
      select m.store_id, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, sum(-m.quantity)::int as units
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind = 'damage' and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
         and p_only is null
       group by m.store_id
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             (select count(*) from o where o.store_id = s.id) as orders,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id) as item_sales,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as costed_sales,
             (select coalesce(sum(unit_cost * quantity), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as cogs,
             (select coalesce(sum(delivery_fee + handling_fee), 0) from o where o.store_id = s.id) as fees,
             (select coalesce(sum(tip), 0) from o where o.store_id = s.id) as tips,
             (select coalesce(sum(discount), 0) from o where o.store_id = s.id) as discounts,
             (select coalesce(sum(amount), 0) from refunds r where r.store_id = s.id) as refunds,
             coalesce((select value from writeoffs w where w.store_id = s.id), 0) as write_offs
        from public.stores s
       where (p_store_id is null or s.id = p_store_id)
    ), items as (
      select l.product_id, sum(l.quantity)::int as units, sum(l.line_total) as sales, sum(l.unit_cost * l.quantity) as cost,
             sum(l.line_total) - sum(l.unit_cost * l.quantity) as margin
        from lines l where l.unit_cost is not null group by l.product_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object(
          'store_id', ps.store_id, 'name', ps.name, 'code', ps.code, 'kind', ps.kind, 'orders', ps.orders,
          'item_sales', ps.item_sales, 'cogs', ps.cogs, 'gross_margin', ps.costed_sales - ps.cogs,
          'margin_pct', case when ps.costed_sales > 0 then round((ps.costed_sales - ps.cogs) * 100.0 / ps.costed_sales, 1) end,
          'cost_coverage_pct', case when ps.item_sales > 0 then round(ps.costed_sales * 100.0 / ps.item_sales, 1) end,
          'fees', ps.fees, 'tips', ps.tips, 'discounts', ps.discounts, 'refunds', ps.refunds, 'write_offs', ps.write_offs,
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0), '[]'::jsonb),
      'top_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                 'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin desc)
                               from (select * from items order by margin desc limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb),
      'bottom_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                    'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin)
                                  from (select * from items order by margin limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_margin_report(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_admin_margin_report_core(p_from, p_to, p_store_id, null, null);
end;
$$;

-- What needs a person now. Each kind: {kind, title, count, examples: [{label, href}]}.
create or replace function public.report_admin_control_room_core(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  r record;
begin
  for r in
    -- 10-minute orders late or close to their promise
    select 'late_orders' as kind, 'Orders late or about to be late' as title, count(*) as n,
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · ' || x.status || ' · ' || case when x.promised_at < now() then 'late by ' || ceil(extract(epoch from now() - x.promised_at) / 60) || ' min' else 'due in ' || ceil(extract(epoch from x.promised_at - now()) / 60) || ' min' end,
                                       'href', '/orders/' || x.id) order by x.promised_at) filter (where x.rn <= 5), '[]') as ex
      from (select o.*, row_number() over (order by o.promised_at) as rn from public.orders o
             where o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.promised_at is not null
               and o.promised_at < now() + interval '3 minutes' and o.channel = 'ten_min'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'b2b_waiting', 'B2B orders waiting for the shop', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · answer by ' || to_char(x.respond_by at time zone 'Asia/Kolkata', 'HH24:MI'), 'href', '/orders/' || x.id) order by x.respond_by) filter (where x.rn <= 5), '[]')
      from (select o.*, row_number() over (order by o.respond_by) as rn from public.orders o
             where o.status = 'awaiting_confirmation' and o.respond_by < now() + interval '30 minutes'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'no_riders', 'Open 10-minute orders but no rider online', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', s.name || ' · ' || s.open_orders || ' open order(s)', 'href', '/orders')) filter (where true), '[]')
      from (select st.name, (select count(*) from public.orders o where o.store_id = st.id and o.status in ('placed', 'accepted', 'packing', 'ready') and o.rider_id is null
                                and public.report_order_passes(o.id, p_exclude, p_only)) as open_orders
              from public.stores st where st.kind = 'dark_store' and st.is_open) s
     where s.open_orders > 0 and not exists (select 1 from public.rider_locations rl where rl.is_online and rl.updated_at > now() - interval '10 minutes')
    union all
    select 'wanted_out', 'Out of stock and customers looked for it today', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', x.name || ' · ' || x.store || ' · ' || x.views || ' view(s)', 'href', '/reports/unmet-demand') order by x.views desc) filter (where x.rn <= 5), '[]')
      from (select p.name, st.name as store, count(*) as views, row_number() over (order by count(*) desc) as rn
              from public.analytics_events e join public.products p on p.id = e.product_id join public.stores st on st.id = e.store_id
              join public.inventory i on i.store_id = e.store_id and i.product_id = e.product_id
             where e.event = 'product_view' and e.created_at > now() - interval '24 hours' and i.quantity - i.reserved <= 0
               and p_only is null  -- not about orders: none with p_only (so too expiring batches and purchase orders)
             group by p.name, st.name) x
    union all
    select 'expiring', 'Batches expiring within 2 days', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', p.name || ' · ' || b.quantity_left || ' left · ' || to_char(b.expiry_date, 'DD Mon'), 'href', '/stock/batches') order by b.expiry_date) filter (where true), '[]')
      from public.stock_batches b join public.products p on p.id = b.product_id
     where b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= current_date + 2 and p_only is null
    union all
    select 'cant_find', 'Items pickers could not find', count(distinct (f.store_id, f.product_id)),
           coalesce(jsonb_agg(distinct jsonb_build_object('label', p.name, 'href', '/stock/checks')) filter (where true), '[]')
      from public.pick_failures f join public.products p on p.id = f.product_id
     where f.resolved_at is null and public.report_order_passes(f.order_id, p_exclude, p_only)
    union all
    select 'po_overdue', 'Purchase orders overdue', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', po.po_number || ' · ' || s.name || ' · expected ' || to_char(po.expected_at, 'DD Mon'), 'href', '/buying/orders') order by po.expected_at) filter (where true), '[]')
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.status in ('sent', 'partly_received') and po.expected_at < current_date and p_only is null
    union all
    select 'approvals', 'Waiting for an admin''s approval',
           (select count(*) from public.support_approvals a
             where a.status = 'pending'
               and public.report_order_passes((select t.order_id from public.support_tickets t where t.id = a.ticket_id), p_exclude, p_only))
           + (select count(*) from public.support_order_edits e where e.status = 'pending' and public.report_order_passes(e.order_id, p_exclude, p_only)),
           jsonb_build_array(jsonb_build_object('label', 'Refunds and order changes', 'href', '/support/approvals'))
    union all
    select 'tickets_overdue', 'Support tickets past their first-response time', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', t.ticket_number, 'href', '/support/' || t.id) order by t.first_response_due) filter (where true), '[]')
      from public.support_tickets t
     where t.status = 'new' and t.first_response_at is null and t.first_response_due < now()
       and public.report_order_passes(t.order_id, p_exclude, p_only)
    union all
    select 'unpaid', 'Orders waiting for online payment over 15 minutes', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || o.order_number, 'href', '/orders/' || o.id)) filter (where true), '[]')
      from public.orders o
     where o.status = 'pending_payment' and o.created_at < now() - interval '15 minutes'
       and public.report_order_passes(o.id, p_exclude, p_only)
  loop
    if r.n > 0 then
      v := v || jsonb_build_object('kind', r.kind, 'title', r.title, 'count', r.n,
                                   'examples', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r.ex) e limit 5) z));
    end if;
  end loop;

  -- Orders sent with less freshness than promised (last 24 hours).
  select count(*) as n,
         coalesce(jsonb_agg(jsonb_build_object('label', coalesce('#' || f.reference || ' · ', '') || p.name || ' · expires ' || to_char(f.expiry_date, 'DD Mon')
                                                 || ' (promise ' || f.promised_days || ' d)',
                                               'href', coalesce('/orders/' || o.id, '/stock/batches')) order by f.created_at desc) filter (where f.rn <= 5), '[]') as ex
    into r
    from (select fb.*, row_number() over (order by fb.created_at desc) as rn from public.freshness_breaches fb
           where fb.created_at > now() - interval '24 hours'
             and public.report_order_passes((select x.id from public.orders x where x.order_number = fb.reference), p_exclude, p_only)) f
    join public.products p on p.id = f.product_id
    left join public.orders o on o.order_number = f.reference;
  if r.n > 0 then
    v := v || jsonb_build_array(jsonb_build_object('kind', 'freshness', 'title', 'Sent with less freshness than promised', 'count', r.n, 'examples', r.ex));
  end if;
  return jsonb_build_object('at', now(), 'items', v);
end;
$$;

create or replace function public.admin_control_room()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_admin_control_room_core(null, null);
end;
$$;
drop function public.admin_control_room_base();

-- Reorder suggestions (a fixed formula; a person decides). Sales are the stock register's sale and
-- return lines of the last 28 days; with lists, only the lines of the orders that pass them.
create or replace function public.report_admin_reorder_suggestions_core(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2,
  p_exclude uuid[] default null, p_only uuid[] default null
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - interval '28 days';
begin
  return query
  with sold as (
    -- Sales, net of returns.
    select m.product_id, -sum(m.quantity)::numeric as units
      from public.stock_movements m
     where m.store_id = p_store_id and m.kind in ('sale', 'return') and m.created_at >= v_from
       and ((p_exclude is null and p_only is null)
            or public.report_order_passes((select x.id from public.orders x where x.order_number = m.reference), p_exclude, p_only))
     group by m.product_id
  ), outage as (
    -- Hours out of stock in the window, so slow sales while out are not read as low demand.
    select o.product_id, sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 86400.0 as days_out
      from public.stock_outages o where o.store_id = p_store_id and coalesce(o.ended_at, now()) > v_from group by o.product_id
  ), ordered as (
    select l.product_id, sum(greatest(0, l.quantity_ordered - l.quantity_received - l.quantity_rejected))::int as qty
      from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id
     where po.store_id = p_store_id and po.status in ('draft', 'sent', 'partly_received') group by l.product_id
  ), base as (
    select i.product_id, (i.quantity - i.reserved) as available, coalesce(od.qty, 0) as on_order,
           greatest(1, 28 - least(27, coalesce(ou.days_out, 0)))::numeric as days_in,
           coalesce(sd.units, 0) as units,
           sp.supplier_id, s.name as supplier, coalesce(s.lead_time_days, 2) as lead, coalesce(sp.case_size, 1) as case_size,
           coalesce(sp.min_order_qty, 1) as moq, coalesce(sp.last_price, (select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = i.product_id)) as price
      from public.inventory i
      left join sold sd on sd.product_id = i.product_id
      left join outage ou on ou.product_id = i.product_id
      left join ordered od on od.product_id = i.product_id
      left join public.supplier_products sp on sp.product_id = i.product_id and sp.is_preferred
      left join public.suppliers s on s.id = sp.supplier_id
     where i.store_id = p_store_id and i.listed and coalesce(sd.units, 0) > 0
  ), calc as (
    select b.*, b.units / b.days_in as daily,
           greatest(0, ceil((b.units / b.days_in) * (b.lead + p_cover_days + p_safety_days)) - (b.available + b.on_order))::int as need
      from base b
  ), sized as (
    select c.*, case when c.need <= 0 then 0 else greatest(c.moq, (ceil(c.need::numeric / c.case_size) * c.case_size)::int) end as qty,
           case when c.daily > 0 then round(c.available / c.daily, 1) end as left_days
      from calc c
  ), ranked as (
    select z.*, sum(coalesce(z.price, 0) * z.qty) over (order by z.left_days nulls last, z.product_id) as running
      from sized z where z.qty > 0
  )
  select r.product_id, p.item_code, p.name, p.unit_label, r.supplier_id, r.supplier, r.available, r.on_order,
         round(r.daily, 2), r.days_in::int, r.lead, r.left_days, r.qty, r.price, coalesce(r.price, 0) * r.qty,
         p_budget is null or r.running <= p_budget,
         format('Sells %s a day (over %s days in stock); %s available, %s on order; covers lead time %s d + %s d + %s d buffer%s',
                round(r.daily, 1), r.days_in::int, r.available, r.on_order, r.lead, p_cover_days, p_safety_days,
                case when r.supplier_id is null then '. No preferred supplier set' else '' end)
    from ranked r join public.products p on p.id = r.product_id
   order by r.left_days nulls last, p.name;
end;
$$;

create or replace function public.admin_reorder_suggestions(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query select * from public.report_admin_reorder_suggestions_core(p_store_id, p_budget, p_cover_days, p_safety_days, null, null);
end;
$$;

-- No app role runs a core or its helper.
revoke execute on function public.report_order_passes(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.report_staff_dashboard_core(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.report_admin_margin_report_core(date, date, uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.report_admin_control_room_core(uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[]) from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_order_passes(uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_staff_dashboard_core(uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_admin_margin_report_core(date, date, uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_admin_control_room_core(uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[]) from ai_service';
  end if;
end $$;
