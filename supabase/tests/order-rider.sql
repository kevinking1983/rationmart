-- Runs after the other tests. The rider on a customer's order (order_rider): only the customer
-- (or staff) may see it; phone and delivery count only while the order is active.
\set ON_ERROR_STOP on
-- A second customer (the earlier tests may not have made one).
insert into auth.users (phone) select '919999900071' where not exists (select 1 from auth.users where phone = '919999900071');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_product uuid;
  v_order uuid;
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.quantity - i.reserved > 2 order by p.name limit 1);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.profiles set full_name = 'Ravi Kumar' where id = v_rider;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.order_rider(v_order) is not null then raise exception 'no rider yet should be null'; end if;

  update public.orders set rider_id = v_rider, status = 'packing' where id = v_order;
  v := public.order_rider(v_order);
  if v->>'first_name' <> 'Ravi' or v->>'phone' is null or (v->>'picked_up')::boolean or v->'store'->>'name' is null then
    raise exception 'assigned rider details wrong: %', v;
  end if;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.order_rider(v_order);
    raise exception 'another customer saw the rider';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  update public.orders set status = 'out_for_delivery' where id = v_order;
  if not (public.order_rider(v_order)->>'picked_up')::boolean then raise exception 'picked up not shown'; end if;
  update public.orders set status = 'delivered' where id = v_order;
  v := public.order_rider(v_order);
  if v->>'phone' is not null or v->>'deliveries' is not null or v->>'first_name' <> 'Ravi' then raise exception 'delivered order still shows contact details: %', v; end if;
  raise notice 'order rider OK';
end $$;
