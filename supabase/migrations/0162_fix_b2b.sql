-- 0162: build "b2bfix" (the scheduled bug fixes of 5 Dec 2026, from the 4 Dec code check): B2B orders, standing
-- orders, coupons and the 2-day van minimum. Fixed rules only; nothing here is AI.
--
-- 1. M6: a B2B coupon's discount was worked out once, at placing, and kept when a shop that confirms stock first cut
--    the lines (10% of ₹5,000 = ₹500 stayed on a ₹1,200 order, which was also below the coupon's minimum).
--    recompute_order_totals now works a B2B order's coupon out again on the new subtotal, never above what it was:
--    below the coupon's minimum it is dropped (the use goes back to the coupon, as a cancel does).
-- 2. M7: a business could not close a B2B order at a shop that accepts at once when it cancelled the payment sheet
--    (cancel_order refused every B2B pending_payment order, written when B2B paid only after the shop confirmed).
--    Such an order (from the checkout, not confirmed by the shop, not a standing order or a photo bill) now closes
--    as a household one does. Orders the shop confirmed are still refused.
-- 3. M8: open dues turned a prepaid standing order's move to "pay at the door" into COD_BLOCKED_DUES (orders_cod_dues),
--    which stopped the whole B2B job every 5 minutes (no other standing order got its delivery-day step) and broke
--    the shop's Confirm on the delivery morning. That business's order now stays waiting for its online payment
--    (until its delivery time), the order says why, and the Console gets an alert (console_alerts 'b2b_dues',
--    Dashboard > Alerts; it closes once the order is paid or closed).
-- 4. b1 lows: (a) the 2-day "van passes nearby" minimum counted the customer's own orders as the van, so a second
--    small order rode on the first and the first could then be cancelled: a customer's own orders no longer count
--    (core.van_slots gets the customer; place_order and pricing_fee_rules pass it). (b) The standing-order job had no
--    lock (two runs at once made two orders for one day) and stored any error, a passing one too (a deadlock, a lock
--    wait), as the day's final problem: one run at a time now (a second run answers busy), the standing order's row
--    is locked while its day is made, and only a business refusal is final; anything else is shown and tried again
--    at the next run. (c) A standing order made on its delivery day itself (a missed 9 pm run) never got the
--    delivery-day step, so a prepaid one left unpaid was cancelled at its delivery time instead of going to the door.
-- 5. r2: riders were given automatically only at dark stores (stores_kind_defaults turned it off for every other
--    kind), so B2B orders RATION delivers sat in the pool with no retry and no no-rider alert. A shop can now have
--    "Assign riders automatically" ticked (Console > Stores > Edit; off as today until someone ticks it), and its
--    orders then follow 0156/0158: the waiting list, the retry every minute, the no-rider alert. A business order
--    with a delivery time looks for its rider only from a set time before that time (Settings > Business orders,
--    b2b_settings.rider_before_min, 60 minutes to start), so no rider is held for an order due hours later.
-- 6. P8: coupons are looked up by upper(code); an index on upper(code) now serves it.
--
-- Replaced (latest definitions in brackets): public.recompute_order_totals (0151), public.cancel_order (0114),
-- core.standing_day_start (0157), public.release_confirmed_order (0157), core.standing_make (0151),
-- core.run_b2b_jobs (0151), public.place_order (0141), public.pricing_fee_rules (0141), public.admin_b2b_settings
-- (0151), public.admin_set_b2b_settings (0151), public.stores_kind_defaults (0013), core.rider_wanted (0156),
-- public.auto_assign_rider (0150). Dropped and made again with a fourth argument: core.van_slots (0141).
-- New: core.standing_dues_hold, core.rider_due, index coupons_upper_code, index console_alerts_open_b2b_dues.
-- Tables altered: console_alerts (kind check: 'b2b_dues'), b2b_settings (rider_before_min).

-- ---------------------------------------------------------------------------------------------
-- 1. M6: a B2B coupon follows the lines the shop changed
-- ---------------------------------------------------------------------------------------------
-- As 0151, with a B2B order's coupon worked out again on the new subtotal (b2bfix, M6).
create or replace function public.recompute_order_totals(p_order_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_rules jsonb;
  v_subtotal bigint;
  v_delivery bigint;
  v_small bigint := 0;
  v_bags bigint := 0;
  v_legacy bigint := 0;
  v_total bigint;
  v_coupon public.coupons%rowtype;
  v_discount bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  v_rules := core.fee_rules(v_order.store_id);
  if v_order.bill_photo_path is not null and not exists (select 1 from public.order_items where order_id = p_order_id) then
    v_subtotal := v_order.subtotal;
  else
    select coalesce(sum(line_total), 0) into v_subtotal from public.order_items where order_id = p_order_id;
  end if;
  v_delivery := case when v_subtotal >= (v_rules->>'free_delivery_from')::bigint then 0 else (v_rules->>'delivery_fee')::bigint end;
  if v_order.channel <> 'b2b' then
    v_small := case when v_subtotal > 0 and v_subtotal < (v_rules->>'small_cart_below')::bigint then (v_rules->>'small_cart_fee')::bigint else 0 end;
    if v_order.carry_bags is null then
      v_legacy := 500;
    elsif v_order.carry_bags then
      v_bags := (v_rules->>'bag_fee')::bigint;
    end if;
  end if;
  v_discount := v_order.discount;
  -- b2bfix (0162, M6): a B2B coupon on the new subtotal (a shop cut or changed the lines), as b2b_create_order
  -- works it out, never more than it was. Below the coupon's minimum it no longer applies: dropped, and its use
  -- goes back to the coupon (as cancel_order gives it back).
  if v_order.channel = 'b2b' and v_order.coupon_code is not null and v_order.discount > 0 then
    select * into v_coupon from public.coupons where code = v_order.coupon_code;
    if found then
      if v_subtotal < v_coupon.min_order_amount then
        v_discount := 0;
        update public.coupons c set used_count = greatest(0, c.used_count - 1)
         where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
        delete from public.coupon_redemptions where order_id = p_order_id;
        update public.orders set discount = 0, coupon_code = null where id = p_order_id;
        perform public.append_order_event(p_order_id, v_order.status,
          format('Coupon %s no longer applies: the order is now below its minimum of ₹%s', v_coupon.code, public.rupees_text(v_coupon.min_order_amount)), null);
      else
        v_discount := least(v_order.discount,
                            case v_coupon.discount_type
                              when 'free_delivery' then v_delivery
                              when 'flat' then least(v_coupon.discount_value, v_subtotal)
                              else least(floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint, coalesce(v_coupon.max_discount, v_subtotal), v_subtotal) end);
        if v_discount <> v_order.discount then
          update public.orders set discount = v_discount where id = p_order_id;
        end if;
      end if;
    end if;
  end if;
  v_total := greatest(0, v_subtotal - v_discount) + v_delivery + v_small + v_bags + v_legacy + v_order.tip;
  update public.orders set subtotal = v_subtotal, delivery_fee = v_delivery, handling_fee = v_small + v_bags + v_legacy,
                           small_order_fee = v_small, bag_fee = v_bags, total = v_total
   where id = p_order_id;
  update public.payments set amount = greatest(v_total - core.order_prepaid(p_order_id), 0) where order_id = p_order_id and status = 'created';
  return v_total;
end;
$$;
revoke execute on function public.recompute_order_totals(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. M7: a business closes an unpaid order from the checkout at a shop that accepts at once
-- ---------------------------------------------------------------------------------------------
-- As 0114, except that a B2B order waiting for its online payment from the checkout at a shop that accepts at once
-- (order_mode 'auto'; never sent to the shop to confirm, not a standing order or a photo bill) closes as a household
-- one does.
create or replace function public.cancel_order(p_order_id uuid, p_actor uuid, p_reason text, p_by_customer boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_amount bigint;
  v_pref text;
  v_refund uuid;
  v_first_refund uuid;
  v_refund_online bigint := 0;
  v_wallet_part bigint := 0;
  v_online_to_wallet bigint := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.user_id <> p_actor then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Once ordered is ordered: a customer may only close an order whose online payment never
  -- completed at checkout (not a B2B order the shop already confirmed), or one nobody accepted
  -- within the longer limit (0086). The wallet part of a split order is taken at checkout: it
  -- does not count as the online payment, and it comes back below.
  -- b2bfix (0162, M7): a B2B order from the checkout at a shop that accepts at once is such an order.
  if p_by_customer
     and coalesce(core.order_wait_stage(v_order), '') <> 'cancel'
     and (v_order.status <> 'pending_payment'
          or (v_order.channel = 'b2b'
              and (v_order.standing_order_id is not null or v_order.photo_request_id is not null
                   or (select s.order_mode from public.stores s where s.id = v_order.store_id) is distinct from 'auto'
                   or exists (select 1 from public.order_events e where e.order_id = p_order_id and e.status in ('awaiting_confirmation', 'awaiting_customer'))))
          or exists (select 1 from public.payments p where p.order_id = p_order_id and p.provider <> 'wallet'
                       and p.status in ('authorized', 'captured', 'partially_refunded'))) then
    raise exception 'ORDER_CANNOT_BE_CANCELLED' using errcode = 'P0001';
  end if;
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;
  v_pref := core.refund_to(v_order.user_id);  -- 0114: the wallet only by the customer's recorded choice, and only while it is On

  update public.inventory i
     set reserved = greatest(0, i.reserved - oi.quantity)
    from public.order_items oi
   where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;

  update public.coupons c set used_count = greatest(0, c.used_count - 1)
   where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
  delete from public.coupon_redemptions where order_id = p_order_id;

  -- The online parts first: back to the payment, or to the wallet when the customer chose so.
  for v_payment in select * from public.payments
                    where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is not null
                      and status in ('captured', 'partially_refunded')
                    order by created_at for update loop
    v_amount := core.payment_left(v_payment);
    continue when v_amount <= 0;
    if v_pref = 'wallet' then
      perform core.mark_back_to_wallet(v_payment.id, v_amount);
      v_online_to_wallet := v_online_to_wallet + v_amount;
    else
      v_refund := public.queue_refund(v_payment.id, v_amount, coalesce(p_reason, 'Order cancelled'));
      v_first_refund := coalesce(v_first_refund, v_refund);
      v_refund_online := v_refund_online + v_amount;
    end if;
  end loop;
  -- The wallet part: always back to the wallet.
  for v_payment in select * from public.payments
                    where order_id = p_order_id and provider = 'wallet' and status in ('captured', 'partially_refunded')
                    order by created_at for update loop
    v_wallet_part := v_wallet_part + core.payment_left(v_payment);
    update public.payments set status = 'refunded', back_to_wallet = amount where id = v_payment.id;
  end loop;
  if v_wallet_part + v_online_to_wallet > 0 then
    update public.profiles set wallet_balance = wallet_balance + v_wallet_part + v_online_to_wallet where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note, split_refund_id)
    values (v_order.user_id, v_wallet_part + v_online_to_wallet, 'refund', p_order_id,
            case when v_order.status = 'pending_payment' then 'Payment not completed' else 'Order cancelled' end,
            case when v_refund_online > 0 and v_wallet_part > 0 then v_first_refund end);
  end if;
  -- An unpaid online order: its open payment attempt will never complete now.
  update public.payments set status = 'failed' where order_id = p_order_id and public.is_gateway(provider) and status = 'created';

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_order_id;
  update public.photo_requests set status = 'declined' where order_id = p_order_id and status = 'billed';
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online, 'refund_wallet', v_wallet_part + v_online_to_wallet);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Standing orders: open dues (M8), one run at a time, passing errors, the same-day order (b1)
-- ---------------------------------------------------------------------------------------------
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  -- extra_payment (pay build, 0160) and refund_failed (money build, 0161) are kept here.
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues'));
-- One open dues alert per order.
create unique index console_alerts_open_b2b_dues on public.console_alerts ((details->>'order_id')) where kind = 'b2b_dues' and closed_at is null;

-- A prepaid standing order still unpaid on its delivery day, for a business with open dues: paying at the door is
-- off for it (orders_cod_dues), so it is not moved there. It keeps waiting for its online payment until its
-- deadline (its delivery time; then it is cancelled as unpaid, as any unpaid order), the order says so, and the
-- admins get an alert (Dashboard > Alerts). Everything else in the run goes on.
create or replace function core.standing_dues_hold(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.append_order_event(p_order_id, 'pending_payment',
    'Not paid online yet. Paying at the door is off while dues are open: pay online before the delivery time, or the order is cancelled', null);
  insert into public.console_alerts (kind, store_id, details)
  select 'b2b_dues', o.store_id, jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'business', o.business_snapshot->>'business_name',
                                                   'deliver_from', o.deliver_from, 'respond_by', o.respond_by)
    from public.orders o where o.id = p_order_id
  on conflict do nothing;
end;
$$;

-- As 0157, with: a business with open dues (M8) is left out of the move to the door (core.standing_dues_hold)
-- instead of stopping the whole run; and an order made on the delivery day itself (a missed 9 pm run) gets the
-- step too (b1), so a prepaid one still unpaid goes to the door like every other day.
create or replace function core.standing_day_start(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  r record;
  v_n integer := 0;
begin
  for r in
    select d.id as day_id, o.id, o.status, o.payment_method, o.user_id
      from public.standing_order_days d join public.orders o on o.id = d.order_id
     where d.on_date = v_today and d.day_start_at is null and o.deliver_to > p_now
       and o.status in ('placed', 'awaiting_confirmation', 'awaiting_customer', 'pending_payment')
     for update of o
  loop
    -- Nothing paid online yet: the lines at today's prices (lines the shop changed keep the shop's), each with its
    -- taxable value and tax (rv-b2b 0157: the invoice and the sales register read them).
    if not exists (select 1 from public.payments p where p.order_id = r.id and public.is_gateway(p.provider) and p.status in ('authorized', 'captured', 'partially_refunded')) then
      update public.order_items oi
         set unit_price = coalesce(i.price_override, p.price), line_total = coalesce(i.price_override, p.price) * oi.quantity,
             taxable_value = round(coalesce(i.price_override, p.price) * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint,
             tax_amount = coalesce(i.price_override, p.price) * oi.quantity - round(coalesce(i.price_override, p.price) * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint
        from public.products p, public.inventory i
       where oi.order_id = r.id and p.id = oi.product_id and i.store_id = (select store_id from public.orders where id = r.id) and i.product_id = oi.product_id
         and oi.change is null and oi.unit_price is distinct from coalesce(i.price_override, p.price);
      perform public.recompute_order_totals(r.id);
    end if;
    -- Prepaid and still unpaid: paid at the door instead; with open dues it waits for the online payment (M8).
    if r.status = 'pending_payment' then
      if core.cod_blocked(r.user_id) then
        perform core.standing_dues_hold(r.id);
      else
        perform core.standing_to_door(r.id, 'Not paid online by the delivery day: pay at the door (cash or UPI)');
      end if;
    end if;
    update public.standing_order_days set day_start_at = p_now where id = r.day_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- As 0157, except that a business with open dues (M8) is not sent to the door when the shop confirms on the
-- delivery morning: the order waits for its online payment (the shop's Confirm goes through).
create or replace function public.release_confirmed_order(p_order_id uuid, p_note text, p_actor uuid)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_status public.order_status;
  v_wallet bigint := 0;
  v_hold boolean := false;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.b2b_use_wallet then
    v_wallet := core.b2b_take_wallet(p_order_id);
    select * into o from public.orders where id = p_order_id;
  end if;
  v_status := case when o.payment_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end;
  -- rv-b2b (0157): the delivery day's step already ran for this standing order: unpaid means at the door now.
  if v_status = 'pending_payment' and o.standing_order_id is not null
     and exists (select 1 from public.standing_order_days d where d.order_id = p_order_id and d.day_start_at is not null) then
    if not core.cod_blocked(o.user_id) then
      perform public.append_order_event(p_order_id, 'placed',
        p_note || case when v_wallet > 0 then format(' (₹%s from the RationMart wallet)', public.rupees_text(v_wallet)) else '' end, p_actor);
      perform core.standing_to_door(p_order_id, 'Not paid online by the delivery day: pay at the door (cash or UPI)');
      return 'placed';
    end if;
    v_hold := true;  -- b2bfix (0162, M8): open dues: not at the door
  end if;
  update public.orders
     set status = v_status,
         respond_by = case when v_status = 'pending_payment' then
                             case when o.standing_order_id is not null and o.deliver_from is not null then greatest(o.deliver_from, now() + interval '2 hours')
                                  else now() + interval '2 hours' end end
   where id = p_order_id;
  perform public.append_order_event(p_order_id, v_status,
    p_note || case when v_wallet > 0 then format(' (₹%s from the RationMart wallet)', public.rupees_text(v_wallet)) else '' end, p_actor);
  if v_hold then
    perform core.standing_dues_hold(p_order_id);
  end if;
  return v_status;
end;
$$;
revoke execute on function public.release_confirmed_order(uuid, text, uuid) from public, anon, authenticated;

-- As 0151, with (b1): the standing order's row locked while its day is made (the business's skip, pause or stop
-- waits, and the day is checked again once locked); and only a business refusal (a named error, P0001: out of
-- stock, dues, a closed shop) is the day's final problem. Any other error (a deadlock, a lock wait, a statement
-- cut short) is shown as the day's problem but the day is tried again at the next run.
create or replace function core.standing_make(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  st public.b2b_settings := core.b2b_settings();
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  r record;
  s public.standing_orders;
  v_lines jsonb;
  v_from timestamptz;
  v_to timestamptz;
  v_order uuid;
  v_err text;
  v_state text;
  v_n integer := 0;
begin
  for r in
    select x.id, g.day
      from public.standing_orders x
     cross join lateral (select v_today + 1 as day where v_time >= st.cutoff
                         union all select v_today where (v_today::timestamp + x.window_from) at time zone 'Asia/Kolkata' > p_now) g
     where x.status = 'active' and core.standing_comes(x, g.day)
       and not exists (select 1 from public.standing_order_days d where d.standing_order_id = x.id and d.on_date = g.day
                         and (d.skipped or d.order_id is not null or d.made_at is not null))
     order by g.day, x.created_at
  loop
    -- b2bfix (0162): locked, then checked again (a skip, pause or stop that just went through wins).
    select * into s from public.standing_orders where id = r.id for update;
    continue when s.status <> 'active' or not core.standing_comes(s, r.day)
               or exists (select 1 from public.standing_order_days d where d.standing_order_id = s.id and d.on_date = r.day
                            and (d.skipped or d.order_id is not null or d.made_at is not null));
    v_from := (r.day::timestamp + s.window_from) at time zone 'Asia/Kolkata';
    v_to := (r.day::timestamp + s.window_to) at time zone 'Asia/Kolkata';
    v_lines := core.standing_lines(s, r.day);
    -- A shop with stock in RationMart: what it has.
    if (select order_mode from public.stores where id = s.store_id) = 'auto' then
      select coalesce(jsonb_agg(jsonb_build_object('product_id', l->>'product_id', 'quantity', least((l->>'quantity')::int, greatest(i.quantity - i.reserved, 0)))), '[]'::jsonb)
        into v_lines
        from jsonb_array_elements(v_lines) l
        join public.inventory i on i.store_id = s.store_id and i.product_id = (l->>'product_id')::uuid and i.listed
       where i.quantity - i.reserved > 0;
    end if;
    v_order := null;
    v_err := null;
    v_state := null;
    begin
      if jsonb_array_length(v_lines) = 0 then
        raise exception 'OUT_OF_STOCK' using errcode = 'P0001';
      end if;
      v_order := core.b2b_create_order(s.user_id, s.store_id, s.address_id, v_lines,
                                       (case when s.payment = 'prepaid' then 'upi' else 'cod' end)::public.payment_method,
                                       null, null, false, v_from, v_to, s.id);
    exception when others then
      get stacked diagnostics v_err = message_text, v_state = returned_sqlstate;
    end;
    if v_order is null and v_state is distinct from 'P0001' then
      -- b2bfix (0162): a passing error: shown, not final (made_at stays empty), so the next run tries again.
      insert into public.standing_order_days (standing_order_id, on_date, problem)
      values (s.id, r.day, left(coalesce(v_err, 'FAILED'), 200))
      on conflict (standing_order_id, on_date) do update set problem = excluded.problem;
      continue;
    end if;
    insert into public.standing_order_days (standing_order_id, on_date, order_id, made_at, problem)
    values (s.id, r.day, v_order, p_now, case when v_order is null then left(coalesce(v_err, 'FAILED'), 200) end)
    on conflict (standing_order_id, on_date) do update set order_id = excluded.order_id, made_at = excluded.made_at, problem = excluded.problem;
    if v_order is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- As 0151, with (b1) one run at a time: a run while another is going answers busy and does nothing (the cron's
-- next run, 5 minutes later, carries on); the delivery-day step again after the cut-off, for an order made just
-- now for today (a missed 9 pm run); and (M8) the dues alerts closed once their order is paid or closed.
create or replace function core.run_b2b_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_msgs integer;
  v_made integer;
  v_days integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('ration.b2b_jobs')) then
    return jsonb_build_object('busy', true);
  end if;
  v_days := core.standing_day_start(p_now);
  v_msgs := core.standing_messages(p_now);
  -- A standing order is made whatever the shop's opening hours (it is delivered in the business's hours).
  perform set_config('ration.any_hours', 'on', true);
  v_made := core.standing_make(p_now);
  perform set_config('ration.any_hours', 'off', true);
  if v_made > 0 then
    v_days := v_days + core.standing_day_start(p_now);
  end if;
  update public.console_alerts a set closed_at = now(), close_reason = 'order_moved', updated_at = now()
   where a.kind = 'b2b_dues' and a.closed_at is null
     and not exists (select 1 from public.orders o where o.id::text = a.details->>'order_id' and o.status = 'pending_payment');
  return jsonb_build_object('messages', v_msgs, 'made', v_made, 'day_start', v_days);
end;
$$;

revoke execute on function core.standing_dues_hold(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. b1: the 2-day "van passes nearby" minimum never counts the customer's own orders
-- ---------------------------------------------------------------------------------------------
-- As 0141, with p_user_id: that customer's own orders are not a van passing by (b2bfix: one small order could
-- otherwise ride on the customer's own first order, which could then be cancelled).
drop function core.van_slots(uuid, double precision, double precision);
create function core.van_slots(p_store_id uuid, p_lat double precision, p_lng double precision, p_user_id uuid default null)
returns timestamptz[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct o.slot_start order by o.slot_start), '{}')
    from public.orders o
   where p_lat is not null and p_lng is not null
     and o.store_id = p_store_id and o.slot_start is not null and o.slot_start > now()
     and o.status = any (core.two_day_open_statuses())
     and o.user_id is distinct from p_user_id
     and core.order_lat(o) is not null
     and extensions.st_dwithin(extensions.st_point(core.order_lng(o), core.order_lat(o))::extensions.geography,
                               extensions.st_point(p_lng, p_lat)::extensions.geography,
                               coalesce(core.pricing_value('two_day.van_nearby_m', p_store_id), 0)::double precision);
$$;
revoke execute on function core.van_slots(uuid, double precision, double precision, uuid) from public, anon, authenticated, service_role;

-- As 0141, with the caller's own orders left out of the van slots (as place_order now leaves them out).
create or replace function public.pricing_fee_rules(p_store_ids uuid[], p_address_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.addresses%rowtype;
begin
  if p_store_ids is null or cardinality(p_store_ids) > 50 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_address_id is not null and auth.uid() is not null then
    select * into a from public.addresses where id = p_address_id and user_id = auth.uid();
  end if;
  return coalesce((
    select jsonb_agg(r.rules || jsonb_build_object(
             'van_slots', case when r.rules->>'section' = 'two_day' and a.id is not null
                               then to_jsonb(core.van_slots(r.id, a.lat, a.lng, a.user_id)) else '[]'::jsonb end) order by r.ord)
      from (select x.id, x.ord, core.fee_rules(x.id) as rules
              from unnest(p_store_ids) with ordinality x(id, ord)) r
     where r.rules is not null), '[]'::jsonb);
end;
$$;
revoke execute on function public.pricing_fee_rules(uuid[], uuid) from public;
grant execute on function public.pricing_fee_rules(uuid[], uuid) to anon, authenticated, service_role;

-- As 0141; the only change (b2bfix, marked below): the van slots leave out this customer's own orders.
create or replace function public.place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_coupon_code text default null,
  p_tip bigint default 0,
  p_customer_note text default null,
  p_expected_total bigint default null,
  p_slot_start timestamptz default null,
  p_use_wallet boolean default false,
  p_carry_bags boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_coupon public.coupons%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_price bigint;
  v_subtotal bigint := 0;
  v_mrp_total bigint := 0;
  v_base_delivery bigint := 0;
  v_delivery bigint := 0;
  v_small_order bigint := 0;
  v_bags boolean := coalesce(p_carry_bags, true);
  v_bag_fee bigint := 0;
  v_rules jsonb;
  v_min bigint;
  v_discount bigint := 0;
  v_free_delivery boolean := false;
  v_tip bigint := greatest(0, least(coalesce(p_tip, 0), 10000));
  v_total bigint;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_redeemed integer;
  v_slot_end timestamptz;
  v_remaining integer;
  v_method public.payment_method := p_payment_method;
  v_balance bigint;
  v_wallet bigint := 0;
begin
  -- The launch event: nobody orders while ordering is closed, except the company owner.
  perform public.ordering_check(p_user_id);
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;

  select * into v_store from public.stores where id = p_store_id for share;
  if not found or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- B2B orders go through retailer confirmation (b2b_place_order), not here.
  if v_store.kind = 'retailer' then
    raise exception 'B2B_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, public.channel_of(v_store.kind)) then
    raise exception '%', case when (select is_enabled from public.sections where channel = public.channel_of(v_store.kind)) then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  -- The address must be served by the requested location, and it must be the nearest of its
  -- kind (customers do not choose their dark store or godown).
  if (select id from core.find_serving_location_for(v_store.kind, v_address.lat, v_address.lng, p_user_id)) is distinct from p_store_id then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;

  -- 2-day orders book a delivery slot; one booking at a time per slot so it cannot overfill.
  if v_store.kind = 'godown' then
    if p_slot_start is null then
      raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtext(p_store_id::text || p_slot_start::text));
    select a.slot_end, a.remaining into v_slot_end, v_remaining from public.available_slots(p_store_id) a where a.slot_start = p_slot_start;
    if v_slot_end is null then
      raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
    end if;
    if v_remaining < 1 then
      raise exception 'SLOT_FULL' using errcode = 'P0001';
    end if;
  end if;

  -- Price every line from the database, locking inventory rows in a stable order.
  for v_item in
    select (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity
    from jsonb_array_elements(p_items) e
    order by (e->>'product_id')
  loop
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 50 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select * into v_product from public.products where id = v_item.product_id and is_active;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE:%', v_item.product_id using errcode = 'P0001';
    end if;
    select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_item.product_id for update;
    if not found or (v_inv.quantity - v_inv.reserved) < v_item.quantity then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = 'P0001';
    end if;
    v_price := coalesce(v_inv.price_override, v_product.price);
    v_subtotal := v_subtotal + v_price * v_item.quantity;
    v_mrp_total := v_mrp_total + v_product.mrp * v_item.quantity;
    update public.inventory set reserved = reserved + v_item.quantity where store_id = p_store_id and product_id = v_item.product_id;
    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name, 'unit_label', v_product.unit_label,
      'image_url', v_product.images[1], 'quantity', v_item.quantity, 'unit_price', v_price,
      'mrp', v_product.mrp, 'line_total', v_price * v_item.quantity
    );
  end loop;

  -- Fees and the minimum (Console > Pricing and margins; packages/shared pricing.ts mirrors this).
  v_rules := core.fee_rules(p_store_id);
  v_min := (v_rules->>'min_order')::bigint;
  if v_store.kind = 'godown' and v_rules->>'van_min_order' is not null
     and p_slot_start = any (core.van_slots(p_store_id, v_address.lat, v_address.lng, p_user_id)) then  -- b2bfix (0162): not their own orders
    v_min := least(v_min, (v_rules->>'van_min_order')::bigint);
  end if;
  if v_subtotal < coalesce(v_min, 0) then
    raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
  end if;
  v_base_delivery := case when v_subtotal >= (v_rules->>'free_delivery_from')::bigint then 0 else (v_rules->>'delivery_fee')::bigint end;
  v_small_order := case when v_subtotal > 0 and v_subtotal < (v_rules->>'small_cart_below')::bigint then (v_rules->>'small_cart_fee')::bigint else 0 end;
  v_bag_fee := case when v_bags then (v_rules->>'bag_fee')::bigint else 0 end;

  -- Coupon
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons where upper(code) = upper(trim(p_coupon_code)) and is_active
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()) for update;
    if not found then
      raise exception 'COUPON_INVALID' using errcode = 'P0001';
    end if;
    if v_subtotal < v_coupon.min_order_amount then
      raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order_amount using errcode = 'P0001';
    end if;
    if v_coupon.total_limit is not null and v_coupon.used_count >= v_coupon.total_limit then
      raise exception 'COUPON_EXHAUSTED' using errcode = 'P0001';
    end if;
    select count(*) into v_redeemed from public.coupon_redemptions where coupon_id = v_coupon.id and user_id = p_user_id;
    if v_redeemed >= v_coupon.per_user_limit then
      raise exception 'COUPON_ALREADY_USED' using errcode = 'P0001';
    end if;
    if v_coupon.first_order_only and exists (select 1 from public.orders where user_id = p_user_id and status not in ('cancelled', 'pending_payment')) then
      raise exception 'COUPON_FIRST_ORDER_ONLY' using errcode = 'P0001';
    end if;
    if v_coupon.discount_type = 'free_delivery' then
      v_free_delivery := true;
      v_discount := v_base_delivery;
    elsif v_coupon.discount_type = 'flat' then
      v_discount := least(v_coupon.discount_value, v_subtotal);
    else
      v_discount := least(floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint, coalesce(v_coupon.max_discount, v_subtotal), v_subtotal);
    end if;
  end if;

  v_delivery := case when v_free_delivery then 0 else v_base_delivery end;
  v_total := greatest(0, v_subtotal - (case when v_free_delivery then 0 else v_discount end)) + v_delivery + v_small_order + v_bag_fee + v_tip;

  -- The customer confirmed a total; if prices, fees or the coupon changed since, show them the new one.
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;

  -- The wallet pays what it can (the balance as it is now, the profile locked until the order is
  -- saved); when it covers everything this is a wallet order.
  if coalesce(p_use_wallet, false) and v_method <> 'ration_wallet' then
    select wallet_balance into v_balance from public.profiles where id = p_user_id for update;
    v_wallet := least(greatest(coalesce(v_balance, 0), 0), v_total);
    if v_wallet >= v_total then
      v_method := 'ration_wallet';
      v_wallet := 0;
    end if;
  end if;

  insert into public.orders (
    user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee,
    handling_fee, small_order_fee, bag_fee, carry_bags, tip, total, coupon_code, promised_at, customer_note, slot_start, slot_end
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when v_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    v_method, v_subtotal, v_discount, v_delivery, v_small_order + v_bag_fee, v_small_order, v_bag_fee, v_bags, v_tip, v_total,
    case when v_coupon.id is not null then v_coupon.code else null end,
    coalesce(v_slot_end, now() + make_interval(mins => v_store.promised_minutes)), p_customer_note,
    case when v_slot_end is not null then p_slot_start end, v_slot_end
  ) returning id into v_order_id;

  insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
  select v_order_id, (l->>'product_id')::uuid, l->>'name', l->>'unit_label', l->>'image_url',
         (l->>'quantity')::int, (l->>'unit_price')::bigint, (l->>'mrp')::bigint, (l->>'line_total')::bigint
  from jsonb_array_elements(v_lines) l;

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, p_user_id, v_order_id);
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

  if v_method = 'ration_wallet' then
    update public.profiles set wallet_balance = wallet_balance - v_total where id = p_user_id and wallet_balance >= v_total;
    if not found then
      raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
    end if;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_total, 'order_debit', v_order_id, 'Order payment');
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_total, 'captured');
  else
    -- The wallet's part first, so the open payment below is the rest.
    if v_wallet > 0 then
      update public.profiles set wallet_balance = wallet_balance - v_wallet where id = p_user_id and wallet_balance >= v_wallet;
      if not found then
        raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
      end if;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_wallet, 'order_debit', v_order_id, 'Order payment (part)');
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_wallet, 'captured');
    end if;
    if v_method = 'cod' then
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'cod', 'cod', v_total - v_wallet, 'created');
    else
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'razorpay', v_method, v_total - v_wallet, 'created');
    end if;
  end if;

  perform public.append_order_event(v_order_id, (select status from public.orders where id = v_order_id),
    case when v_wallet > 0 then format('Order created: ₹%s from the RATION wallet, ₹%s %s', public.rupees_text(v_wallet), public.rupees_text(v_total - v_wallet),
                                       case when v_method = 'cod' then 'on delivery' else 'online' end)
         else 'Order created' end, p_user_id);
  -- clear the server-side cart mirror if any
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', (select order_number from public.orders where id = v_order_id),
    'status', (select status from public.orders where id = v_order_id),
    'total', v_total,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_delivery,
    'handling_fee', v_small_order + v_bag_fee,
    'small_order_fee', v_small_order,
    'bag_fee', v_bag_fee,
    'carry_bags', v_bags,
    'tip', v_tip,
    'payment_method', v_method,
    'wallet_paid', case when v_method = 'ration_wallet' then v_total else v_wallet end,
    'to_pay', case when v_method = 'ration_wallet' then 0 else v_total - v_wallet end
  );
end;
$$;
revoke execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. r2: riders given automatically at a shop too (when ticked), with the waiting list and the alert
-- ---------------------------------------------------------------------------------------------
alter table public.b2b_settings
  add column rider_before_min integer not null default 60 check (rider_before_min between 0 and 720);
comment on column public.b2b_settings.rider_before_min is
  'b2bfix (0162): at a shop whose riders are given automatically, a business order with a delivery time looks for its rider from this many minutes before that time.';

-- As 0151, with rider_before_min.
create or replace function public.admin_b2b_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('message_at', to_char(s.message_at, 'HH24:MI'), 'cutoff', to_char(s.cutoff, 'HH24:MI'),
                                    'lead_minutes', s.lead_minutes, 'days_ahead', s.days_ahead, 'rider_before_min', s.rider_before_min,
                                    'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    'active', (select count(*) from public.standing_orders where status = 'active'))
            from public.b2b_settings s where s.id);
end;
$$;

-- As 0151, with rider_before_min (0 to 720 minutes).
create or replace function public.admin_set_b2b_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_settings := core.b2b_settings();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p ? 'message_at' and not core.b2b_time_ok(p->>'message_at')) or (p ? 'cutoff' and not core.b2b_time_ok(p->>'cutoff'))
     or (p ? 'lead_minutes' and coalesce((p->>'lead_minutes') !~ '^[0-9]+$', true))
     or (p ? 'days_ahead' and coalesce((p->>'days_ahead') !~ '^[0-9]+$', true))
     or (p ? 'rider_before_min' and coalesce((p->>'rider_before_min') !~ '^[0-9]+$', true)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  s.message_at := coalesce((p->>'message_at')::time, s.message_at);
  s.cutoff := coalesce((p->>'cutoff')::time, s.cutoff);
  s.lead_minutes := coalesce((p->>'lead_minutes')::int, s.lead_minutes);
  s.days_ahead := coalesce((p->>'days_ahead')::int, s.days_ahead);
  s.rider_before_min := coalesce((p->>'rider_before_min')::int, s.rider_before_min);
  if s.message_at >= s.cutoff or s.lead_minutes not between 0 and 1440 or s.days_ahead not between 1 and 14 or s.rider_before_min not between 0 and 720 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.b2b_settings b
     set message_at = s.message_at, cutoff = s.cutoff, lead_minutes = s.lead_minutes, days_ahead = s.days_ahead, rider_before_min = s.rider_before_min,
         updated_at = now(), updated_by = auth.uid()
   where b.id and (b.message_at, b.cutoff, b.lead_minutes, b.days_ahead, b.rider_before_min)
                  is distinct from (s.message_at, s.cutoff, s.lead_minutes, s.days_ahead, s.rider_before_min);
  return public.admin_b2b_settings();
end;
$$;

-- As 0013, except that a shop (retailer) may have its riders given automatically once someone ticks it (Console >
-- Stores > Edit): a new shop, or a location becoming a shop, starts with it off, as every shop is today. Godowns
-- stay off (their vans go out on the released plan).
create or replace function public.stores_kind_defaults()
returns trigger language plpgsql as $$
begin
  if new.kind = 'godown' or (new.kind = 'retailer' and (tg_op = 'INSERT' or old.kind is distinct from 'retailer')) then
    new.auto_assign_riders := false;
  end if;
  return new;
end;
$$;

-- Whether an order is due a rider now: a business order with a delivery time from b2b_settings.rider_before_min
-- before that time (packed early, it must not hold a rider for hours); every other order at once.
create or replace function core.rider_due(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select o.channel is distinct from 'b2b' or o.deliver_from is null
      or o.deliver_from <= now() + make_interval(mins => (core.b2b_settings()).rider_before_min);
$$;

-- As 0156, with core.rider_due: a business order joins the waiting list (the retry and the no-rider alert) from
-- its time, and a shop whose riders are given automatically counts like a dark store.
create or replace function core.rider_wanted(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select o.rider_id is null and o.status in ('packing', 'ready') and o.channel is distinct from 'morning'
     and coalesce((select s.auto_assign_riders from public.stores s where s.id = o.store_id), false)
     and core.rider_due(o);
$$;

-- As 0150; the only change (b2bfix, marked below): an order not yet due a rider (core.rider_due) gets none.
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
  if not v_store.auto_assign_riders or not core.rider_due(v_order) then  -- b2bfix (0162): a business order from its time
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
revoke execute on function core.rider_due(public.orders), core.rider_wanted(public.orders) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. P8: the coupon lookups by upper(code) (place_order, b2b_create_order, coupon_by_code)
-- ---------------------------------------------------------------------------------------------
create index coupons_upper_code on public.coupons (upper(code));
