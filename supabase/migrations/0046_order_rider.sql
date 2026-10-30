-- The delivery partner on a customer's order, for the order page: shown from the moment a rider is
-- assigned. Only the order's customer (and admins and the location's staff) may ask. While the order
-- is active the customer gets the rider's first name, photo, phone (to call) and how many deliveries
-- they have done; after delivery or cancellation, only the first name. The store comes with it so
-- the map can show where the order is picked up. Null when no rider is assigned.
create or replace function public.order_rider(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_active boolean;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not (v_order.user_id = auth.uid() or public.is_admin() or public.can_work_store(v_order.store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_order.rider_id is null then
    return null;
  end if;
  v_active := v_order.status not in ('delivered', 'cancelled', 'refunded');
  return (
    select jsonb_build_object(
      'first_name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Your delivery partner'),
      'avatar_url', case when v_active then p.avatar_url end,
      'phone', case when v_active then p.phone end,
      'deliveries', case when v_active then (select count(*) from public.orders d where d.rider_id = v_order.rider_id and d.status = 'delivered') end,
      'picked_up', v_order.status in ('picked_up', 'out_for_delivery', 'delivered'),
      'store', (select jsonb_build_object('name', s.name, 'lat', s.lat, 'lng', s.lng) from public.stores s where s.id = v_order.store_id))
    from public.profiles p where p.id = v_order.rider_id
  );
end;
$$;
revoke execute on function public.order_rider(uuid) from public, anon;
grant execute on function public.order_rider(uuid) to authenticated;
