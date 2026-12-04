-- 0158 (reviewer rv-orders, 4 Dec 2026): the rider run (0156) takes an order's row before its place on
-- the waiting list, and closes no-rider alerts whose order is no longer on the list.
--
-- 1. Deadlock between the run and the order's own changes. run_rider_assign (0156) locked the waiting
--    list's rows first (for update skip locked, fetched ten at a time) and then, inside
--    auto_assign_rider, the order's row. Everything that changes a waiting order does it the other
--    way round: it updates the order (its row locked) and the trigger orders_auto_assign then takes the
--    order off the list (rider_wait_done deletes the list's row). So staff giving the order a rider by
--    hand (the very thing the no-rider alert asks for), a rider claiming it from the pool, a cancel or a
--    simulation's step on an order the run had already fetched waited for the run while the run waited
--    for them: Postgres broke the deadlock after a second by failing one of them ("deadlock detected"),
--    either the person's press or the whole run (every rider it had just given, rolled back).
--    Now the run takes the order's row first, with skip locked: an order being changed right now is
--    left to that change (its own trigger handles it) and to the next run; then its place on the list,
--    also with skip locked. The run never waits for an order's row, so it can no longer be in a cycle.
-- 2. An open no-rider alert whose order is no longer on the list closes (as moved on) at the next run.
--    The list's row and the alert close together (rider_wait_done), except when the order itself is
--    deleted: a void in Console 2 on the test system cascades the list's row away and left the alert
--    open on Dashboard > Alerts (and ringing until Seen) for good.
--
-- Replaced: public.run_rider_assign (latest 0156). Nothing else changes; a fixed rule, not AI.

create or replace function public.run_rider_assign()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.rider_waits%rowtype;
  o public.orders%rowtype;
  v_id uuid;
  v_alert_min integer := (core.rider_rules()).no_rider_alert_min;
  v_assigned integer := 0;
  v_waiting integer := 0;
  v_alerted integer := 0;
begin
  -- Orders that lost their rider some other way, or waited from before the list.
  insert into public.rider_waits (order_id, store_id)
  select x.id, x.store_id from public.orders x
   where x.rider_id is null and x.status in ('packing', 'ready') and core.rider_wanted(x)
  on conflict (order_id) do nothing;
  -- Orders that no longer wait.
  for w in select r.* from public.rider_waits r join public.orders x on x.id = r.order_id where not core.rider_wanted(x) for update of r skip locked loop
    perform core.rider_wait_done(w.order_id, case when (select rider_id from public.orders where id = w.order_id) is not null then 'rider_assigned' else 'order_moved' end);
  end loop;
  -- rv-orders (0158): alerts whose order left the list without rider_wait_done (the order deleted).
  update public.console_alerts a set closed_at = now(), close_reason = 'order_moved', updated_at = now()
   where a.kind = 'no_rider' and a.closed_at is null
     and not exists (select 1 from public.rider_waits r where r.order_id::text = a.details->>'order_id');

  for v_id in select r.order_id from public.rider_waits r order by r.waiting_since, r.order_id limit 100 loop
    -- rv-orders (0158): the order's row first, then its place on the list, as every change to the order
    -- takes them (the update, then the trigger). Skip locked on both: an order being changed right now
    -- is left to that change and to the next run, and a run never waits for an order.
    perform 1 from public.orders where id = v_id for update skip locked;
    continue when not found;
    select * into w from public.rider_waits where order_id = v_id for update skip locked;
    continue when not found;
    update public.rider_waits set tries = tries + 1, last_try_at = now() where order_id = w.order_id;
    if public.auto_assign_rider(w.order_id) is not null then
      perform core.rider_wait_done(w.order_id, 'rider_assigned');
      v_assigned := v_assigned + 1;
      continue;
    end if;
    v_waiting := v_waiting + 1;
    if w.alerted_at is null and w.waiting_since <= now() - make_interval(mins => v_alert_min) then
      select * into o from public.orders where id = w.order_id;
      insert into public.console_alerts (kind, store_id, details)
      values ('no_rider', o.store_id, jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'channel', o.channel,
                                                        'since', w.waiting_since, 'minutes', v_alert_min))
      on conflict do nothing;
      update public.rider_waits set alerted_at = now() where order_id = w.order_id;
      v_alerted := v_alerted + 1;
    end if;
  end loop;
  return jsonb_build_object('assigned', v_assigned, 'waiting', v_waiting, 'alerted', v_alerted);
end;
$$;
revoke execute on function public.run_rider_assign() from public, anon, authenticated;
grant execute on function public.run_rider_assign() to service_role;
