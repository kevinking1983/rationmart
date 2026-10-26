-- Admins choose whether automatic assignment may give them deliveries (while they are online in the
-- RATION Delivery app, like any rider). Tickets work through the console's heartbeat (0025).

create table public.admin_auto_work (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  deliveries boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.admin_auto_work enable row level security;
create policy "admin_auto_work self read" on public.admin_auto_work for select using (user_id = auth.uid() or public.is_admin());

create or replace function public.admin_set_auto_deliveries(p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.admin_auto_work (user_id, deliveries) values (auth.uid(), coalesce(p_on, false))
  on conflict (user_id) do update set deliveries = excluded.deliveries, updated_at = now();
  return coalesce(p_on, false);
end;
$$;

-- Automatic assignment also considers admins who opted in.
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
  join public.profiles p on p.id = rl.rider_id
   and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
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
