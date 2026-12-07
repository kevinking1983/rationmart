-- rv-tests3 (0203): Console 2 bringing back an order it voided (ration.restoring, set by ration-owner's
-- owner.unvoid_order) puts the order's door record and refunds back as they were. With the 2-day slot change switch
-- On, a 2-day door record nobody answered is no new "nobody home" (no fresh offer, timeline line or message); with
-- Small refunds in minutes On, a refund queued while it was Off keeps no speed and no fee. Outside a restore both
-- triggers work as before. Runs after smoke.sql and the seeds; everything is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_order uuid;
  v_user uuid;
  v_pay uuid;
  v_events int;
  v_msgs int;
  v_speed text;
begin
  select id, user_id into v_order, v_user from public.orders where channel = 'two_day' order by created_at limit 1;
  if v_order is null then raise exception 'rv-tests3: the smoke data should have a 2-day order'; end if;
  update public.orders set status = 'out_for_delivery', rider_id = (select id from public.profiles where phone = '919999900012'),
         slot_start = coalesce(slot_start, now() + interval '1 day'), slot_end = coalesce(slot_end, now() + interval '1 day 3 hours')
   where id = v_order;
  delete from public.two_day_redeliveries where order_id = v_order;
  delete from public.order_door where order_id = v_order;
  update public.two_day_rules set slot_change_on = true where id;
  update public.instant_refund_settings set is_on = true, fee_paise = 300 where id;
  select count(*) into v_events from public.order_events where order_id = v_order;
  select count(*) into v_msgs from public.notify_sends where user_id = v_user and kind = 'redelivery';

  -- 1. A restore: the door record comes back with "not answering"; no fresh offer, line or message.
  perform set_config('ration.restoring', 'on', true);
  insert into public.order_door (order_id, rider_id, arrived_at, arrived_m, gave_up_at, gave_up_kind, gave_up_m, wait_min, calls_needed, calls_made)
  select v_order, o.rider_id, now() - interval '2 days', 15, now() - interval '2 days', 'not_answering', 15, 10, 3, 3 from public.orders o where o.id = v_order;
  if exists (select 1 from public.two_day_redeliveries where order_id = v_order) then
    raise exception 'rv-tests3: a restored door record should not make a fresh redelivery offer';
  end if;
  if (select count(*) from public.order_events where order_id = v_order) <> v_events
     or (select count(*) from public.notify_sends where user_id = v_user and kind = 'redelivery') <> v_msgs then
    raise exception 'rv-tests3: a restored door record should add no timeline line and no message';
  end if;

  -- 2. A restore: a refund queued while Small refunds in minutes was Off comes back with no speed and no fee; one that
  -- went instant keeps its own fee.
  select id into v_pay from public.payments where order_id = v_order order by created_at limit 1;
  if v_pay is null then
    insert into public.payments (order_id, provider, method, amount, status) values (v_order, 'cod', 'cod', 10000, 'captured') returning id into v_pay;
  end if;
  insert into public.refunds (payment_id, amount, status) values (v_pay, 5000, 'processed')
  returning coalesce(speed, 'none') || '/' || coalesce(instant_fee::text, '-') into v_speed;
  if v_speed <> 'none/-' then raise exception 'rv-tests3: a restored refund queued while Off should keep no speed (got %)', v_speed; end if;
  insert into public.refunds (payment_id, amount, status, speed, instant_fee) values (v_pay, 4000, 'processed', 'instant', 200)
  returning coalesce(speed, 'none') || '/' || coalesce(instant_fee::text, '-') into v_speed;
  if v_speed <> 'instant/200' then raise exception 'rv-tests3: a restored instant refund should keep its own fee (got %)', v_speed; end if;

  -- 3. Not a restore: as before (the offer, its line and its message; the refund's speed from the switch).
  perform set_config('ration.restoring', '', true);
  delete from public.order_door where order_id = v_order;
  insert into public.order_door (order_id, rider_id, arrived_at, arrived_m, gave_up_at, gave_up_kind, gave_up_m, wait_min, calls_needed, calls_made)
  select v_order, o.rider_id, now() - interval '10 minutes', 15, now(), 'not_answering', 15, 10, 3, 3 from public.orders o where o.id = v_order;
  if not exists (select 1 from public.two_day_redeliveries where order_id = v_order and chosen_at is null and expires_at > now())
     or (select count(*) from public.order_events where order_id = v_order) <> v_events + 1
     or (select count(*) from public.notify_sends where user_id = v_user and kind = 'redelivery') <> v_msgs + 1 then
    raise exception 'rv-tests3: outside a restore, nobody home should make the offer, its line and its message';
  end if;
  insert into public.refunds (payment_id, amount, status) values (v_pay, 5000, 'pending')
  returning coalesce(speed, 'none') || '/' || coalesce(instant_fee::text, '-') into v_speed;
  if v_speed <> 'instant/300' then raise exception 'rv-tests3: outside a restore, a small refund should be instant with the fee (got %)', v_speed; end if;

  raise notice 'rv-tests3: a restore leaves the redelivery offer and the refund speed as they were OK';
end $$;

rollback;
