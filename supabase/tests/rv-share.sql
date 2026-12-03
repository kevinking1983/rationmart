-- Runs after the other tests. Review fixes for the shared map and the live map (0147, reviewer rv-share):
-- A. A morning round's doors: "stops before yours" (order page and share link) and the road time's route
--    follow the round's order of doors (morning_days.seq), not "nearest the store first".
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_home public.addresses%rowtype;
  v_store uuid;
  v_product uuid;
  v_far uuid;
  v_near uuid;
  v_booking uuid;
  v_token text;
  v_lat double precision;
  v_lng double precision;
  v jsonb;
begin
  select * into v_home from public.addresses where user_id = v_user and kind = 'mine' order by created_at limit 1;
  v_store := (select f.id from core.find_serving_location_for('dark_store', v_home.lat, v_home.lng, v_user) f);
  if v_admin is null or v_user is null or v_rider is null or v_store is null or v_home.id is null then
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

  -- Two doors of one morning round: the round's first door is the farther one from the store (the
  -- road map's order), the second the nearer one.
  v_far := (public.place_order(v_user, v_store, v_home.id, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_near := (public.place_order(v_user, v_store, v_home.id, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  select s.lat, s.lng into v_lat, v_lng from public.stores s where s.id = v_store;
  update public.orders set address_snapshot = address_snapshot || jsonb_build_object('lat', v_lat + 0.02, 'lng', v_lng) where id = v_far;
  update public.orders set address_snapshot = address_snapshot || jsonb_build_object('lat', v_lat + 0.004, 'lng', v_lng) where id = v_near;
  insert into public.morning_bookings (booking_number, user_id, store_id, address_snapshot, pattern, deliveries, first_booking, each_morning, items_total, fees_total, total, status)
  values ('MB-RVSHARE', v_user, v_store, '{}', '{1,2,3,4,5,6,7}', 2, false, 100, 200, 0, 200, 'active') returning id into v_booking;
  insert into public.morning_days (booking_id, on_date, status, order_id, seq, round, bag) values
    (v_booking, core.ist_today(), 'made', v_far, 1, 1, 'M-01'),
    (v_booking, core.ist_today() + 1, 'made', v_near, 2, 1, 'M-02');
  insert into public.rider_locations (rider_id, lat, lng) values (v_rider, v_lat + 0.001, v_lng)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
  -- The round starts: every door picked up and on its way at once (rider_start_morning_round).
  update public.orders set rider_id = v_rider, status = 'out_for_delivery' where id in (v_far, v_near);

  -- -------------------------------------------------------------------------------------------
  -- A. The round's order of doors.
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (public.order_rider(v_far)->>'stops_before')::int <> 0 or (public.order_rider(v_near)->>'stops_before')::int <> 1 then
    raise exception 'a morning round''s stops before should follow its order of doors: first door %, second door %',
      public.order_rider(v_far)->'stops_before', public.order_rider(v_near)->'stops_before';
  end if;
  v_token := public.create_order_share(v_near);
  perform set_config('request.jwt.claim.sub', '', true);
  if (public.share_track(v_token)->>'stops_before')::int <> 1 then
    raise exception 'the shared map of the round''s second door: %', public.share_track(v_token);
  end if;
  -- The road time goes through the round's first door, then this one.
  v := public.track_route_points(null, v_token);
  if jsonb_array_length(v->'stops') <> 1 or (v->'stops'->0->>'lat')::double precision <> v_lat + 0.02 then
    raise exception 'the route of the round''s second door should pass its first door: %', v;
  end if;
  if jsonb_array_length(public.track_route_points(v_far, null)->'stops') <> 0 then
    raise exception 'the round''s first door has no stop before it: %', public.track_route_points(v_far, null);
  end if;
  -- Once the first door is delivered, nothing comes before the second.
  update public.orders set status = 'delivered', delivered_at = now() where id = v_far;
  if (public.share_track(v_token)->>'stops_before')::int <> 0 then
    raise exception 'a delivered door is not a stop before: %', public.share_track(v_token);
  end if;
  raise notice 'rv-share OK';
end $$;
rollback;
