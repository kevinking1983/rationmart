-- Runs after smoke.sql. Heavy items to the door (0150, heavy build): the floor and the lift on an
-- address (floors 0 to 30, the lift only above the ground floor, addresses saved before keep
-- working), the order's weight (known weights only, "about" when one is missing), the heavy-order
-- rule in Delivery rules (an auto or a van first, else today's choice with a note for the Console),
-- and 10-minute work on any vehicle. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for.
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_slat double precision;
  v_slng double precision;
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_new uuid;
  v_p1 uuid;
  v_p2 uuid;
  v_o uuid;
  v_j jsonb;
  v_r record;
begin
  if v_admin is null or v_a is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  select lat, lng into v_slat, v_slng from public.stores where id = v_store;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;

  -- 1. The floor and the lift.
  if (select floor from public.addresses where id = v_addr) is not null then raise exception 'an address saved before has a floor'; end if;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor, lift)
  values (v_user, 'Flat 302, Sri Sai Residency', 'Bengaluru', 'Karnataka', '560001', 12.975, 77.60, 3, false) returning id into v_new;
  if (select lift from public.addresses where id = v_new) is distinct from false then raise exception 'lift answer lost'; end if;
  begin
    insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor, lift) values (v_user, 'x', 'B', 'K', '560001', 12.97, 77.6, 31, true);
    raise exception 'a 31st floor saved';
  exception when check_violation then null; end;
  begin
    insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor) values (v_user, 'x', 'B', 'K', '560001', 12.97, 77.6, 4);
    raise exception 'a 4th floor saved without the lift answer';
  exception when check_violation then null; end;
  begin
    insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor) values (v_user, 'x', 'B', 'K', '560001', 12.97, 77.6, -1);
    raise exception 'a floor below ground saved';
  exception when check_violation then null; end;
  -- The ground floor has no lift question: an answer left from before goes.
  update public.addresses set floor = 0 where id = v_new;
  if (select lift from public.addresses where id = v_new) is not null then raise exception 'ground floor kept a lift'; end if;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor, lift) values (v_user, 'House 9', 'B', 'K', '560001', 12.97, 77.6, 0, true) returning id into v_o;
  if (select lift from public.addresses where id = v_o) is not null then raise exception 'ground floor saved a lift'; end if;
  update public.addresses set floor = 3, lift = false where id = v_new;
  -- An address saved before is edited without a floor: still fine.
  update public.addresses set landmark = 'Opposite the temple' where id = v_addr;

  -- 2. The order's weight. Product 1 weighs 32 kg; product 2's weight is unknown.
  select p.id into v_p1 from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 order by p.name limit 1;
  select p.id into v_p2 from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and p.id <> v_p1 order by p.name limit 1;
  update public.products set weight_g = 32000 where id = v_p1;
  update public.products set weight_g = null where id = v_p2;

  -- The order copies the floor and the lift; an order to an address saved before has no floor.
  v_o := (public.place_order(v_user, v_store, v_new, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1), jsonb_build_object('product_id', v_p2, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  if (select (address_snapshot->>'floor')::int from public.orders where id = v_o) <> 3 or (select (address_snapshot->>'lift')::boolean from public.orders where id = v_o) then
    raise exception 'order lost the floor and lift: %', (select address_snapshot from public.orders where id = v_o);
  end if;
  update public.order_items set unit_label = 'Pack of 1' where order_id = v_o and product_id = v_p2;
  v_r := core.order_load(v_o);
  if v_r.kg <> 32 or not v_r.about then raise exception 'weight wrong: % %', v_r.kg, v_r.about; end if;
  update public.order_items set unit_label = '500 g' where order_id = v_o and product_id = v_p2;
  v_r := core.order_load(v_o);
  if v_r.kg <> 32.5 or v_r.about then raise exception 'unit weight not counted: % %', v_r.kg, v_r.about; end if;
  update public.order_items set unit_label = 'Pack of 1' where order_id = v_o and product_id = v_p2;
  v_j := public.order_load(v_o);
  if not (v_j->>'heavy')::boolean or (v_j->>'heavy_kg')::numeric <> 15 or not (v_j->>'about')::boolean then raise exception 'order_load wrong: %', v_j; end if;
  -- The customer (and a rider it is not given to) cannot read it.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.order_load(v_o);
    raise exception 'customer read the order load';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  begin
    perform public.order_load(v_o);
    raise exception 'another rider read the order load';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if has_function_privilege('anon', 'public.order_load(uuid)', 'execute') then raise exception 'order_load open without a login'; end if;
  update public.orders set status = 'cancelled' where id = v_o;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  if (select address_snapshot->>'floor' from public.orders where id = v_o) is not null then raise exception 'old address got a floor'; end if;
  update public.orders set status = 'cancelled' where id = v_o;

  -- 3. Delivery rules: the heavy weight is a setting.
  v_j := public.admin_set_delivery_rules('{"heavy_order_kg": 20}');
  if (v_j->>'heavy_order_kg')::numeric <> 20 then raise exception 'heavy weight not saved'; end if;
  begin
    perform public.admin_set_delivery_rules('{"heavy_order_kg": 0}');
    raise exception 'heavy weight 0 accepted';
  exception when others then if sqlerrm <> 'BAD_RULES' then raise; end if; end;

  -- 10-minute work on any vehicle; some work still needed.
  perform public.admin_set_rider_work(v_a, 'bike', true, false);
  perform public.admin_set_rider_work(v_b, 'auto', true, false);
  perform public.admin_set_rider_work(v_c, 'van', true, true);
  if (core.rider_work(v_b)).vehicle_type <> 'auto' or not (core.rider_work(v_b)).ten_min then raise exception 'auto with 10-minute work not saved'; end if;
  begin
    perform public.admin_set_rider_work(v_b, 'auto', false, false);
    raise exception 'rider with no work';
  exception when others then if sqlerrm <> 'NO_WORK' then raise; end if; end;

  -- 4. The heavy rule. a (bike) nearest, b (auto) further, c (van) offline.
  delete from public.rider_locations where rider_id in (v_a, v_b, v_c);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values
    (v_a, v_slat + 0.0001, v_slng, true), (v_b, v_slat + 0.0004, v_slng, true), (v_c, v_slat + 0.0002, v_slng, false);
  update public.delivery_rules set group_on = false where id;

  -- A light order: the nearest rider, as today.
  v_o := (public.place_order(v_user, v_store, v_new, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'light order not to the nearest rider'; end if;
  update public.orders set status = 'cancelled' where id = v_o;

  -- A heavy order (32 kg over 20): the auto, though the bike is nearer.
  v_o := (public.place_order(v_user, v_store, v_new, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is distinct from v_b then raise exception 'heavy order not to the auto: %', (select rider_id from public.orders where id = v_o); end if;
  if not exists (select 1 from public.order_events where order_id = v_o and note = 'Rider assigned automatically: a heavy order (32 kg), to a rider with an auto or a van') then
    raise exception 'heavy assignment not logged';
  end if;
  if exists (select 1 from public.order_notes where order_id = v_o) then raise exception 'note left although an auto took it'; end if;
  -- The rider it is given to reads the weight.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  if (public.order_load(v_o)->>'kg')::numeric <> 32 then raise exception 'rider could not read the weight'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where id = v_o;

  -- No auto or van free (b offline): today's choice, and one note for the Console.
  update public.rider_locations set is_online = false where rider_id = v_b;
  v_o := (public.place_order(v_user, v_store, v_new, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'heavy order did not fall back to the nearest rider'; end if;
  if (select count(*) from public.order_notes where order_id = v_o and author_id is null and not show_to_rider
        and body like 'Heavy order (32 kg): no rider with an auto or a van was free nearby%heavy above 20.0 kg%') <> 1 then
    raise exception 'fallback note missing: %', (select array_agg(body) from public.order_notes where order_id = v_o);
  end if;
  -- Given again (the rider let it go): still one note.
  update public.orders set rider_id = null where id = v_o;
  perform public.auto_assign_rider(v_o);
  if (select count(*) from public.order_notes where order_id = v_o) <> 1 then raise exception 'note repeated'; end if;
  update public.orders set status = 'cancelled' where id = v_o;

  -- Nobody free at all: no rider, no note (it waits as today).
  update public.rider_locations set is_online = false where rider_id = v_a;
  v_o := (public.place_order(v_user, v_store, v_new, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is not null or exists (select 1 from public.order_notes where order_id = v_o) then
    raise exception 'heavy order with nobody free was assigned or noted';
  end if;
  -- The heavy weight raised above the order: light again, the nearest rider.
  update public.rider_locations set is_online = true, updated_at = now() where rider_id in (v_a, v_b);
  perform public.admin_set_delivery_rules('{"heavy_order_kg": 40}');
  update public.orders set status = 'accepted' where id = v_o;
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'order under the heavy weight not to the nearest rider'; end if;

  if has_function_privilege('authenticated', 'public.auto_assign_rider(uuid)', 'execute') then raise exception 'auto_assign_rider callable'; end if;
  raise notice 'heavy: ok';
end $$;
rollback;
