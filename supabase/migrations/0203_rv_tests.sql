-- 0203: review of the pause of 6 Dec 2026 (rv-tests3: the test system and Console 2). Console 2's restore of a voided
-- order (ration-owner owner.unvoid_order, which sets ration.restoring) put the order's rows back with the triggers on,
-- and two triggers of this pause treated the rows put back as new:
--   - the door record of a 2-day order nobody answered (0194, point 217): with the slot change switch On, an order
--     still out for delivery got a fresh redelivery offer (a new 24 hours to choose, a new line on its timeline and a
--     second "We couldn't reach you" message, pushed to the phone) in place of its own offer from the snapshot;
--   - its refunds (0195, point 216): with Small refunds in minutes On, a refund queued while it was Off came back as an
--     instant refund with the gateway's fee (counted in Reports > Margin), though it never went at that speed.
-- Both now leave a restore alone, as the welcome offer check (0190) and the B2B and hours rules already do.
--
-- Replaced (from their latest definitions, 0194 and 0195, unchanged but for the block marked rv-tests3):
-- core.two_day_redelivery_offer() and core.refund_speed_pick(). Their triggers are unchanged.

create or replace function core.two_day_redelivery_offer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.two_day_rules%rowtype := core.two_day_rules();
  o public.orders%rowtype;
  v_until timestamptz;
  v_msg uuid;
begin
  if new.gave_up_at is null or new.gave_up_kind is distinct from 'not_answering'
     or (tg_op = 'UPDATE' and old.gave_up_at is not null) or not coalesce(r.slot_change_on, false) then
    return null;
  end if;
  -- rv-tests3 (0203): Console 2 bringing back an order it voided (ration.restoring) puts its door record back as it
  -- was; that is no new "nobody home". The order's own offer (and choice) comes back from the snapshot; a fresh one
  -- here would replace it, restart its time to choose and tell the customer again.
  if coalesce(current_setting('ration.restoring', true), '') = 'on' then
    return null;
  end if;
  select * into o from public.orders where id = new.order_id;
  if o.channel is distinct from 'two_day' or o.slot_start is null or o.status not in ('picked_up', 'out_for_delivery')
     or exists (select 1 from public.two_day_redeliveries d where d.order_id = o.id) then
    return null;
  end if;
  v_until := now() + make_interval(hours => r.redelivery_hours);
  insert into public.two_day_redeliveries (order_id, offered_at, expires_at, fee, from_start, from_end)
  values (o.id, now(), v_until, r.redelivery_fee, o.slot_start, o.slot_end);
  perform public.append_order_event(o.id, o.status,
    format('Nobody home: the customer can choose another slot until %s %s (redelivery fee ₹%s); after that the failed-delivery rules apply',
           core.clock_words(v_until), core.day_words(v_until), public.rupees_text(r.redelivery_fee)), null);
  begin
    v_msg := public.message_add(o.user_id, 'redelivery', 'We couldn''t reach you',
      format('Your delivery partner couldn''t reach you at the door. Choose another slot by %s %s and we''ll bring your order again%s. Otherwise the failed-delivery charge applies.',
             core.clock_words(v_until), core.day_words(v_until),
             case when r.redelivery_fee > 0 then ' for ₹' || public.rupees_text(r.redelivery_fee) else '' end),
      o.id, null, true);
    update public.two_day_redeliveries set message_id = v_msg where order_id = o.id;
  exception when others then
    raise warning 'two_day_redelivery_offer: message for %: %', o.id, sqlerrm;  -- the offer stands; the order page shows it
  end;
  return null;
end;
$$;

create or replace function core.refund_speed_pick()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.instant_refund_settings%rowtype := core.instant_refund_settings();
begin
  -- rv-tests3 (0203): Console 2 bringing back an order it voided (ration.restoring) puts its refunds back as they were:
  -- a refund queued while the switch was Off keeps no speed and no fee, whatever the switch says now.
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
