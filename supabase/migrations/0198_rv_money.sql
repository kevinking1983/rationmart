-- 0198: fixes from the review of this pause's money code (reviewer "rv-money3", 7 Dec 2026). Fixed rules only;
-- nothing here is AI.
--
-- 1. The rider's "Cash today" (rider_cash_today: the Home card, and the voice assistant's "how much cash") counted
--    only pay-on-delivery orders, so a redelivery fee on an order paid ahead (twoday, 0194: the cash part the rider
--    collects at the door, order_cash_to_collect) was left out: the card said nothing to collect while the order
--    said "Collect ₹40". It now counts every order with cash to collect.
-- 2. Small refunds in minutes (recall, 0195): the speed rule ran on refunds Console 2 puts back with a voided order
--    (ration.restoring), so a refund sent at standard speed before the rule was On came back as "instant", with the
--    gateway's fee in Reports > Margin and "should reach you in minutes" on the order page. A restore now keeps the
--    refund as it was.
--
-- Replaced (latest definitions in brackets): public.rider_cash_today (0168), core.refund_speed_pick (0195). Same
-- signatures; grants unchanged (create or replace keeps them). No tables.

-- ---------------------------------------------------------------------------------------------
-- 1. Cash today: an order paid ahead with a redelivery fee to collect
-- ---------------------------------------------------------------------------------------------
-- As 0168, with (rv-money3) the orders paid ahead that carry a redelivery fee in "to collect".
create or replace function public.rider_cash_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := (v_day::timestamp at time zone 'Asia/Kolkata');
  v_cash bigint;
  v_upi bigint;
  v_cash_n integer;
  v_upi_n integer;
  v_handed bigint;
  v_carried bigint;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0), coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0),
         count(*) filter (where p.collected_via = 'cash'), count(*) filter (where p.collected_via = 'upi')
    into v_cash, v_upi, v_cash_n, v_upi_n
    from public.payments p
   where p.provider = 'cod' and p.collected_by = auth.uid() and p.collected_at >= v_from;
  v_handed := (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at >= v_from);
  -- rvops (0168, R11 review): everything still with the rider at midnight, however many days back it
  -- was collected or handed over (a handover after midnight of the day before's cash cancelled
  -- yesterday's evening cash when only yesterday was counted).
  v_carried := greatest(0,
    (select coalesce(sum(p.amount), 0) from public.payments p
      where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by = auth.uid() and p.collected_at < v_from)
    - (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at < v_from));
  return jsonb_build_object(
    'day', v_day,
    'collected_cash', v_cash, 'cash_orders', v_cash_n,
    'collected_upi', v_upi, 'upi_orders', v_upi_n,
    -- rv-money3 (0198): an order paid ahead with a redelivery fee (twoday, 0194) has cash to collect too.
    'to_collect', (select coalesce(sum(public.order_cash_to_collect(o.id)), 0) from public.orders o
                    where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
                      and (o.payment_method = 'cod' or o.redelivery_fee > 0)),
    'to_collect_orders', (select count(*) from public.orders o
                           where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
                             and (o.payment_method = 'cod' or o.redelivery_fee > 0)
                             and public.order_cash_to_collect(o.id) > 0),
    'handed_over', v_handed,
    'carried', v_carried,
    'cash_in_hand', greatest(0, v_carried + v_cash - v_handed));
end;
$$;


-- ---------------------------------------------------------------------------------------------
-- 2. Small refunds in minutes: a restored refund keeps its speed
-- ---------------------------------------------------------------------------------------------
-- As 0195, with (rv-money3) nothing chosen for a refund Console 2 restores.
create or replace function core.refund_speed_pick()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.instant_refund_settings%rowtype := core.instant_refund_settings();
begin
  -- rv-money3 (0198): a refund Console 2 puts back with a voided order (ration.restoring) keeps the speed it had
  -- (none while the rule was Off): it was sent long ago, so it gets no speed and no fee now.
  if coalesce(current_setting('ration.restoring', true), '') = 'on' then
    return new;
  end if;
  if new.speed is null and coalesce(v.is_on, false)
     and exists (select 1 from public.payments p join public.orders o on o.id = p.order_id
                  where p.id = new.payment_id and o.channel is distinct from 'b2b') then
    new.speed := case when new.amount <= v.max_paise then 'instant' else 'standard' end;
  end if;
  if new.speed = 'instant' then
    new.instant_fee := coalesce(new.instant_fee, v.fee_paise, 0);
  else
    new.instant_fee := null;
  end if;
  return new;
end;
$$;


