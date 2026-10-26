-- A B2B shop's own delivery partners: riders linked to the shop (store_members role 'delivery'),
-- added by the shop's owner or staff. They use the RATION Delivery app and take only their
-- shop's orders, so customers get the same live tracking as with RATION riders. RATION's riders no
-- longer see or get orders from shops that deliver themselves.

-- Whether a rider may take an order from a location: a shop's own rider only from their shop(s);
-- RATION's riders from RATION locations and from shops whose orders RATION delivers.
create or replace function public.rider_serves_store(p_rider_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
           when exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery')
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           else not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer' and delivery_mode = 'self')
         end;
$$;

drop policy "orders rider pool read" on public.orders;
create policy "orders rider pool read" on public.orders for select
  using (public.current_role() = 'rider' and rider_id is null and status = 'ready' and public.rider_serves_store(auth.uid(), store_id));

drop policy "order_items rider pool read" on public.order_items;
create policy "order_items rider pool read" on public.order_items for select
  using (exists (select 1 from public.orders o
                  where o.id = order_id and public.current_role() = 'rider' and o.rider_id is null and o.status = 'ready'
                    and public.rider_serves_store(auth.uid(), o.store_id)));

create or replace function public.rider_claim_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.rider_serves_store(auth.uid(), (select store_id from public.orders where id = p_order_id)) then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  select count(*) into v_active from public.orders where rider_id = auth.uid() and status = any (public.rider_busy_statuses());
  if v_active >= 3 then
    raise exception 'TOO_MANY_ACTIVE' using errcode = 'P0001';
  end if;
  update public.orders set rider_id = auth.uid() where id = p_order_id and rider_id is null and status = 'ready';
  if not found then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, 'ready', 'Rider accepted', auth.uid());
end;
$$;

-- Automatic assignment picks only riders who may take the location's orders (a shop that
-- delivers itself gets its own riders).
create or replace function public.auto_assign_rider(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_rider uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.rider_id is not null or v_order.status not in ('packing', 'ready') then
    return null;
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  if not v_store.auto_assign_riders then
    return null;
  end if;

  select rl.rider_id into v_rider
  from public.rider_locations rl
  join public.profiles p on p.id = rl.rider_id and p.role = 'rider'
  where rl.is_online
    and rl.updated_at > now() - interval '10 minutes'
    and extensions.st_dwithin(rl.location, v_store.location, greatest(v_store.assign_radius_m, v_store.service_radius_m))
    and public.rider_serves_store(rl.rider_id, v_store.id)
    and not exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.status = any (public.rider_busy_statuses()))
    and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
  order by extensions.st_distance(rl.location, v_store.location),
           (select count(*) from public.orders o where o.rider_id = rl.rider_id and o.delivered_at >= date_trunc('day', now()))
  limit 1
  -- Two orders assigned at the same moment must not pick the same rider.
  for update of rl skip locked;

  if v_rider is null then
    return null;
  end if;
  update public.orders set rider_id = v_rider where id = p_order_id;
  perform public.append_order_event(p_order_id, v_order.status, 'Rider assigned automatically', null);
  return v_rider;
end;
$$;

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
revoke execute on function public.partner_add_delivery_partner(uuid, text, text, uuid) from public, anon, authenticated;

-- The shop removes a delivery partner; someone who no longer rides for any shop becomes an ordinary
-- account again.
create or replace function public.partner_remove_delivery_partner(p_store_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_store_member(p_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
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
