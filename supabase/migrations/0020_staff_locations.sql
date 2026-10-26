-- Store staff work only at the RATION locations they are assigned to (store_members, role
-- 'staff'), and have no stock access: stock at dark stores and godowns is changed only by admins,
-- or by support agents through a ticket (0021). Retailer staff keep managing their own shop.
-- Also stops staff reading every customer's profile, address, wallet and order.

-- A shop's own delivery partners (0022) are members too, without access to the shop's area.
alter table public.store_members drop constraint store_members_role_check;
alter table public.store_members add constraint store_members_role_check check (role in ('owner', 'staff', 'delivery'));

-- Owner or staff of the location (RATION staff at a dark store or godown, or a retailer's people).
create or replace function public.is_store_member(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_members where store_id = p_store_id and user_id = auth.uid() and role in ('owner', 'staff'));
$$;

create or replace function public.can_work_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_store_member(p_store_id);
$$;

-- RATION store staff assigned to this location, or an admin.
create or replace function public.is_location_staff(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.current_role() = 'store_staff' and public.is_store_member(p_store_id));
$$;

-- People a staff member or retailer may see: their colleagues, the customers and riders of their
-- locations' orders, and riders (to assign one).
create or replace function public.can_see_person(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_members a join public.store_members b on b.store_id = a.store_id
                  where a.user_id = auth.uid() and a.role in ('owner', 'staff') and b.user_id = p_user_id)
      or exists (select 1 from public.orders o
                  where (o.user_id = p_user_id or o.rider_id = p_user_id) and public.is_store_member(o.store_id))
      or (public.current_role() = 'store_staff' and (select role from public.profiles where id = p_user_id) = 'rider');
$$;

-- ---------------------------------------------------------------------------
-- Read rules: "any staff" becomes "staff of that location" (admins and support keep theirs)
-- ---------------------------------------------------------------------------
drop policy "orders read" on public.orders;
create policy "orders read" on public.orders for select
  using (user_id = auth.uid() or rider_id = auth.uid() or public.can_work_store(store_id));

drop policy "order_items read" on public.order_items;
create policy "order_items read" on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or o.rider_id = auth.uid() or public.can_work_store(o.store_id))));

drop policy "order_events read" on public.order_events;
create policy "order_events read" on public.order_events for select
  using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or o.rider_id = auth.uid() or public.can_work_store(o.store_id))));

drop policy "payments read" on public.payments;
create policy "payments read" on public.payments for select
  using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.can_work_store(o.store_id))));

drop policy "refunds read" on public.refunds;
create policy "refunds read" on public.refunds for select
  using (exists (select 1 from public.payments p join public.orders o on o.id = p.order_id
                  where p.id = payment_id and (o.user_id = auth.uid() or public.is_admin())));

drop policy "profiles self read" on public.profiles;
create policy "profiles self read" on public.profiles for select
  using (id = auth.uid() or public.is_admin() or public.can_see_person(id));

drop policy "addresses staff read" on public.addresses;
create policy "addresses admin read" on public.addresses for select using (public.is_admin());

drop policy "business_profiles staff read" on public.business_profiles;
create policy "business_profiles admin read" on public.business_profiles for select using (public.is_admin());

drop policy "wallet read" on public.wallet_transactions;
create policy "wallet read" on public.wallet_transactions for select using (user_id = auth.uid() or public.is_admin());

drop policy "redemptions self read" on public.coupon_redemptions;
create policy "redemptions self read" on public.coupon_redemptions for select using (user_id = auth.uid() or public.is_admin());

drop policy "waitlist self read" on public.waitlist;
create policy "waitlist self read" on public.waitlist for select using (user_id = auth.uid() or public.is_admin());

drop policy "order_rider_declines staff read" on public.order_rider_declines;
create policy "order_rider_declines admin read" on public.order_rider_declines for select using (public.is_admin());

drop policy "cash_handovers staff read" on public.cash_handovers;
create policy "cash_handovers read" on public.cash_handovers for select
  using (rider_id = auth.uid() or public.is_location_staff(store_id));

-- Stock history: admins and support agents; retailers for their own shop. Not RATION store staff.
drop policy "stock_movements staff read" on public.stock_movements;
create policy "stock_movements read" on public.stock_movements for select
  using (public.is_support() or (public.current_role() = 'partner' and public.is_store_member(store_id)));

drop policy "store_members self read" on public.store_members;
create policy "store_members read" on public.store_members for select
  using (user_id = auth.uid() or public.is_admin() or public.is_store_member(store_id));

drop policy "rider_locations customer read" on public.rider_locations;
create policy "rider_locations read" on public.rider_locations for select
  using (rider_id = auth.uid() or public.is_admin()
      or exists (select 1 from public.orders o
                  where o.rider_id = rider_locations.rider_id and o.status in ('picked_up', 'out_for_delivery')
                    and (o.user_id = auth.uid() or public.can_work_store(o.store_id))));

-- ---------------------------------------------------------------------------
-- Staff actions: only at their locations
-- ---------------------------------------------------------------------------
create or replace function public.staff_advance_order(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_admin() and public.order_status_step(p_status) is distinct from public.order_status_step(v_order.status) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

create or replace function public.staff_assign_rider(p_order_id uuid, p_rider_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_location_staff((select store_id from public.orders where id = p_order_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_rider_id is not null and not exists (select 1 from public.profiles where id = p_rider_id and role = 'rider') then
    raise exception 'NOT_A_RIDER' using errcode = 'P0001';
  end if;
  update public.orders set rider_id = p_rider_id where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, (select status from public.orders where id = p_order_id),
    case when p_rider_id is null then 'Rider unassigned' else 'Rider assigned' end, auth.uid());
end;
$$;

create or replace function public.staff_cancel_order(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_location_staff((select store_id from public.orders where id = p_order_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.cancel_order(p_order_id, auth.uid(), coalesce(p_reason, 'Cancelled by store'), false);
end;
$$;

-- Without a location: admins see everything, staff the locations they work at.
create or replace function public.staff_dashboard(p_store_id uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select id from public.stores
     where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)
  )
  select case when public.is_admin() or (public.current_role() = 'store_staff' and exists (select 1 from s)) then jsonb_build_object(
    'active_orders', (select count(*) from public.orders where status in ('placed','accepted','packing','ready','picked_up','out_for_delivery') and store_id in (select id from s)),
    'orders_today', (select count(*) from public.orders where created_at >= date_trunc('day', now()) and status not in ('cancelled','pending_payment') and store_id in (select id from s)),
    'revenue_today', (select coalesce(sum(total), 0) from public.orders where created_at >= date_trunc('day', now()) and status not in ('cancelled','pending_payment','refunded') and store_id in (select id from s)),
    'delivered_today', (select count(*) from public.orders where delivered_at >= date_trunc('day', now()) and store_id in (select id from s)),
    'low_stock', (select count(*) from public.inventory where quantity - reserved <= 5 and store_id in (select id from s)),
    'customers', case when public.is_admin() then (select count(*) from public.profiles where role = 'customer') end
  ) else null end;
$$;

create or replace function public.staff_record_handover(p_store_id uuid, p_rider_id uuid, p_amount bigint, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note)
  values (p_store_id, p_rider_id, p_amount, auth.uid(), nullif(trim(p_note), '')) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.cash_reconciliation(p_day date default null, p_store_id uuid default null)
returns table (rider_id uuid, rider_name text, rider_phone text, orders integer, cash_collected bigint, upi_collected bigint, cash_handed_over bigint, cash_due bigint)
language sql stable security definer set search_path = public as $$
  with d as (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) as day),
  coll as (
    select p.collected_by as rider_id, count(*)::integer as orders,
           coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0)::bigint as cash,
           coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0)::bigint as upi
      from public.payments p join public.orders o on o.id = p.order_id, d
     where p.provider = 'cod' and p.collected_at is not null
       and (p.collected_at at time zone 'Asia/Kolkata')::date = d.day
       and (p_store_id is null or o.store_id = p_store_id) and public.is_location_staff(o.store_id)
     group by p.collected_by
  ),
  hand as (
    select h.rider_id, sum(h.amount)::bigint as amount
      from public.cash_handovers h, d
     where (h.created_at at time zone 'Asia/Kolkata')::date = d.day and (p_store_id is null or h.store_id = p_store_id)
       and public.is_location_staff(h.store_id)
     group by h.rider_id
  )
  select r.id, r.full_name, r.phone, coalesce(c.orders, 0), coalesce(c.cash, 0), coalesce(c.upi, 0), coalesce(h.amount, 0),
         coalesce(c.cash, 0) - coalesce(h.amount, 0)
    from public.profiles r
    left join coll c on c.rider_id = r.id
    left join hand h on h.rider_id = r.id
   where c.rider_id is not null or h.rider_id is not null
   order by r.full_name;
$$;

-- ---------------------------------------------------------------------------
-- Stock at RATION locations: admins only here (support agents through a ticket, 0021)
-- ---------------------------------------------------------------------------
create or replace function public.staff_record_stock(p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null, p_reference text default null, p_unit_cost bigint default null)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  return public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end);
end;
$$;

create or replace function public.staff_set_stock(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price_override bigint default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override)
  values (p_store_id, p_product_id, p_quantity, p_price_override)
  on conflict (store_id, product_id) do update
    set quantity = excluded.quantity, price_override = excluded.price_override, updated_at = now();
end;
$$;

create or replace function public.staff_transfer_stock(p_from_store uuid, p_to_store uuid, p_product_id uuid, p_quantity integer, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ref uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from_store = p_to_store or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stores where id in (p_from_store, p_to_store) and kind in ('dark_store', 'godown')) <> 2 then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  perform public.apply_stock_change(p_from_store, p_product_id, -p_quantity, 'transfer_out', v_ref::text, p_note);
  perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref::text, p_note);
  return v_ref;
end;
$$;

create or replace function public.staff_count_stock(p_store_id uuid, p_product_id uuid, p_counted integer, p_note text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_current integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  return public.apply_stock_change(p_store_id, p_product_id, p_counted - coalesce(v_current, 0), 'count', null, coalesce(p_note, 'Stock count'));
end;
$$;

-- ---------------------------------------------------------------------------
-- Assigning people to locations
-- ---------------------------------------------------------------------------
-- Test environment: testers.csv sets each tester's role at every start, so role changes made in
-- the console are queued for it too (written by the test-env start; code 000000 = role only,
-- never a new line).
create or replace function public.queue_tester_role(p_user_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.tester_codes (phone, role, name, code)
  select phone, case role when 'store_staff' then 'staff' else role::text end, full_name, '000000'
    from public.profiles where id = p_user_id and phone is not null
  on conflict (phone) do update set role = excluded.role, removed = false, created_at = now();
$$;
revoke execute on function public.queue_tester_role(uuid) from public, anon, authenticated;

-- Retailers: owner or staff, who become 'partner'. Dark stores and godowns: RATION store staff
-- (a customer account becomes store staff).
create or replace function public.admin_add_store_member(p_store_id uuid, p_phone text, p_role text default 'staff')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select * into v_user from public.profiles where phone = v_digits;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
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

-- Changing someone's role drops location links that no longer fit it.
create or replace function public.staff_set_role(p_user_id uuid, p_role public.user_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() <> 'admin' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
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

-- Adding store staff from People needs their location; retailer staff need their shop.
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
revoke execute on function public.admin_add_person(uuid, text, text, public.user_role, uuid, text) from public, anon, authenticated;
