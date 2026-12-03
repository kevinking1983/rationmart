-- 0150: heavy items to the door (approved 3 Dec 2026; heavy build, mockups Address-App, Address-Web,
-- Rider-Order).
--
-- 1. The floor and the lift on an address. A new address asks the floor (Ground, 1st ... 30th) and,
--    above the ground floor, whether the building has a lift. Addresses saved before keep working
--    with no floor (the delivery partner sees none; the next Edit asks). The forms ask; the table
--    only keeps the answers consistent (the lift only above the ground floor), so older apps that
--    send no floor keep saving addresses. Orders copy the address (to_jsonb), so the floor and the
--    lift reach the order's address_snapshot as they are; an erased account drops them with the
--    rest of the street address (its snapshot keeps only area, city and pincode, 0146).
-- 2. The order's weight for the delivery partner ("3rd floor, no lift, 32 kg"): each line's
--    product weight (products.weight_g), else the weight its unit gives ("5 kg", "500 ml"); a line
--    with neither counts nothing and makes the weight "about" (core.order_load, public.order_load).
-- 3. The heavy-order rule, a fixed rule in Console > Riders > Delivery rules (not AI): above
--    heavy_order_kg the rider's line turns gold and auto-assignment first looks for a free rider
--    with an auto or a van (rider_vehicles.vehicle_type, set in Console > Riders). When none is
--    free nearby it falls back to today's choice and leaves a note on the order in the Console.
--    So that a 10-minute order can go to an auto or a van at all, an admin may now tick 10-minute
--    work for a rider on any vehicle (before, autos and vans did 2-day and B2B work only); nobody's
--    work changes until an admin ticks it.
--
-- Altered: addresses (floor, lift; check addresses_floor_lift; trigger addresses_floor_lift),
-- delivery_rules (heavy_order_kg), rider_vehicles (constraint rider_vehicles_ten_min_bike dropped).
-- Replaced: admin_set_delivery_rules (latest 0068), admin_set_rider_work (latest 0068),
-- auto_assign_rider (latest 0085).
-- New: core.address_floor_lift (trigger function), core.order_load, public.order_load,
-- core.free_rider_near.

-- ---------------------------------------------------------------------------------------------
-- 1. The floor and the lift
-- ---------------------------------------------------------------------------------------------
alter table public.addresses
  add column floor smallint check (floor between 0 and 30),
  add column lift boolean;
comment on column public.addresses.floor is 'Floor of the door (0150): 0 ground, 1 to 30; null on addresses saved before (the next Edit asks).';
comment on column public.addresses.lift is 'Whether the building has a lift (0150): only above the ground floor, null otherwise.';

-- The ground floor (or no floor) has no lift question: a lift left from an earlier answer goes.
create or replace function core.address_floor_lift()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(new.floor, 0) = 0 then
    new.lift := null;
  end if;
  return new;
end;
$$;
revoke execute on function core.address_floor_lift() from public;
create trigger addresses_floor_lift before insert or update of floor, lift on public.addresses
  for each row execute function core.address_floor_lift();

-- Above the ground floor the lift is answered (the forms ask it with the floor).
alter table public.addresses
  add constraint addresses_floor_lift check (coalesce(floor, 0) = 0 or lift is not null);

-- ---------------------------------------------------------------------------------------------
-- 2. The order's weight
-- ---------------------------------------------------------------------------------------------
-- kg: the known weights of the order's lines (product weight, else the unit's); about: some line's
-- weight is not known (counted as nothing). Lines picked short to 0 weigh nothing.
create or replace function core.order_load(p_order_id uuid, out kg numeric, out about boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(i.quantity * coalesce(p.weight_g / 1000.0, public.unit_weight_kg(i.unit_label), 0)), 2), 0),
         coalesce(bool_or(p.weight_g is null and public.unit_weight_kg(i.unit_label) is null), false)
    from public.order_items i left join public.products p on p.id = i.product_id
   where i.order_id = p_order_id and i.quantity > 0;
$$;
revoke execute on function core.order_load(uuid) from public;

-- For the delivery partner the order is given to (while it is theirs), the location's staff,
-- support and admins: the weight, whether it is "about", and whether it is over the heavy weight.
create or replace function public.order_load(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  l record;
  v_heavy_kg numeric := (select r.heavy_order_kg from public.delivery_rules r where r.id);
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not ((o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery'))
                       or public.is_location_staff(o.store_id) or public.is_store_member(o.store_id) or public.is_support()) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  l := core.order_load(o.id);
  return jsonb_build_object('kg', l.kg, 'about', l.about, 'heavy', l.kg > v_heavy_kg, 'heavy_kg', v_heavy_kg);
end;
$$;
revoke execute on function public.order_load(uuid) from public, anon;
grant execute on function public.order_load(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. The heavy-order rule (Delivery rules) and riders' vehicles
-- ---------------------------------------------------------------------------------------------
alter table public.delivery_rules
  add column heavy_order_kg numeric(6, 1) not null default 15 check (heavy_order_kg > 0 and heavy_order_kg <= 2000);
comment on column public.delivery_rules.heavy_order_kg is 'Heavy order (0150): above this weight the rider sees the line in gold and auto-assignment looks for an auto or a van first.';

-- A rider on any vehicle may do 10-minute work when an admin says so (a heavy 10-minute order can
-- then go to an auto or a van). Who does what stays as it is.
alter table public.rider_vehicles drop constraint rider_vehicles_ten_min_bike;

-- admin_set_delivery_rules (0068), with heavy_order_kg.
create or replace function public.admin_set_delivery_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.delivery_rules%rowtype;
  k text;
begin
  perform core.require_admin();
  if jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_rules) loop
    if k in ('id', 'updated_at', 'updated_by') or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'delivery_rules' and column_name = k) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  begin
    select * into v from jsonb_populate_record((select r from public.delivery_rules r where r.id), p_rules);
    update public.delivery_rules set
      bike_max_kg = v.bike_max_kg, auto_max_kg = v.auto_max_kg, van_max_kg = v.van_max_kg,
      bike_drops = v.bike_drops, auto_drops = v.auto_drops, van_drops = v.van_drops,
      bulky_two_kg = v.bulky_two_kg, bulky_three_kg = v.bulky_three_kg, item_fallback_kg = v.item_fallback_kg,
      pack_orders_per_hour = v.pack_orders_per_hour, fill_pct = v.fill_pct, few_left_pct = v.few_left_pct, cutoff_time = v.cutoff_time,
      release_time = v.release_time, pickup_lead_min = v.pickup_lead_min, stop_min = v.stop_min, area_radius_m = v.area_radius_m,
      avg_speed_kmh = v.avg_speed_kmh, road_factor = v.road_factor, conflict_min = v.conflict_min,
      group_on = v.group_on, group_max = v.group_max, group_extra_min = v.group_extra_min, group_radius_m = v.group_radius_m,
      group_angle_deg = v.group_angle_deg, group_wait_min = v.group_wait_min,
      -- heavy build (0150)
      heavy_order_kg = v.heavy_order_kg,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation
                 or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_delivery_rules();
end;
$$;

-- admin_set_rider_work (0068) without "10-minute work on a bike only".
create or replace function public.admin_set_rider_work(p_rider_id uuid, p_vehicle_type text, p_ten_min boolean, p_two_day boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  if p_vehicle_type is null or p_vehicle_type not in ('bike', 'auto', 'van') or p_ten_min is null or p_two_day is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not (p_ten_min or p_two_day) then
    raise exception 'NO_WORK' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_rider_id and role = 'rider') or not core.rider_has_tab(p_rider_id) then
    raise exception 'NOT_A_RIDER' using errcode = 'P0001';
  end if;
  insert into public.rider_vehicles (rider_id, vehicle_type, ten_min, two_day, updated_at, updated_by)
  values (p_rider_id, p_vehicle_type, p_ten_min, p_two_day, now(), auth.uid())
  on conflict (rider_id) do update set vehicle_type = excluded.vehicle_type, ten_min = excluded.ten_min, two_day = excluded.two_day,
                                       updated_at = now(), updated_by = auth.uid();
  return jsonb_build_object('rider_id', p_rider_id, 'vehicle_type', p_vehicle_type, 'ten_min', p_ten_min, 'two_day', p_two_day);
end;
$$;

-- The nearest free rider for an order (auto_assign_rider's choice, 0085), with p_bigger only
-- riders with an auto or a van. Locks the rider found (two orders at the same moment must not pick
-- the same rider).
create or replace function core.free_rider_near(p_order public.orders, p_store public.stores, p_lat double precision, p_lng double precision,
                                                p_bigger boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_rider uuid;
begin
  select rl.rider_id into v_rider
  from public.rider_locations rl
  join public.profiles p on p.id = rl.rider_id
   and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
  where rl.is_online
    and rl.updated_at > now() - interval '10 minutes'
    and extensions.st_dwithin(rl.location, p_store.location, greatest(p_store.assign_radius_m, p_store.service_radius_m))
    and public.rider_serves_store(rl.rider_id, p_store.id)
    and (p_order.channel <> 'ten_min' or (core.rider_work(rl.rider_id)).ten_min)
    and (not p_bigger or (core.rider_work(rl.rider_id)).vehicle_type in ('auto', 'van'))
    and not exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.status = any (public.rider_busy_statuses()) and o.channel <> 'two_day')
    and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order.id and d.rider_id = rl.rider_id)
    and core.rider_two_day_allows(rl.rider_id,
          now() + make_interval(secs => core.travel_s(rl.lat, rl.lng, p_store.lat, p_store.lng) + core.travel_s(p_store.lat, p_store.lng, p_lat, p_lng)),
          p_lat, p_lng)
  order by extensions.st_distance(rl.location, p_store.location),
           (select count(*) from public.orders o where o.rider_id = rl.rider_id and o.delivered_at >= core.ist_day_start())
  limit 1
  for update of rl skip locked;
  return v_rider;
end;
$$;
revoke execute on function core.free_rider_near(public.orders, public.stores, double precision, double precision, boolean) from public;

-- Assigns the best rider to one order (0085), with the heavy-order rule: a heavy order goes first
-- to the nearest free rider with an auto or a van; with none, today's choice (a trip, else the
-- nearest free rider) and a note on the order for the Console (once per order).
create or replace function public.auto_assign_rider(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_rider uuid;
  v_lat double precision;
  v_lng double precision;
  c record;
  v_trip uuid[];
  v_load record;
  v_heavy boolean;
  v_kg text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.rider_id is not null or v_order.status not in ('packing', 'ready') then
    return null;
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  if not v_store.auto_assign_riders then
    return null;
  end if;
  v_lat := coalesce(core.order_lat(v_order), v_store.lat);
  v_lng := coalesce(core.order_lng(v_order), v_store.lng);

  -- heavy build (0150): a heavy order looks for an auto or a van first.
  v_load := core.order_load(p_order_id);
  v_heavy := v_load.kg > (select r.heavy_order_kg from public.delivery_rules r where r.id);
  v_kg := case when v_load.about then 'about ' else '' end || round(v_load.kg)::text || ' kg';
  if v_heavy then
    v_rider := core.free_rider_near(v_order, v_store, v_lat, v_lng, true);
    if v_rider is not null then
      update public.orders set rider_id = v_rider where id = p_order_id;
      perform public.append_order_event(p_order_id, v_order.status, format('Rider assigned automatically: a heavy order (%s), to a rider with an auto or a van', v_kg), null);
      perform core.rider_offer(p_order_id, v_rider);
      return v_rider;
    end if;
  end if;

  -- 5. Join a trip: riders with an open trip at this store, least extra time first.
  if v_order.channel = 'ten_min' and (select group_on from public.delivery_rules where id) then
    for c in
      select x.rider_id, x.cost from (
        select rl.rider_id, core.trip_join_cost(rl.rider_id, rl.lat, rl.lng, v_order, core.open_trip(rl.rider_id, v_store.id)) as cost
          from public.rider_locations rl
         where exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.store_id = v_store.id and o.channel = 'ten_min'
                          and o.status in ('accepted', 'packing', 'ready') and o.id <> p_order_id)
           and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
           and public.rider_serves_store(rl.rider_id, v_store.id)) x
       where x.cost is not null
       order by x.cost, x.rider_id
    loop
      -- Lock the rider (two orders at the same moment must not both count on them), then check
      -- again with what is committed now.
      perform 1 from public.rider_locations where rider_id = c.rider_id for update skip locked;
      if found then
        v_trip := core.open_trip(c.rider_id, v_store.id);
        if core.trip_join_cost(c.rider_id, (select lat from public.rider_locations where rider_id = c.rider_id),
                               (select lng from public.rider_locations where rider_id = c.rider_id), v_order, v_trip) is not null then
          update public.orders set rider_id = c.rider_id where id = p_order_id;
          perform public.append_order_event(p_order_id, v_order.status,
            format('Rider assigned automatically, on one trip with %s other order%s', cardinality(v_trip), case when cardinality(v_trip) = 1 then '' else 's' end), null);
          perform core.rider_offer(p_order_id, c.rider_id);
          v_rider := c.rider_id;
          exit;
        end if;
      end if;
    end loop;
  end if;

  -- The nearest free rider.
  if v_rider is null then
    v_rider := core.free_rider_near(v_order, v_store, v_lat, v_lng, false);
    if v_rider is null then
      return null;
    end if;
    update public.orders set rider_id = v_rider where id = p_order_id;
    perform public.append_order_event(p_order_id, v_order.status, 'Rider assigned automatically', null);
    perform core.rider_offer(p_order_id, v_rider);
  end if;

  -- A heavy order given to the usual choice: a note for the Console (not shown to the rider).
  if v_heavy and not exists (select 1 from public.order_notes n where n.order_id = p_order_id and n.author_id is null and n.body like 'Heavy order%') then
    insert into public.order_notes (order_id, author_id, body, show_to_rider)
    values (p_order_id, null,
            format('Heavy order (%s): no rider with an auto or a van was free nearby, so it went to the usual choice. Check the rider can carry it (Delivery rules: heavy above %s kg).',
                   v_kg, (select trim(to_char(r.heavy_order_kg, 'FM9999990.0')) from public.delivery_rules r where r.id)),
            false);
  end if;
  return v_rider;
end;
$$;
revoke execute on function public.auto_assign_rider(uuid) from public, anon, authenticated;
