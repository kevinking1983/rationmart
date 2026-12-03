-- Runs after the other tests. The live tracking map (0140, livemap build):
-- A. A share link reads only its own order's map: the rider's position only from pickup to delivery,
--    no names, phones, prices or street; unknown, turned off and expired links are refused; no login needed.
-- B. "Stops before yours": a count on the order page and the shared map, never the other address.
-- C. The route points for the time are for the server only.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
insert into auth.users (phone) select '919999900141' where not exists (select 1 from auth.users where phone = '919999900141');

create function pg_temp.expect_error(p_sql text, p_code text, p_what text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_code or sqlerrm like p_code || ':%' then return; end if;
    raise exception '%: expected %, got %', p_what, p_code, sqlerrm;
  end;
  raise exception '%: expected %, but it worked', p_what, p_code;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900141');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_other_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_home public.addresses%rowtype;
  v_store uuid;
  v_addr uuid;
  v_product uuid;
  v_first uuid;
  v_order uuid;
  v_token text;
  v_lat double precision;
  v_lng double precision;
  v jsonb;
begin
  select * into v_home from public.addresses where user_id = v_user and kind = 'mine' order by created_at limit 1;
  v_addr := v_home.id;
  -- The store that serves the customer now (earlier tests may have added nearer ones).
  v_store := (select f.id from core.find_serving_location_for('dark_store', v_home.lat, v_home.lng, v_user) f);
  if v_admin is null or v_user is null or v_rider is null or v_other_rider is null or v_store is null or v_addr is null then
    raise exception 'test people, store or address missing (run after smoke.sql and the seeds)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.quantity - i.reserved > 3 order by p.name limit 1);
  if v_product is null then
    v_product := (select p.id from public.products p where p.orderable and p.is_active order by p.name limit 1);
    insert into public.inventory (store_id, product_id, quantity) values (v_store, v_product, 50)
    on conflict (store_id, product_id) do update set quantity = public.inventory.quantity + 50;
  end if;
  -- Two orders of the same customer; the first is another drop on the same rider's trip, nearer the store.
  v_first := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  select s.lat, s.lng into v_lat, v_lng from public.stores s where s.id = v_store;
  update public.orders set address_snapshot = address_snapshot || jsonb_build_object('lat', v_lat + 0.004, 'lng', v_lng) where id = v_first;
  update public.orders set address_snapshot = address_snapshot || jsonb_build_object('lat', v_lat + 0.02, 'lng', v_lng) where id = v_order;
  update public.profiles set full_name = 'Ravi Kumar' where id = v_rider;
  insert into public.rider_locations (rider_id, lat, lng, heading) values (v_rider, v_lat + 0.001, v_lng, 90)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now();
  insert into public.rider_locations (rider_id, lat, lng) values (v_other_rider, v_lat - 0.05, v_lng - 0.05)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();

  -- The customer shares the second order.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_token := public.create_order_share(v_order);

  -- -------------------------------------------------------------------------------------------
  -- A. The link's map, without a login.
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  if not has_function_privilege('anon', 'public.share_track(text)', 'execute') or not has_function_privilege('authenticated', 'public.share_track(text)', 'execute') then
    raise exception 'share_track should be open to a link holder with or without a login';
  end if;
  perform pg_temp.expect_error('select public.share_track(''nope'')', 'SHARE_NOT_FOUND', 'a made-up link');
  perform pg_temp.expect_error(format('select public.share_track(%L)', repeat('a', 32)), 'SHARE_NOT_FOUND', 'an unknown link');
  perform pg_temp.expect_error('select public.share_track(null)', 'SHARE_NOT_FOUND', 'no link');

  -- Placed, no rider: status, store and the delivery point; no rider position.
  v := public.share_track(v_token);
  if v->>'status' <> 'placed' or v->'store'->>'lat' is null or v->'destination'->>'lat' is null
     or jsonb_typeof(v->'rider') <> 'null' or (v->>'rider_assigned')::boolean or (v->>'picked_up')::boolean then
    raise exception 'placed order map wrong: %', v;
  end if;
  if exists (select 1 from jsonb_object_keys(v) k where k not in ('status', 'promised_at', 'slot_start', 'slot_end', 'delivered_at', 'rider_assigned', 'picked_up', 'store', 'destination', 'rider', 'stops_before', 'closes_at')) then
    raise exception 'the shared map has keys nobody reviewed: %', v;
  end if;
  if v::text ~* '(phone|919999|Ravi|Kumar|price|total|line1|street|recipient|note)' then
    raise exception 'the shared map shows a name, phone, price or street: %', v;
  end if;

  -- Assigned and packing: still no position (only from pickup).
  update public.orders set rider_id = v_rider, status = 'packing' where id in (v_first, v_order);
  v := public.share_track(v_token);
  if not (v->>'rider_assigned')::boolean or jsonb_typeof(v->'rider') <> 'null' or jsonb_typeof(v->'stops_before') <> 'null' then
    raise exception 'the rider''s position showed before pickup: %', v;
  end if;

  -- Picked up: that order's rider, not another one.
  update public.orders set status = 'picked_up' where id in (v_first, v_order);
  v := public.share_track(v_token);
  if (v->'rider'->>'lat')::double precision <> v_lat + 0.001 or (v->'rider'->>'heading')::real <> 90 or v->'rider'->>'updated_at' is null then
    raise exception 'the picked-up order should show its rider''s position: %', v;
  end if;
  if (v->'rider'->>'lat')::double precision = v_lat - 0.05 then raise exception 'another rider''s position showed'; end if;

  -- -------------------------------------------------------------------------------------------
  -- B. Stops before yours: the first drop is nearer the store; a started delivery comes first.
  -- -------------------------------------------------------------------------------------------
  if (v->>'stops_before')::int <> 1 then raise exception 'one stop should come before the shared order: %', v; end if;
  if v::text like '%' || (v_lat + 0.004)::text || '%' then raise exception 'the shared map showed the other drop''s point: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (public.order_rider(v_order)->>'stops_before')::int <> 1 or (public.order_rider(v_first)->>'stops_before')::int <> 0 then
    raise exception 'order_rider stops before wrong: % / %', public.order_rider(v_order), public.order_rider(v_first);
  end if;
  -- The rider starts the farther delivery first: it now comes first.
  update public.orders set status = 'out_for_delivery' where id = v_order;
  if (public.order_rider(v_order)->>'stops_before')::int <> 0 or (public.order_rider(v_first)->>'stops_before')::int <> 1 then
    raise exception 'a started delivery should come first: % / %', public.order_rider(v_order), public.order_rider(v_first);
  end if;
  update public.orders set status = 'picked_up' where id = v_order;
  -- Before pickup there is no count.
  update public.orders set status = 'ready' where id = v_first;
  if (public.order_rider(v_order)->>'stops_before')::int <> 0 then raise exception 'an order not picked up is not a stop before'; end if;
  update public.orders set status = 'picked_up' where id = v_first;

  -- -------------------------------------------------------------------------------------------
  -- C. The route points: the server only; through the earlier drop, then this one.
  -- -------------------------------------------------------------------------------------------
  if has_function_privilege('anon', 'public.track_route_points(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.track_route_points(uuid, text)', 'execute')
     or not has_function_privilege('service_role', 'public.track_route_points(uuid, text)', 'execute') then
    raise exception 'track_route_points must be for the server only';
  end if;
  v := public.track_route_points(null, v_token);
  if jsonb_array_length(v->'stops') <> 1 or (v->'stops'->0->>'lat')::double precision <> v_lat + 0.004
     or (v->'destination'->>'lat')::double precision <> v_lat + 0.02 or (v->'rider'->>'lat')::double precision <> v_lat + 0.001
     or (v->>'stops_before')::int <> 1 or (v->>'stop_min')::int is null then
    raise exception 'route points by link wrong: %', v;
  end if;
  if public.track_route_points(v_order, null) <> v then raise exception 'route points by order and by link differ'; end if;
  if jsonb_array_length(public.track_route_points(v_first, null)->'stops') <> 0 then raise exception 'the first drop has nothing before it'; end if;
  perform pg_temp.expect_error(format('select public.track_route_points(%L, null)', gen_random_uuid()), 'ORDER_NOT_FOUND', 'an unknown order');

  -- -------------------------------------------------------------------------------------------
  -- A (end). Delivered: "Delivered", no map; the link turned off or expired is refused.
  -- -------------------------------------------------------------------------------------------
  update public.orders set status = 'delivered', delivered_at = now() where id = v_order;
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.share_track(v_token);
  if v->>'status' <> 'delivered' or v->>'delivered_at' is null or jsonb_typeof(v->'rider') <> 'null'
     or jsonb_typeof(v->'destination') <> 'null' or jsonb_typeof(v->'store') <> 'null' or jsonb_typeof(v->'stops_before') <> 'null' then
    raise exception 'a delivered order should show only that it is delivered: %', v;
  end if;
  if public.track_route_points(null, v_token) is not null then raise exception 'no route after delivery'; end if;
  update public.orders set delivered_at = now() - interval '25 hours' where id = v_order;
  perform pg_temp.expect_error(format('select public.share_track(%L)', v_token), 'SHARE_EXPIRED', 'the link worked 25 hours after delivery');
  update public.orders set status = 'picked_up', delivered_at = null where id = v_order;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.stop_order_share(v_order);
  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.expect_error(format('select public.share_track(%L)', v_token), 'SHARE_OFF', 'the link worked after sharing was turned off');
  perform pg_temp.expect_error(format('select public.track_route_points(null, %L)', v_token), 'SHARE_OFF', 'the route by a link turned off');

  -- Another customer still cannot read the rider through order_rider.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform pg_temp.expect_error(format('select public.order_rider(%L)', v_order), 'FORBIDDEN', 'another customer read the rider');
  raise notice 'livemap OK';
end $$;
rollback;
