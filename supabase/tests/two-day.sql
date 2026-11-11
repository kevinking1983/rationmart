-- Runs after smoke.sql. 2-day delivery (0068): rider types and limits, item weights and bulky
-- orders, the roster, slot capacity from the roster (riders' drops, packing, the window's cap, the
-- fill threshold, the cut-off, "Few left" and "Full"), the plan's hard limits, its release (by
-- staff or automatically at the set time), moving an order after release, and the rider's schedule.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_gd2 uuid := (select id from public.stores where code = 'TESTGD01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_day date := (now() at time zone 'Asia/Kolkata')::date + 2;
  v_w9 uuid;
  v_w14 uuid;
  v_w9b uuid;
  v_slot timestamptz;
  v_slot_end timestamptz;
  v_p1 uuid;
  v_p2 uuid;
  v_small uuid;
  v_bulky1 uuid;
  v_bulky2 uuid;
  v_plan uuid;
  v_plan2 uuid;
  v jsonb;
  r record;
  v_n integer;
  v_err text;
begin
  if v_admin is null or v_a is null or v_b is null or v_c is null or v_gd is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  select id into v_w9 from public.delivery_slot_windows where store_id = v_gd and start_time = '09:00';
  select id into v_w14 from public.delivery_slot_windows where store_id = v_gd and start_time = '14:00';
  select id into v_w9b from public.delivery_slot_windows where store_id = v_gd2 and start_time = '09:00';
  v_slot := (v_day + time '09:00') at time zone 'Asia/Kolkata';
  v_slot_end := (v_day + time '13:00') at time zone 'Asia/Kolkata';
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;
  -- Nobody else's bookings in these slots.
  update public.orders set status = 'cancelled' where store_id = v_gd and slot_start >= now();

  -- 1. Item weights from the unit, bulky orders.
  if public.unit_weight_kg('5 kg') <> 5 or public.unit_weight_kg('500 g') <> 0.5 or public.unit_weight_kg('1 L') <> 1
     or public.unit_weight_kg('500 ml') <> 0.5 or public.unit_weight_kg('3 x 125 g') <> 0.375 or public.unit_weight_kg('1.5kg') <> 1.5
     or public.unit_weight_kg('4 x 250 g') <> 1 or public.unit_weight_kg('1 pc') is not null or public.unit_weight_kg('Pack of 3') is not null
     or public.unit_weight_kg('6 pcs') is not null or public.unit_weight_kg('1 gallon') is not null then
    raise exception 'unit weights wrong';
  end if;
  if core.item_weight_kg('1 pc') <> 0.5 then raise exception 'fallback weight wrong'; end if;
  if core.weight_drops(8) <> 1 or core.weight_drops(8.01) <> 2 or core.weight_drops(20) <> 2 or core.weight_drops(20.5) <> 3 then
    raise exception 'bulky drops wrong';
  end if;

  -- Rules: admins only; a partial change keeps the rest; bad values refused.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_set_delivery_rules('{"bike_drops": 9}');
    raise exception 'customer changed the rules';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_delivery_rules();
  if (v->>'bike_max_kg')::numeric <> 15 or (v->>'auto_max_kg')::numeric <> 150 or (v->>'van_max_kg')::numeric <> 500
     or (v->>'bike_drops')::int <> 8 or (v->>'auto_drops')::int <> 14 or (v->>'van_drops')::int <> 20 or (v->>'fill_pct')::int <> 90
     or v->>'cutoff_time' <> '20:00:00' or v->>'release_time' <> '22:00:00' or (v->>'stop_min')::int <> 4 or (v->>'group_max')::int <> 3
     or not (v->>'group_on')::boolean then
    raise exception 'starting rules wrong: %', v;
  end if;
  v := public.admin_set_delivery_rules('{"stop_min": 5}');
  if (v->>'stop_min')::int <> 5 or (v->>'bike_drops')::int <> 8 then raise exception 'partial change wrong'; end if;
  foreach v_err in array array['{"bike_drops": 0}', '{"bulky_three_kg": 5}', '{"no_such": 1}', '{"cutoff_time": "23:00"}', '{"fill_pct": "lots"}'] loop
    begin
      perform public.admin_set_delivery_rules(v_err::jsonb);
      raise exception 'bad rules accepted: %', v_err;
    exception when others then if sqlerrm not in ('BAD_RULES', 'BAD_REQUEST') then raise; end if; end;
  end loop;
  perform public.admin_set_delivery_rules('{"stop_min": 4}');

  -- Rider types: autos and vans do no 10-minute work; some work is needed.
  begin
    perform public.admin_set_rider_work(v_b, 'auto', true, true);
    raise exception 'auto doing 10-minute work';
  exception when others then if sqlerrm <> 'TEN_MIN_BIKE_ONLY' then raise; end if; end;
  begin
    perform public.admin_set_rider_work(v_b, 'bike', false, false);
    raise exception 'rider with no work';
  exception when others then if sqlerrm <> 'NO_WORK' then raise; end if; end;
  begin
    perform public.admin_set_rider_work(v_user, 'bike', true, true);
    raise exception 'customer made a rider';
  exception when others then if sqlerrm <> 'NOT_A_RIDER' then raise; end if; end;
  perform public.admin_set_rider_work(v_a, 'bike', true, true);
  perform public.admin_set_rider_work(v_b, 'auto', false, true);
  if (core.rider_work(v_c)).vehicle_type <> 'bike' or not (core.rider_work(v_c)).ten_min or (core.rider_work(v_c)).two_day then
    raise exception 'default work wrong';
  end if;
  if (select vehicle from public.rider_vehicles where rider_id = v_b) <> 'own' then raise exception 'pay kind lost'; end if;
  select * into r from core.rider_slot_limits(v_b, v_w9);
  if r.vehicle_type <> 'auto' or r.max_kg <> 150 or r.max_drops <> 18 then raise exception 'auto limits wrong: %', to_jsonb(r); end if;
  select * into r from core.rider_slot_limits(v_a, (select id from public.delivery_slot_windows where store_id = v_gd and start_time = '18:00'));
  if r.max_drops <> 8 or r.max_kg <> 15 then raise exception 'bike limits for a 3-hour slot wrong: %', to_jsonb(r); end if;

  -- 2 and 3. Slots follow the roster: nobody on it, nothing offered.
  perform public.admin_set_slots_from_roster(v_gd, true);
  if exists (select 1 from public.available_slots(v_gd)) then raise exception 'slots offered with nobody rostered'; end if;
  select * into r from core.slot_capacity(v_gd, v_day, 1) where slot_start = v_slot;
  if r.reason <> 'no_riders' or r.offered then raise exception 'no-rider reason wrong: %', to_jsonb(r); end if;

  -- The roster: 2-day riders only, one place at a time, no past days.
  begin
    perform public.admin_roster_set(v_w9, v_day, v_c, true);
    raise exception '10-minute rider rostered';
  exception when others then if sqlerrm <> 'NOT_TWO_DAY_RIDER' then raise; end if; end;
  begin
    perform public.admin_roster_set(v_w9, v_day - 3, v_a, true);
    raise exception 'past day rostered';
  exception when others then if sqlerrm <> 'PAST_DAY' then raise; end if; end;
  perform public.admin_roster_set(v_w9, v_day, v_a, true);
  perform public.admin_roster_set(v_w9, v_day, v_b, true);
  perform public.admin_roster_set(v_w9, v_day, v_b, true);  -- again: no change
  begin
    perform public.admin_roster_set(v_w9b, v_day, v_a, true);
    raise exception 'rider on two godowns at once';
  exception when others then if sqlerrm <> 'RIDER_BUSY' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_roster_set(v_w9, v_day, v_a, false);
    raise exception 'staff changed the roster';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin
    perform public.admin_roster(v_gd, v_day, 7);
    raise exception 'another location''s staff read the roster';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Capacity: riders 10 (bike, 4 hours) + 18 (auto) = 28 drops; no packers yet.
  select * into r from core.slot_capacity(v_gd, v_day, 1) where slot_start = v_slot;
  if r.riders <> 2 or r.rider_drops <> 28 or r.packers <> 0 or r.capacity <> 0 or r.reason <> 'no_packers' then
    raise exception 'capacity without packers wrong: %', to_jsonb(r);
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_gd, v_staff, 'staff') on conflict do nothing;
  -- 1 packer x 12 an hour x 4 hours = 48; window 30; min 28 x 90% = 25.
  select * into r from public.available_slots(v_gd) where slot_start = v_slot;
  if r.capacity <> 25 or r.remaining <> 25 or r.level <> 'open' then raise exception 'roster capacity wrong: %', to_jsonb(r); end if;
  if exists (select 1 from public.available_slots(v_gd) where slot_start = (v_day + time '14:00') at time zone 'Asia/Kolkata') then
    raise exception 'slot without riders offered';
  end if;
  -- Packing limits it: 1 x 5 an hour x 4 hours = 20 x 90% = 18.
  perform public.admin_set_delivery_rules('{"pack_orders_per_hour": 5}');
  if (select capacity from public.available_slots(v_gd) where slot_start = v_slot) <> 18 then raise exception 'packing limit not applied'; end if;
  -- The window's own cap limits it: 10 x 90% = 9.
  update public.delivery_slot_windows set capacity = 10 where id = v_w9;
  if (select capacity from public.available_slots(v_gd) where slot_start = v_slot) <> 9 then raise exception 'window cap not applied'; end if;
  update public.delivery_slot_windows set capacity = 30 where id = v_w9;
  perform public.admin_set_delivery_rules('{"pack_orders_per_hour": 12}');

  -- Cut-off: a day's slots close at 20:00 the day before.
  for r in select * from core.slot_capacity(v_gd, v_day - 1, 1) loop
    if r.cutoff_at <> ((v_day - 2) + time '20:00') at time zone 'Asia/Kolkata' then raise exception 'cut-off time wrong: %', to_jsonb(r); end if;
  end loop;
  perform public.admin_roster_set(v_w9, v_day - 1, v_b, true);
  select * into r from core.slot_capacity(v_gd, v_day - 1, 1) where window_id = v_w9;
  if r.offered <> (now() < r.cutoff_at and r.slot_start > now() + interval '2 hours') or (now() >= r.cutoff_at and r.reason <> 'closed') then
    raise exception 'cut-off not applied: %', to_jsonb(r);
  end if;
  perform public.admin_roster_set(v_w9, v_day - 1, v_b, false);

  -- Bookings count drops: 20 x 500 g = 10 kg is bulky (2 drops).
  select p.id into v_p1 from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_gd
   where p.unit_label = '500 g' and p.orderable and p.is_active and i.listed and i.quantity - i.reserved >= 45 order by p.slug limit 1;
  select p.id into v_p2 from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_gd
   where p.unit_label = '500 g' and p.orderable and p.is_active and i.listed and i.quantity - i.reserved >= 45 and p.id <> v_p1 order by p.slug limit 1;
  v_small := (public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 2)), 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_bulky1 := (public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 20)), 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_bulky2 := (public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 22)), 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';
  if core.order_weight_kg(v_small) <> 1 or core.order_drops(v_small) <> 1 or core.order_weight_kg(v_bulky1) <> 10 or core.order_drops(v_bulky1) <> 2 then
    raise exception 'order weights wrong';
  end if;
  if (select remaining from public.available_slots(v_gd) where slot_start = v_slot) <> 25 - 5 then raise exception 'bulky orders not counted as more drops'; end if;
  -- Few left (under 20% of the capacity), then full.
  perform public.admin_set_delivery_rules('{"pack_orders_per_hour": 2}');  -- 1 x 2 x 4 = 8 x 90% = 7; 5 used, 2 left = 28%
  select * into r from public.available_slots(v_gd) where slot_start = v_slot;
  if r.capacity <> 7 or r.remaining <> 2 or r.level <> 'open' then raise exception 'level wrong: %', to_jsonb(r); end if;
  perform public.admin_set_delivery_rules('{"few_left_pct": 30}');
  if (select level from public.available_slots(v_gd) where slot_start = v_slot) <> 'few_left' then raise exception 'few left not shown'; end if;
  -- A bulky order that does not fit the 2 drops left is refused once its items are known.
  begin
    perform public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 21), jsonb_build_object('product_id', v_p1, 'quantity', 21)), 'cod', null, 0, null, null, v_slot);
    execute 'set constraints all immediate';
    raise exception 'bulky order over capacity accepted';
  exception when others then if sqlerrm <> 'SLOT_FULL' then raise; end if; end;
  execute 'set constraints all deferred';
  perform public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 18)), 'cod', null, 0, null, null, v_slot);
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';
  select * into r from public.available_slots(v_gd) where slot_start = v_slot;
  if r.remaining <> 0 or r.level <> 'full' then raise exception 'full not shown: %', to_jsonb(r); end if;
  begin
    perform public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), 'cod', null, 0, null, null, v_slot);
    raise exception 'booking in a full slot';
  exception when others then if sqlerrm <> 'SLOT_FULL' then raise; end if; end;
  update public.orders set status = 'cancelled' where store_id = v_gd and slot_start = v_slot and id not in (v_small, v_bulky1, v_bulky2);
  perform public.admin_set_delivery_rules('{"pack_orders_per_hour": 12, "few_left_pct": 20}');

  -- The weekly pattern copied forward: the week of v_day to the next week.
  v_n := public.admin_roster_copy_week(v_gd, v_day, 1);
  if v_n <> 2 or (select count(*) from public.rider_shifts where window_id = v_w9 and day = v_day + 7) <> 2 then
    raise exception 'week not copied: %', v_n;
  end if;
  v := public.admin_roster(v_gd, v_day, 7);
  if jsonb_array_length(v->'shifts') <> 2 or jsonb_array_length(v->'windows') <> 3 or jsonb_array_length(v->'slots') <> 21
     or not exists (select 1 from jsonb_array_elements(v->'riders') x where (x->>'id')::uuid = v_b)
     or exists (select 1 from jsonb_array_elements(v->'riders') x where (x->>'id')::uuid = v_c) then
    raise exception 'roster view wrong: %', v;
  end if;

  -- 4. The plan's input: the godown, rostered riders and limits, the open orders with pins only.
  v := core.two_day_plan_input(v_gd, v_slot);
  if jsonb_array_length(v->'riders') <> 2 or jsonb_array_length(v->'orders') <> 3
     or (v->>'depart_at')::timestamptz <> v_slot - interval '30 minutes' or (v->'riders'->0->>'rider_id')::uuid <> v_b
     or (v->'orders'->0) ? 'recipient_name' or (v->'orders'->0) ? 'phone' then
    raise exception 'plan input wrong: %', v;
  end if;

  -- Hard limits, whoever makes the plan.
  foreach v_err in array array['PLAN_OVER_WEIGHT', 'PLAN_RIDER_NOT_ROSTERED', 'PLAN_OUTSIDE_WINDOW', 'PLAN_ORDER_TWICE', 'PLAN_ORDER_NOT_IN_SLOT'] loop
    begin
      perform core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', case v_err
        when 'PLAN_OVER_WEIGHT' then jsonb_build_array(jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(
               jsonb_build_object('order_id', v_bulky1, 'eta', v_slot + interval '10 minutes'), jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '20 minutes'))))
        when 'PLAN_RIDER_NOT_ROSTERED' then jsonb_build_array(jsonb_build_object('rider_id', v_c, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot))))
        when 'PLAN_OUTSIDE_WINDOW' then jsonb_build_array(jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot_end + interval '1 minute'))))
        when 'PLAN_ORDER_TWICE' then jsonb_build_array(
               jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot))),
               jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot))))
        else jsonb_build_array(jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(jsonb_build_object('order_id', (select id from public.orders where id not in (v_small, v_bulky1, v_bulky2) order by created_at limit 1), 'eta', v_slot))))
        end), v_admin);
      raise exception 'plan over the hard limits accepted (%)', v_err;
    exception when others then
      if sqlerrm <> v_err then
        raise;
      end if;
    end;
  end loop;
  -- With 1 drop per 3 hours the auto takes 1 drop in this slot; a bulky order is 2.
  perform public.admin_set_delivery_rules('{"auto_drops": 1}');
  begin
    perform core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', jsonb_build_array(jsonb_build_object('rider_id', v_b,
              'stops', jsonb_build_array(jsonb_build_object('order_id', v_bulky1, 'eta', v_slot))))), v_admin);
    raise exception 'plan over drops accepted';
  exception when others then if sqlerrm <> 'PLAN_OVER_DROPS' then raise; end if; end;
  perform public.admin_set_delivery_rules('{"auto_drops": 14}');
  if exists (select 1 from public.two_day_plans where store_id = v_gd and slot_start = v_slot) then raise exception 'refused plan kept'; end if;

  -- A plan within the limits: the bike takes the small order, the auto both bulky ones.
  v_plan := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'distance_m', 4200, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot + interval '5 minutes'))),
    jsonb_build_object('rider_id', v_b, 'distance_m', 9100, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '12 minutes'), jsonb_build_object('order_id', v_bulky1, 'eta', v_slot + interval '30 minutes'))))), v_admin);
  if (select status from public.two_day_plans where id = v_plan) <> 'draft'
     or (select release_at from public.two_day_plans where id = v_plan) <> ((v_day - 1) + time '22:00') at time zone 'Asia/Kolkata'
     or (select drops || '/' || kg from public.two_day_routes where plan_id = v_plan and rider_id = v_b) <> '4/21.00'
     or (select order_id from public.two_day_stops where plan_id = v_plan and seq = 1 and route_id = (select id from public.two_day_routes where plan_id = v_plan and rider_id = v_b)) <> v_bulky2 then
    raise exception 'plan not stored as made';
  end if;
  v := public.admin_two_day_plan(v_gd, v_slot);
  if jsonb_array_length(v->'routes') <> 2 or jsonb_array_length(v->'unplanned') <> 0 or v->'plan'->>'status' <> 'draft' or jsonb_array_length(v->'riders') <> 2 then
    raise exception 'plan view wrong: %', v;
  end if;
  if (select rider_id from public.orders where id = v_small) is not null then raise exception 'draft plan assigned riders'; end if;
  -- Made again before release: the old one is superseded.
  v_plan2 := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'osrm', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_small, 'eta', v_slot), jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '12 minutes'),
      jsonb_build_object('order_id', v_bulky1, 'eta', v_slot + interval '30 minutes'))))), null);
  if (select status from public.two_day_plans where id = v_plan) <> 'superseded' then raise exception 'old plan not superseded'; end if;
  v_plan := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot + interval '5 minutes'))),
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '12 minutes'), jsonb_build_object('order_id', v_bulky1, 'eta', v_slot + interval '30 minutes'))))), v_admin);

  -- Released automatically at the set time, not before.
  if public.run_two_day_jobs() <> 0 or (select status from public.two_day_plans where id = v_plan) <> 'draft' then raise exception 'released early'; end if;
  update public.two_day_plans set release_at = now() - interval '1 minute' where id = v_plan;
  v_n := public.run_two_day_jobs();
  if v_n <> 1 or (select status from public.two_day_plans where id = v_plan) <> 'released' then raise exception 'not released at the set time: % %', v_n, (select to_jsonb(p) from public.two_day_plans p where id = v_plan); end if;
  if (select rider_id from public.orders where id = v_small) <> v_a or (select rider_id from public.orders where id = v_bulky1) <> v_b
     or not exists (select 1 from public.order_events where order_id = v_bulky1 and note like 'Rider assigned from the 2-day plan (released automatically)%' and actor_id is null) then
    raise exception 'release did not assign the riders';
  end if;
  if (select count(*) from public.rider_tab_lines where order_id in (v_small, v_bulky1, v_bulky2) and status = 'pending') <> 3 then
    raise exception 'released orders not on the riders'' tabs';
  end if;

  -- After release: only moves; the moved order goes to its new rider.
  begin
    perform core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'osrm', 'routes', '[]'::jsonb), v_admin);
    raise exception 'released plan replaced';
  exception when others then if sqlerrm <> 'PLAN_RELEASED' then raise; end if; end;
  v_plan2 := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_small, 'eta', v_slot + interval '5 minutes'))),
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '12 minutes'))),
    jsonb_build_object('rider_id', v_a, 'stops', '[]'::jsonb))), v_admin, true);
  if (select status from public.two_day_plans where id = v_plan2) <> 'released' or (select rider_id from public.orders where id = v_small) <> v_a then
    raise exception 'moved plan not released';
  end if;
  v_plan2 := core.two_day_plan_save(v_gd, v_slot, jsonb_build_object('travel', 'straight_line', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_bulky2, 'eta', v_slot + interval '12 minutes'),
                                                                   jsonb_build_object('order_id', v_small, 'eta', v_slot + interval '20 minutes'))))), v_admin, true);
  if (select rider_id from public.orders where id = v_small) <> v_b
     or not exists (select 1 from public.order_events where order_id = v_small and note = 'Rider assigned from the 2-day plan' and actor_id = v_admin) then
    raise exception 'move did not reassign the order';
  end if;
  if (select count(*) from jsonb_array_elements(public.admin_two_day_plan(v_gd, v_slot)->'unplanned')) <> 1 then raise exception 'order off the plan not shown'; end if;
  begin
    perform public.admin_roster_set(v_w9, v_day, v_b, false);
    raise exception 'rider on a released plan taken off the roster';
  exception when others then if sqlerrm <> 'ON_RELEASED_PLAN' then raise; end if; end;

  -- The rider's schedule: shifts, and stops once released.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  v := public.rider_my_schedule(14);
  if jsonb_array_length(v->'shifts') <> 2 or jsonb_array_length(v->'shifts'->0->'stops') <> 2 or v->'shifts'->0->>'plan_status' <> 'released'
     or (v->'shifts'->0->'stops'->0->>'order_id')::uuid <> v_bulky2 or v->'shifts'->1->'stops' <> 'null'::jsonb or v->'work'->>'vehicle_type' <> 'auto' then
    raise exception 'rider schedule wrong: %', v;
  end if;
  begin
    perform public.admin_two_day_plan(v_gd, v_slot);
    raise exception 'rider read the plan';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rider_my_schedule(7);
    raise exception 'customer read a schedule';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;

  -- Only the edge function (service key) reads plan input and saves plans.
  if has_function_privilege('authenticated', 'public.two_day_plan_save(uuid, timestamptz, jsonb, uuid, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.two_day_plan_input(uuid, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.run_two_day_jobs()', 'execute')
     or not has_function_privilege('service_role', 'public.two_day_plan_save(uuid, timestamptz, jsonb, uuid, boolean)', 'execute')
     or has_function_privilege('ai_service', 'public.two_day_plan_input(uuid, timestamptz)', 'execute')
     or not has_function_privilege('anon', 'public.available_slots(uuid)', 'execute') then
    raise exception 'plan function grants wrong';
  end if;

  -- The old rule for a godown that does not follow its roster: the window's cap, orders one each.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_slots_from_roster(v_gd, false);
  if (select capacity from public.available_slots(v_gd) where slot_start = (v_day + time '14:00') at time zone 'Asia/Kolkata') <> 30 then
    raise exception 'old rule lost';
  end if;
  raise notice 'two-day: ok';
end $$;
rollback;
