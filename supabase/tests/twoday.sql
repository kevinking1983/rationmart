-- Runs after smoke.sql. twoday build (0194, points 217 and 218). 217, with its switch Off then On: "Change delivery
-- slot" once per order until the cut-off, to a slot with room (checked live); nobody home on a 2-day order gives one
-- redelivery offer (not when refused at the door); support cannot file the failed delivery while it is open; the
-- customer's choice puts the order back to ready, rider-less, in the new slot with the fee (a cash part on an order
-- paid ahead, added to the cash on a cash order); a second choice, a lapsed offer and a switched-off choice are
-- refused. 218: no window before the plan is released; at release one "comes ... between" message per order, the
-- window on the order (the stop time widened to the width in Settings, kept inside the slot); a change after release
-- tells the customer once; after pickup the live map instead. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900082');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_day date := (now() at time zone 'Asia/Kolkata')::date + 2;
  v_w9 uuid;
  v_slot timestamptz;
  v_slot2 timestamptz;
  v_slot2_end timestamptz;
  v_p uuid;
  v_items jsonb;
  v_o1 uuid;
  v_o2 uuid;
  v_o3 uuid;
  v_o4 uuid;
  v_o5 uuid;
  v_total bigint;
  v_fee bigint;
  v_cod bigint;
  v_plan uuid;
  v_t uuid;
  v jsonb;
  v_n integer;
  o public.orders%rowtype;
begin
  if v_admin is null or v_agent is null or v_a is null or v_b is null or v_gd is null or v_addr is null or v_other is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  select id into v_w9 from public.delivery_slot_windows where store_id = v_gd and start_time = '09:00';
  v_slot := (v_day + time '09:00') at time zone 'Asia/Kolkata';
  v_slot2 := ((v_day + 1) + time '09:00') at time zone 'Asia/Kolkata';
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;
  update public.orders set status = 'cancelled' where store_id = v_gd and slot_start >= now();
  -- Two 2-day riders on the 9 am slot of both days, one packer: slots follow the roster.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_rider_work(v_a, 'bike', true, true);
  perform public.admin_set_rider_work(v_b, 'auto', false, true);
  perform public.admin_set_slots_from_roster(v_gd, true);
  perform public.admin_roster_set(v_w9, v_day, v_a, true);
  perform public.admin_roster_set(v_w9, v_day, v_b, true);
  perform public.admin_roster_set(v_w9, v_day + 1, v_a, true);
  perform public.admin_roster_set(v_w9, v_day + 1, v_b, true);
  insert into public.store_members (store_id, user_id, role) values (v_gd, v_staff, 'staff') on conflict do nothing;
  select slot_end into v_slot2_end from public.available_slots(v_gd) where slot_start = v_slot2;
  if v_slot2_end is null or not exists (select 1 from public.available_slots(v_gd) where slot_start = v_slot) then
    raise exception 'test slots not offered';
  end if;
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_gd
   where p.orderable and p.is_active and p.price > 0 and i.listed and i.quantity - i.reserved >= 20 order by p.slug limit 1;
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1));
  perform set_config('request.jwt.claim.sub', '', true);
  v_o1 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_o2 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v := public.place_order(v_user, v_gd, v_addr, v_items, 'upi', null, 0, null, null, v_slot);
  v_o3 := (v->>'order_id')::uuid;
  perform public.confirm_payment(v_o3, 'twoday_o3', 'pay_twoday_o3', 'upi', null, (v->>'total')::bigint);
  v_o4 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  v_o5 := (public.place_order(v_user, v_gd, v_addr, v_items, 'cod', null, 0, null, null, v_slot)->>'order_id')::uuid;
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';

  -- ---------------------------------------------------------------------------------------------
  -- Settings: admins only, ranges checked, logged; Off to start, and on the "Built, waiting for you" list.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_set_two_day_rules('{"slot_change_on": true}');
    raise exception 'customer changed the rules';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_two_day_rules();
  if (v->>'slot_change_on')::boolean or (v->>'redelivery_fee')::bigint <> 4000 or (v->>'redelivery_hours')::int <> 24 or (v->>'window_min')::int <> 60 then
    raise exception 'starting rules wrong: %', v;
  end if;
  begin
    perform public.admin_set_two_day_rules('{"window_min": 10}');
    raise exception 'window of 10 minutes accepted';
  exception when others then if sqlerrm <> 'BAD_RULES' then raise; end if; end;
  begin
    perform public.admin_set_two_day_rules('{"no_such": 1}');
    raise exception 'unknown rule accepted';
  exception when others then if sqlerrm <> 'BAD_RULES' then raise; end if; end;
  if not exists (select 1 from core.setup_switches() s where s.key = 'two_day_rules.slot_change_on' and s.feature) then
    raise exception 'switch not on the ready features list';
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- 217 with the switch Off: nothing changes.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.two_day_order(v_o1);
  if (v->>'switch_on')::boolean or (v->'slot_change'->>'can')::boolean or v->'slot_change'->>'why' <> 'off'
     or jsonb_array_length(v->'slot_change'->'options') <> 0 or v->'window' <> 'null'::jsonb or v->'redelivery' <> 'null'::jsonb then
    raise exception 'Off: state wrong: %', v;
  end if;
  begin
    perform public.order_change_slot(v_o1, v_slot2);
    raise exception 'Off: slot changed';
  exception when others then if sqlerrm <> 'TWO_DAY_CHANGES_OFF' then raise; end if; end;
  -- Nobody home while Off: no offer.
  update public.orders set rider_id = v_a where id = v_o5;
  perform public.advance_order(v_o5, 'out_for_delivery', v_admin, null);
  insert into public.order_door (order_id, rider_id, arrived_at, gave_up_at, gave_up_kind) values (v_o5, v_a, now() - interval '20 minutes', now(), 'not_answering');
  if exists (select 1 from public.two_day_redeliveries where order_id = v_o5) then raise exception 'Off: offer made'; end if;
  begin
    perform public.order_redeliver(v_o5, v_slot2);
    raise exception 'Off: redelivered';
  exception when others then if sqlerrm <> 'TWO_DAY_CHANGES_OFF' then raise; end if; end;
  -- A 10-minute or B2B order has no 2-day state.
  if public.two_day_order((select id from public.orders where channel = 'ten_min' and user_id = v_user order by created_at limit 1)) is not null then
    raise exception 'a 10-minute order has a 2-day state';
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- 217 with the switch On: change the slot once.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_set_two_day_rules('{"slot_change_on": true}');
  if not (v->>'slot_change_on')::boolean or v->>'updated_by_name' is null then raise exception 'switch not on: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'two_day_rules') then raise exception 'switch change not logged'; end if;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.two_day_order(v_o1);
    raise exception 'another customer read the order';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  begin
    perform public.order_change_slot(v_o1, v_slot2);
    raise exception 'another customer moved the order';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.two_day_order(v_o1);
  if not (v->'slot_change'->>'can')::boolean or (v->'slot_change'->>'until')::timestamptz <> ((v_day - 1) + time '20:00') at time zone 'Asia/Kolkata'
     or not exists (select 1 from jsonb_array_elements(v->'slot_change'->'options') x where (x->>'slot_start')::timestamptz = v_slot2)
     or exists (select 1 from jsonb_array_elements(v->'slot_change'->'options') x where (x->>'slot_start')::timestamptz = v_slot) then
    raise exception 'On: slot change state wrong: %', v;
  end if;
  begin
    perform public.order_change_slot(v_o1, v_slot);
    raise exception 'same slot accepted';
  exception when others then if sqlerrm <> 'SAME_SLOT' then raise; end if; end;
  begin
    perform public.order_change_slot(v_o1, ((v_day + 1) + time '14:00') at time zone 'Asia/Kolkata');  -- nobody rostered
    raise exception 'slot without riders accepted';
  exception when others then if sqlerrm <> 'SLOT_UNAVAILABLE' then raise; end if; end;
  -- A full slot is refused, checked on the server.
  update public.delivery_slot_windows set capacity = 1 where id = v_w9;   -- 1 x 90% = 0
  begin
    perform public.order_change_slot(v_o1, v_slot2);
    raise exception 'full slot accepted';
  exception when others then if sqlerrm <> 'SLOT_FULL' then raise; end if; end;
  update public.delivery_slot_windows set capacity = 30 where id = v_w9;
  v := public.order_change_slot(v_o1, v_slot2);
  select * into o from public.orders where id = v_o1;
  if o.slot_start <> v_slot2 or o.slot_end <> v_slot2_end or o.status <> 'placed' or (v->'slot_change'->>'can')::boolean
     or v->'slot_change'->>'why' <> 'changed' or (v->'slot_change'->'done'->>'from_start')::timestamptz <> v_slot
     or not (v->'slot_change'->'done'->>'by_customer')::boolean then
    raise exception 'slot not changed: % %', to_jsonb(o), v;
  end if;
  if not exists (select 1 from public.order_events where order_id = v_o1 and actor_id = v_user and note like 'Delivery slot changed by the customer (once):%') then
    raise exception 'slot change not logged';
  end if;
  begin
    perform public.order_change_slot(v_o1, v_slot);
    raise exception 'second change accepted';
  exception when others then if sqlerrm <> 'SLOT_CHANGED_ONCE' then raise; end if; end;
  -- After the cut-off (a slot today: its cut-off was yesterday at 8 pm): refused.
  update public.orders set slot_start = now() + interval '3 hours', slot_end = now() + interval '6 hours' where id = v_o2;
  if (public.two_day_order(v_o2)->'slot_change'->>'why') <> 'closed' then raise exception 'cut-off not shown'; end if;
  begin
    perform public.order_change_slot(v_o2, v_slot2);
    raise exception 'change after the cut-off accepted';
  exception when others then if sqlerrm <> 'SLOT_CHANGE_CLOSED' then raise; end if; end;
  update public.orders set status = 'cancelled' where id = v_o2;

  -- ---------------------------------------------------------------------------------------------
  -- 217 with the switch On: nobody home, deliver again.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  update public.orders set rider_id = v_a where id in (v_o3, v_o4);
  perform public.advance_order(v_o3, 'out_for_delivery', v_admin, null);
  perform public.advance_order(v_o4, 'out_for_delivery', v_admin, null);
  -- Refused at the door: no offer.
  insert into public.order_door (order_id, rider_id, arrived_at, gave_up_at, gave_up_kind) values (v_o4, v_a, now() - interval '20 minutes', now(), 'refused');
  if exists (select 1 from public.two_day_redeliveries where order_id = v_o4) then raise exception 'offer made for a refusal'; end if;
  update public.order_door set gave_up_at = null, gave_up_kind = null where order_id = v_o4;
  update public.order_door set gave_up_at = now(), gave_up_kind = 'not_answering' where order_id = v_o4;
  -- Not answering on the prepaid one, with the rider's ticket for support.
  insert into public.order_door (order_id, rider_id, arrived_at, gave_up_at, gave_up_kind) values (v_o3, v_a, now() - interval '20 minutes', now(), 'not_answering');
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v_t := (core.door_ticket((select x from public.orders x where x.id = v_o3), 'Rider: not answering', 'Your delivery partner could not reach you.', '{}'::jsonb)->>'ticket_id')::uuid;
  if (select count(*) from public.two_day_redeliveries where order_id in (v_o3, v_o4) and fee = 4000 and chosen_at is null
        and expires_at between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute') <> 2 then
    raise exception 'offers not made: %', (select jsonb_agg(to_jsonb(d)) from public.two_day_redeliveries d);
  end if;
  if (select count(*) from public.notify_sends where order_id in (v_o3, v_o4) and kind = 'redelivery' and body like '%₹40%') <> 2
     or (select message_id from public.two_day_redeliveries where order_id = v_o3) is null then
    raise exception 'offer messages not kept';
  end if;
  -- Giving up again (a second press) makes no second offer.
  update public.order_door set gave_up_at = now() where order_id = v_o3;
  if (select count(*) from public.notify_sends where order_id = v_o3 and kind = 'redelivery') <> 1 then raise exception 'second offer message'; end if;
  -- Support waits for the customer's choice.
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock', 'No answer');
    raise exception 'failed delivery filed during the offer';
  exception when others then if sqlerrm <> 'REDELIVERY_OFFERED' then raise; end if; end;
  -- The customer's page: the offer and the slots.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.two_day_order(v_o3);
  if v->'redelivery'->>'state' <> 'open' or not (v->'redelivery'->>'open')::boolean or (v->'redelivery'->>'fee')::bigint <> 4000
     or not exists (select 1 from jsonb_array_elements(v->'redelivery'->'options') x where (x->>'slot_start')::timestamptz = v_slot2)
     or not (v->>'live')::boolean then
    raise exception 'offer state wrong: %', v;
  end if;
  begin
    perform public.order_redeliver(v_o3, ((v_day + 1) + time '14:00') at time zone 'Asia/Kolkata');
    raise exception 'redelivery to a slot without riders';
  exception when others then if sqlerrm <> 'SLOT_UNAVAILABLE' then raise; end if; end;
  -- Prepaid: the fee is a cash part collected at the door.
  select total, delivery_fee into v_total, v_fee from public.orders where id = v_o3;
  v := public.order_redeliver(v_o3, v_slot2);
  select * into o from public.orders where id = v_o3;
  if o.status <> 'ready' or o.rider_id is not null or o.slot_start <> v_slot2 or o.total <> v_total + 4000 or o.delivery_fee <> v_fee + 4000
     or o.redelivery_fee <> 4000 or v->'redelivery'->>'state' <> 'chosen' then
    raise exception 'redelivery wrong: % %', to_jsonb(o), v;
  end if;
  if (select coalesce(sum(amount), 0) from public.payments where order_id = v_o3 and provider = 'cod' and status = 'created') <> 4000
     or public.order_cash_to_collect(v_o3) <> 4000 then
    raise exception 'prepaid fee not to collect: %', (select jsonb_agg(to_jsonb(p)) from public.payments p where p.order_id = v_o3);
  end if;
  if (select gave_up_at from public.order_door where order_id = v_o3) is not null or (select arrived_at from public.order_door where order_id = v_o3) is not null then
    raise exception 'door not cleared for the new visit';
  end if;
  if not exists (select 1 from public.order_events where order_id = v_o3 and status = 'ready' and actor_id = v_user and note like 'Redelivery chosen by the customer:%')
     or not exists (select 1 from public.support_messages where ticket_id = v_t and internal and body like 'The customer chose redelivery:%') then
    raise exception 'redelivery not logged';
  end if;
  begin
    perform public.order_redeliver(v_o3, v_slot2);
    raise exception 'second redelivery';
  exception when others then if sqlerrm <> 'REDELIVERY_USED' then raise; end if; end;
  -- Cash order: the fee joins the cash.
  v_cod := (select amount from public.payments where order_id = v_o4 and provider = 'cod');
  perform public.order_redeliver(v_o4, v_slot2);
  if (select amount from public.payments where order_id = v_o4 and provider = 'cod') <> v_cod + 4000
     or public.order_cash_to_collect(v_o4) <> (select total from public.orders where id = v_o4) then
    raise exception 'cash fee wrong';
  end if;
  -- A lapsed offer: refused, and support may file the failed delivery as before.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.two_day_redeliveries (order_id, offered_at, expires_at, fee, from_start, from_end)
  values (v_o5, now() - interval '25 hours', now() - interval '1 hour', 4000, v_slot, v_slot + interval '4 hours');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.order_redeliver(v_o5, v_slot2);
    raise exception 'lapsed offer chosen';
  exception when others then if sqlerrm <> 'REDELIVERY_LAPSED' then raise; end if; end;
  if public.two_day_order(v_o5)->'redelivery'->>'state' <> 'lapsed' then raise exception 'lapsed not shown'; end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v_t := (core.door_ticket((select x from public.orders x where x.id = v_o5), 'Rider: not answering', 'Your delivery partner could not reach you.', '{}'::jsonb)->>'ticket_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v := public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock', 'No answer, no choice in 24 hours');
  if v->>'status' <> 'approval_required' then raise exception 'failed delivery not filed after the offer lapsed: %', v; end if;

  -- ---------------------------------------------------------------------------------------------
  -- 218: the window from the released plan.
  -- ---------------------------------------------------------------------------------------------
  -- The moved order (o1), the prepaid redelivered one (o3) and the cash one (o4) in the next day's 9 am slot.
  v_plan := core.two_day_plan_save(v_gd, v_slot2, jsonb_build_object('travel', 'osrm', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_o1, 'eta', v_slot2 + interval '30 minutes'), jsonb_build_object('order_id', v_o3, 'eta', v_slot2 + interval '75 minutes'))),
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_o4, 'eta', v_slot2 + interval '10 minutes'))))), v_admin);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.two_day_order(v_o3)->'window' <> 'null'::jsonb then raise exception 'window before release'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform core.two_day_release(v_plan, v_admin);
  if (select count(*) from public.two_day_windows where order_id in (v_o1, v_o3, v_o4)) <> 3
     or (select count(*) from public.notify_sends where order_id in (v_o1, v_o3, v_o4) and kind = 'delivery_window' and title = 'Your delivery time'
           and body like 'Your RationMart order comes % between % and %.') <> 3 then
    raise exception 'release messages wrong: %', (select jsonb_agg(jsonb_build_object('t', title, 'b', body)) from public.notify_sends where kind = 'delivery_window');
  end if;
  if (select body from public.notify_sends where order_id = v_o1 and kind = 'delivery_window') not like '%between 9 am and 10 am.' then
    raise exception 'window words wrong: %', (select body from public.notify_sends where order_id = v_o1 and kind = 'delivery_window');
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  -- o3: 10:15 widened to an hour: 9:45 to 10:45. o4: 9:10 kept inside the slot: 9 to 10.
  v := public.two_day_order(v_o3);
  if (v->'window'->>'from')::timestamptz <> v_slot2 + interval '45 minutes' or (v->'window'->>'to')::timestamptz <> v_slot2 + interval '105 minutes'
     or (v->'window'->>'changed')::boolean or (v->>'live')::boolean then
    raise exception 'window wrong: %', v;
  end if;
  v := public.two_day_order(v_o4);
  if (v->'window'->>'from')::timestamptz <> v_slot2 or (v->'window'->>'to')::timestamptz <> v_slot2 + interval '60 minutes' then
    raise exception 'window not kept inside the slot: %', v;
  end if;
  if (select rider_id from public.orders where id = v_o3) <> v_a then raise exception 'redelivered order not taken by the plan'; end if;
  -- Released again (an admin's early release, or the job) tells nobody twice.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform core.two_day_release(v_plan, v_admin);
  if (select count(*) from public.notify_sends where order_id in (v_o1, v_o3, v_o4) and kind = 'delivery_window') <> 3 then raise exception 'told twice'; end if;
  -- Changed after release (o3 moved later): one "New delivery time" message; a second change only updates the page.
  v_plan := core.two_day_plan_save(v_gd, v_slot2, jsonb_build_object('travel', 'osrm', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_o1, 'eta', v_slot2 + interval '30 minutes'), jsonb_build_object('order_id', v_o3, 'eta', v_slot2 + interval '120 minutes'))),
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_o4, 'eta', v_slot2 + interval '10 minutes'))))), v_admin, true);
  if (select count(*) from public.notify_sends where order_id = v_o3 and kind = 'delivery_window' and title = 'New delivery time' and body like 'Your RationMart order now comes %') <> 1
     or (select count(*) from public.notify_sends where order_id in (v_o1, v_o4) and kind = 'delivery_window') <> 2 then
    raise exception 'change not told once';
  end if;
  v_plan := core.two_day_plan_save(v_gd, v_slot2, jsonb_build_object('travel', 'osrm', 'routes', jsonb_build_array(
    jsonb_build_object('rider_id', v_a, 'stops', jsonb_build_array(
      jsonb_build_object('order_id', v_o1, 'eta', v_slot2 + interval '30 minutes'), jsonb_build_object('order_id', v_o3, 'eta', v_slot2 + interval '150 minutes'))),
    jsonb_build_object('rider_id', v_b, 'stops', jsonb_build_array(jsonb_build_object('order_id', v_o4, 'eta', v_slot2 + interval '10 minutes'))))), v_admin, true);
  if (select count(*) from public.notify_sends where order_id = v_o3 and kind = 'delivery_window') <> 2 then raise exception 'second change told'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.two_day_order(v_o3);
  if (v->'window'->>'from')::timestamptz <> v_slot2 + interval '120 minutes' or not (v->'window'->>'changed')::boolean then
    raise exception 'changed window not shown: %', v;
  end if;
  -- The width from Settings.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_two_day_rules('{"window_min": 90}');
  select * into o from public.orders where id = v_o1;
  if (select window_to - window_from from core.two_day_window(v_o1)) <> interval '90 minutes' then raise exception 'window width not from Settings'; end if;
  -- Staff of the godown and support read it too (the Console's card).
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  if public.two_day_order(v_o1)->'window' = 'null'::jsonb then raise exception 'support cannot read the window'; end if;
  -- Picked up: the live map instead of the window.
  perform public.advance_order(v_o1, 'picked_up', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.two_day_order(v_o1);
  if v->'window' <> 'null'::jsonb or not (v->>'live')::boolean then raise exception 'picked up still shows the window: %', v; end if;

  -- With the switch Off again: no choice; support is not held back.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_two_day_rules('{"slot_change_on": false}');
  delete from public.two_day_redeliveries where order_id = v_o5;
  insert into public.two_day_redeliveries (order_id, offered_at, expires_at, fee) values (v_o5, now(), now() + interval '1 hour', 4000);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.order_redeliver(v_o5, v_slot2);
    raise exception 'Off again: redelivered';
  exception when others then if sqlerrm <> 'TWO_DAY_CHANGES_OFF' then raise; end if; end;

  -- Grants: nothing without a login; the server and the app's people only.
  if has_function_privilege('anon', 'public.two_day_order(uuid)', 'execute') or has_function_privilege('anon', 'public.order_redeliver(uuid, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.order_change_slot(uuid, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'core.two_day_tell_windows(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.order_change_slot(uuid, timestamptz)', 'execute') then
    raise exception 'grants wrong';
  end if;
  raise notice 'twoday: ok';
end $$;
rollback;
