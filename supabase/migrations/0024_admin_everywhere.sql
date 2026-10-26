-- Admins can do everything any role can, anywhere: work any shop's orders in the Partner area, and
-- use the RATION Delivery app themselves (claim, deliver, go online). Every action is recorded under
-- the admin's own account. Admins are never given deliveries or tickets automatically.

CREATE OR REPLACE FUNCTION public.rider_advance_order(p_order_id uuid, p_status order_status, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_current public.order_status;
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select status into v_current from public.orders where id = p_order_id and rider_id = auth.uid() for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not ((v_current = 'ready' and p_status = 'picked_up')
       or (v_current = 'picked_up' and p_status = 'out_for_delivery')
       or (v_current = 'out_for_delivery' and p_status = 'delivered')) then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    perform public.record_collection(p_order_id, null);
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$function$;

CREATE OR REPLACE FUNCTION public.rider_claim_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_active integer;
begin
  if public.current_role() not in ('rider', 'admin') then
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
$function$;

CREATE OR REPLACE FUNCTION public.rider_complete_delivery(p_order_id uuid, p_collected_via text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id and rider_id = auth.uid() and status = 'out_for_delivery') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.record_collection(p_order_id, p_collected_via);
  perform public.advance_order(p_order_id, 'delivered', auth.uid(), p_note);
end;
$function$;

CREATE OR REPLACE FUNCTION public.rider_decline_order(p_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status public.order_status;
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select status into v_status from public.orders where id = p_order_id and rider_id = auth.uid() for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_status not in ('accepted', 'packing', 'ready') then
    raise exception 'ALREADY_PICKED_UP' using errcode = 'P0001';
  end if;
  insert into public.order_rider_declines (order_id, rider_id, reason) values (p_order_id, auth.uid(), nullif(trim(p_reason), ''))
    on conflict do nothing;
  update public.orders set rider_id = null where id = p_order_id;
  perform public.append_order_event(p_order_id, v_status, 'Rider declined', auth.uid());
  perform public.auto_assign_rider(p_order_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.rider_set_online(p_online boolean, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_lat is not null and p_lng is not null then
    insert into public.rider_locations (rider_id, lat, lng, is_online)
    values (auth.uid(), p_lat, p_lng, p_online)
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, is_online = excluded.is_online, updated_at = now();
  else
    update public.rider_locations set is_online = p_online, updated_at = now() where rider_id = auth.uid();
    if not found and p_online then
      raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
    end if;
  end if;
  if p_online then
    perform public.assign_waiting_orders();
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rider_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.current_role() in ('rider', 'admin') then jsonb_build_object(
    'delivered_today', (select count(*) from public.orders where rider_id = auth.uid() and delivered_at >= date_trunc('day', now())),
    'tips_today', (select coalesce(sum(tip), 0) from public.orders where rider_id = auth.uid() and delivered_at >= date_trunc('day', now())),
    'cod_collected_today', (select coalesce(sum(total), 0) from public.orders where rider_id = auth.uid() and payment_method = 'cod' and delivered_at >= date_trunc('day', now())),
    'delivered_total', (select count(*) from public.orders where rider_id = auth.uid() and status = 'delivered'),
    'is_online', coalesce((select is_online from public.rider_locations where rider_id = auth.uid()), false)
  ) else null end;
$function$;

CREATE OR REPLACE FUNCTION public.rider_update_location(p_lat double precision, p_lng double precision, p_heading real DEFAULT NULL::real)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.rider_locations (rider_id, lat, lng, heading)
  values (auth.uid(), p_lat, p_lng, p_heading)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now();
end;
$function$;

-- An admin works any shop's orders.
CREATE OR REPLACE FUNCTION public.partner_advance_order(p_order_id uuid, p_status order_status, p_collected_via text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not public.can_work_store(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  -- With RATION delivery, a RATION rider takes over once the order is ready.
  if v_store.delivery_mode = 'ration' and public.order_status_step(p_status) > public.order_status_step('ready') then
    raise exception 'RATION_DELIVERS' using errcode = 'P0001';
  end if;
  if public.order_status_step(p_status) is distinct from public.order_status_step(v_order.status) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    perform public.record_collection(p_order_id, p_collected_via);
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), null);
end;
$function$;

-- An admin acting as a rider may take any location's orders.
create or replace function public.rider_serves_store(p_rider_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
           when (select role from public.profiles where id = p_rider_id) = 'admin' then true
           when exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery')
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           else not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer' and delivery_mode = 'self')
         end;
$$;
