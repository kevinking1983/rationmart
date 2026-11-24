-- 0093: refunds of a wallet + UPI order go back whole, not split (decided 24 Nov 2026), and "arrived
-- cold?" when an agent records stock from a help ticket (decided 24 Nov 2026). Fixed rules; nothing
-- here is AI.
--
-- 1. Money back on an order paid partly from the RATION wallet (replaces 0089's proportional split,
--    core.refund_split, which is dropped). The customer's choice of where refunds go takes the whole
--    refund: customer_preferences.refund_to for money back without a ticket (short picks, cheaper
--    replacements, cancellations, a failed delivery), the help request's own choice (p_destination)
--    for a help-request refund.
--    * "To my RATION wallet": all of it to the wallet, always. It is taken off the order's wallet
--      part first, then off the online payment (that money is then the wallet's, payments.back_to_wallet).
--    * "Back to how I paid": all of it to the online payment (UPI, card, netbanking) up to what is
--      still refundable on it. Only what is bigger than that (almost only a full cancellation) goes
--      back to the wallet, because it came from the wallet (wallet money cannot go out to UPI: RBI's
--      closed-wallet rule). That part is recorded with the online refund it goes with
--      (wallet_transactions.split_refund_id, order_adjustments.to_wallet, support_refunds.to_wallet),
--      so the bill, the order page and the help request show one line: "₹200 back to your UPI · ₹100
--      back to your wallet (it came from your wallet)", and only when it really splits.
--    * Cash on delivery with a wallet part: unchanged (a missing item lowers the cash to collect; a
--      total below the wallet part sends the rest back to the wallet).
--    * A help-request refund to the wallet now also comes off what the order's parts still hold (the
--      wallet part first), so a cancellation or failed delivery after it never gives it back again.
-- 2. A failed delivery uses what the wallet and the online payment still hold for the order after
--    earlier refunds, never the amounts first paid: core.door_penalty (what could be kept),
--    support_request_failed_delivery (the request's prepaid figure) and apply_failed_delivery (the
--    penalty is kept from what the cancellation gave back; the record's refund_wallet is what really
--    went back). Before, a split order with a missing item that then failed counted its wallet part
--    twice.
-- 3. order_bill: a refund to the original payment carries the wallet part that went back with it
--    (wallet_part); that wallet line is not listed again on its own. Totals are unchanged.
-- 4. support_stock_change: goods in (intake) of a chilled or frozen product (products.cold_chain,
--    0088) asks "arrived cold?" (p_arrived_cold) as the Console's stock form does: not answered,
--    ARRIVED_COLD_ASK; no, the stock is refused (nothing enters), the answer is kept
--    (cold_intake_checks, source 'ticket') and the ticket says why (its timeline and an internal note).
--
-- Replaced: cancel_order (0089), refund_order_difference (0089), pay_support_refund (0089),
-- core.door_penalty (0085), support_request_failed_delivery (0073), apply_failed_delivery (0073),
-- order_bill (0083). Dropped and made again with a new argument: support_stock_change (0087;
-- p_arrived_cold). Dropped: core.refund_split (0089). New: core.refund_whole, core.refund_method_text,
-- core.refund_where_text. Altered: wallet_transactions (split_refund_id), order_adjustments
-- (to_wallet), support_refunds (to_wallet), cold_intake_checks (source check takes 'ticket').

-- ---------------------------------------------------------------------------------------------
-- 0. Columns
-- ---------------------------------------------------------------------------------------------
-- No foreign key: a failed delivery's penalty can take the whole online refund away (the refund
-- row goes), and the wallet line then simply stands on its own.
alter table public.wallet_transactions add column split_refund_id uuid;
comment on column public.wallet_transactions.split_refund_id is
  'A refund that went back to the original payment and, for what was paid from the wallet, here (0093): the online refund it goes with.';
alter table public.order_adjustments add column to_wallet bigint not null default 0 check (to_wallet >= 0);
comment on column public.order_adjustments.to_wallet is
  'Of a refund to the original payment (amount is all of it), the part that went back to the RATION wallet because it came from the wallet (0093).';
alter table public.support_refunds add column to_wallet bigint not null default 0 check (to_wallet >= 0);
comment on column public.support_refunds.to_wallet is
  'Of a refund to the original payment (amount is all of it), the part that went back to the RATION wallet because it came from the wallet (0093).';

alter table public.cold_intake_checks drop constraint cold_intake_checks_source_check;
alter table public.cold_intake_checks add constraint cold_intake_checks_source_check check (source in ('stock', 'purchase_order', 'ticket'));

-- ---------------------------------------------------------------------------------------------
-- 1. Where a refund comes from
-- ---------------------------------------------------------------------------------------------
drop function core.refund_split(uuid, bigint);

-- The order's paid parts a refund of p_amount comes off, whole: p_to 'original' takes the online
-- payments first (oldest first), then the wallet part; p_to 'wallet' the wallet part first, then
-- the online payments. Each part gives no more than it still holds (core.payment_left).
create or replace function core.refund_whole(p_order_id uuid, p_amount bigint, p_to text)
returns table (payment_id uuid, provider text, share bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_rest bigint := p_amount;
begin
  if p_amount is null or p_amount <= 0 then
    return;
  end if;
  for r in select p.id, p.provider, core.payment_left(p) as left_
             from public.payments p
            where p.order_id = p_order_id
            order by ((p.provider = 'wallet') = (p_to = 'wallet')) desc, p.created_at, p.id
  loop
    exit when v_rest <= 0;
    continue when r.left_ <= 0;
    payment_id := r.id;
    provider := r.provider;
    share := least(r.left_, v_rest);
    v_rest := v_rest - share;
    return next;
  end loop;
  if v_rest > 0 then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function core.refund_whole(uuid, bigint, text) from public;

-- "UPI", "card", "bank account": where money back to the original payment lands.
create or replace function core.refund_method_text(p_method text)
returns text language sql immutable set search_path = public as $$
  select case p_method when 'upi' then 'UPI' when 'card' then 'card' when 'netbanking' then 'bank account'
                       when 'wallet' then 'wallet app' else 'payment' end;
$$;

-- The one line for a refund that really splits: "₹200 back to your UPI · ₹100 back to your wallet
-- (it came from your wallet)"; else where it went.
create or replace function core.refund_where_text(p_online bigint, p_method text, p_wallet bigint)
returns text language sql stable set search_path = public as $$
  select case when coalesce(p_online, 0) > 0 and coalesce(p_wallet, 0) > 0
                then format('₹%s back to your %s · ₹%s back to your wallet (it came from your wallet)',
                            public.rupees_text(p_online), core.refund_method_text(p_method), public.rupees_text(p_wallet))
              when coalesce(p_wallet, 0) > 0 then 'to your RATION wallet'
              else 'to your original payment' end;
$$;
revoke execute on function core.refund_method_text(text), core.refund_where_text(bigint, text, bigint) from public;

-- ---------------------------------------------------------------------------------------------
-- 2. Cancellation (as 0089): the whole refund where the customer chose
-- ---------------------------------------------------------------------------------------------
-- "Back to how I paid" (the default): each online payment gets back what it still holds, the
-- wallet part comes back to the wallet (it came from there; the wallet line goes with the online
-- refund). "To my RATION wallet": the online part too goes to the wallet, at once.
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
  if p_by_customer
     and coalesce(core.order_wait_stage(v_order), '') <> 'cancel'
     and (v_order.status <> 'pending_payment' or v_order.channel = 'b2b'
          or exists (select 1 from public.payments p where p.order_id = p_order_id and p.provider <> 'wallet'
                       and p.status in ('authorized', 'captured', 'partially_refunded'))) then
    raise exception 'ORDER_CANNOT_BE_CANCELLED' using errcode = 'P0001';
  end if;
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;
  v_pref := coalesce((select refund_to from public.customer_preferences where user_id = v_order.user_id), 'original');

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
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Money back after the total went down (as 0089), whole
-- ---------------------------------------------------------------------------------------------
-- What was paid up front beyond the new total goes back at once, all where the customer chose
-- (core.refund_whole). Cash still to collect comes down first (the open payment follows the
-- total), so nothing goes back while cash covers the difference. Answers the amount refunded.
create or replace function public.refund_order_difference(p_order_id uuid, p_kind text, p_item text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_due bigint;
  v_pref text;
  v_what text;
  r record;
  v_refund uuid;
  v_first_refund uuid;
  v_method text;
  v_to_wallet bigint := 0;
  v_to_original bigint := 0;
  v_note text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  v_due := core.order_prepaid(p_order_id) - v_order.total;
  if v_due <= 0 then
    return 0;
  end if;
  v_pref := coalesce((select refund_to from public.customer_preferences where user_id = v_order.user_id), 'original');
  v_what := case p_kind when 'short_pick' then format('%s was out of stock', p_item) else format('%s was replaced with a cheaper item', p_item) end;
  v_note := format('₹%s refunded: %s', public.rupees_text(v_due), v_what);

  for r in select * from core.refund_whole(p_order_id, v_due, v_pref) loop
    if r.provider = 'wallet' or v_pref = 'wallet' then
      perform core.mark_back_to_wallet(r.payment_id, r.share);
      v_to_wallet := v_to_wallet + r.share;
    else
      v_refund := public.queue_refund(r.payment_id, r.share, format('₹%s refunded: %s', public.rupees_text(r.share), v_what));
      v_first_refund := coalesce(v_first_refund, v_refund);
      v_method := coalesce(v_method, (select method::text from public.payments where id = r.payment_id));
      v_to_original := v_to_original + r.share;
    end if;
  end loop;
  -- One line per refund: to the original payment (with the part that went back to the wallet,
  -- when it came from there), or to the wallet.
  insert into public.order_adjustments (order_id, kind, item_name, amount, destination, refund_id, to_wallet, note, created_by)
  values (p_order_id, p_kind, p_item, v_due, case when v_to_original > 0 then 'original' else 'wallet' end, v_first_refund,
          case when v_to_original > 0 then v_to_wallet else 0 end, v_note, auth.uid());
  if v_to_wallet > 0 then
    update public.profiles set wallet_balance = wallet_balance + v_to_wallet where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note, split_refund_id)
    values (v_order.user_id, v_to_wallet, 'refund', p_order_id, v_note, v_first_refund);
  end if;

  perform public.append_order_event(p_order_id, v_order.status,
    case when v_to_wallet > 0 and v_to_original > 0 then v_note || '. ' || core.refund_where_text(v_to_original, v_method, v_to_wallet)
         else v_note || ' (' || core.refund_where_text(v_to_original, v_method, v_to_wallet) || ')' end,
    auth.uid());
  return v_due;
end;
$$;
revoke execute on function public.refund_order_difference(uuid, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. A help request's refund (as 0089), whole
-- ---------------------------------------------------------------------------------------------
-- "wallet": all to the wallet, taken off what the order's parts still hold (the wallet part
-- first). "original": all to the online payment up to what it still holds; the rest back to the
-- wallet, where it came from (support_refunds.to_wallet). Coupon and manual as before.
create or replace function public.pay_support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb, p_reference text, p_approved_by uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_refund uuid;
  v_coupon uuid;
  v_id uuid;
  v_item record;
  v_part record;
  v_to_wallet bigint := 0;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if v_ticket.order_id is not null then
    if coalesce((select sum(amount) from public.support_refunds where order_id = v_ticket.order_id), 0) + p_amount > v_order.total then
      raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
    end if;
    for v_item in select (e->>'order_item_id')::uuid as order_item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_items, '[]')) e loop
      if v_item.quantity + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                       where r.order_id = v_ticket.order_id and (x->>'order_item_id')::uuid = v_item.order_item_id), 0)
         > (select quantity from public.order_items where id = v_item.order_item_id and order_id = v_ticket.order_id) then
        raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  if p_destination = 'wallet' then
    update public.profiles set wallet_balance = wallet_balance + p_amount where id = v_ticket.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
    values (v_ticket.user_id, p_amount, 'refund', v_ticket.order_id, 'Support ' || v_ticket.ticket_number);
    -- What the order's parts still hold comes down by it, so it is never given back again.
    if v_ticket.order_id is not null then
      for v_part in select * from core.refund_whole(v_ticket.order_id, least(p_amount, core.order_prepaid(v_ticket.order_id)), 'wallet') loop
        perform core.mark_back_to_wallet(v_part.payment_id, v_part.share);
      end loop;
    end if;
  elsif p_destination = 'original' then
    if not exists (select 1 from public.payments where order_id = v_ticket.order_id and public.is_gateway(provider) and status in ('captured', 'partially_refunded')) then
      raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';  -- paid on delivery or by wallet: use wallet, coupon or manual
    end if;
    for v_part in select * from core.refund_whole(v_ticket.order_id, p_amount, 'original') loop
      if v_part.provider = 'wallet' then
        perform core.mark_back_to_wallet(v_part.payment_id, v_part.share);
        v_to_wallet := v_to_wallet + v_part.share;
      else
        v_id := public.queue_refund(v_part.payment_id, v_part.share, 'Support ' || v_ticket.ticket_number);
        v_refund := coalesce(v_refund, v_id);
      end if;
    end loop;
    if v_to_wallet > 0 then
      update public.profiles set wallet_balance = wallet_balance + v_to_wallet where id = v_ticket.user_id;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note, split_refund_id)
      values (v_ticket.user_id, v_to_wallet, 'refund', v_ticket.order_id, 'Support ' || v_ticket.ticket_number, v_refund);
    end if;
    v_id := null;
  elsif p_destination = 'coupon' then
    v_coupon := public.issue_refund_coupon(v_ticket.user_id, p_amount, v_ticket.order_id, 'Refund for help request ' || v_ticket.ticket_number);
    insert into public.support_messages (ticket_id, author_id, author_kind, body)
    select p_ticket_id, auth.uid(), 'system',
           format('Your refund coupon %s is worth ₹%s. Use it on any order in the next 90 days, at any store, with no minimum order.', c.code, public.rupees_text(p_amount))
      from public.coupons c where c.id = v_coupon;
  elsif p_destination = 'manual' then
    if nullif(trim(p_reference), '') is null then
      raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
    end if;
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  insert into public.support_refunds (ticket_id, order_id, amount, destination, items, refund_id, coupon_id, reference, approved_by, created_by, to_wallet)
  values (p_ticket_id, v_ticket.order_id, p_amount, p_destination, coalesce(p_items, '[]'), v_refund, v_coupon, nullif(trim(p_reference), ''), p_approved_by, auth.uid(),
          v_to_wallet)
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'refunded', jsonb_build_object('amount', p_amount, 'destination', p_destination, 'refund_id', v_refund,
                                                                          'coupon_id', v_coupon, 'approved_by', p_approved_by)
                                                       || case when v_to_wallet > 0 then jsonb_build_object('to_wallet', v_to_wallet, 'to_original', p_amount - v_to_wallet)
                                                               else '{}'::jsonb end);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. A failed delivery: what the order's parts still hold
-- ---------------------------------------------------------------------------------------------
-- The penalty (as 0085). prepaid: what the online payments and the wallet part still hold for the
-- order after earlier refunds (core.payment_left), not what was first paid. The gateway's fee is
-- still on what was paid online (the gateway charged it then).
create or replace function core.door_penalty(p_order_id uuid, p_reason text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.door_rules%rowtype := core.door_rules();
  d public.order_door%rowtype;
  v_online_paid bigint;
  v_online bigint;
  v_wallet bigint;
  v_rider bigint;
  v_fee bigint;
  v_total bigint;
  v_prepaid bigint;
  v_proof text;
begin
  select * into o from public.orders where id = p_order_id;
  select * into d from public.order_door where order_id = p_order_id;
  select coalesce(sum(p.amount) filter (where public.is_gateway(p.provider)), 0),
         coalesce(sum(core.payment_left(p)) filter (where public.is_gateway(p.provider)), 0),
         coalesce(sum(core.payment_left(p)) filter (where p.provider = 'wallet'), 0)
    into v_online_paid, v_online, v_wallet
    from public.payments p where p.order_id = p_order_id and p.status in ('captured', 'partially_refunded') and (p.provider = 'wallet' or public.is_gateway(p.provider));
  v_prepaid := v_online + v_wallet;
  v_proof := case when p_reason = 'customer_not_responding' and d.gave_up_kind = 'not_answering' then 'waited'
                  when p_reason = 'refused' and d.arrived_at is not null then 'at_the_door' end;
  if v_proof is null then
    return jsonb_build_object('applies', false,
      'why', case when p_reason not in ('customer_not_responding', 'refused') then 'reason'
                  when p_reason = 'refused' then 'no_arrival' else 'no_wait' end,
      'total', 0, 'prepaid', v_prepaid, 'from_refund', 0, 'owed', 0);
  end if;
  v_rider := core.door_rider_pay(p_order_id);
  v_fee := round(v_online_paid * r.gateway_fee_pct / 100)::bigint;
  v_total := o.delivery_fee + o.handling_fee + v_rider + r.packing_cost + v_fee;
  if d.mock_at is not null and coalesce(d.mock_genuine, false) is false then
    -- held: waits for the check (or the admin did not find it genuine)
    return jsonb_build_object('applies', false, 'why', case when d.mock_checked_at is null then 'mock_location' else 'mock_not_genuine' end,
      'held_total', v_total, 'total', 0, 'prepaid', v_prepaid, 'from_refund', 0, 'owed', 0);
  end if;
  return jsonb_build_object('applies', true, 'proof', v_proof,
    'delivery_fee', o.delivery_fee, 'handling_fee', o.handling_fee, 'rider_pay', v_rider, 'packing', r.packing_cost,
    'gateway_fee', v_fee, 'gateway_fee_pct', r.gateway_fee_pct, 'total', v_total,
    'prepaid', v_prepaid, 'from_refund', least(v_total, v_prepaid), 'owed', v_total - least(v_total, v_prepaid));
end;
$$;

-- Support: a delivery that failed (as 0073); the request's prepaid figure is what the order's parts
-- still hold.
create or replace function public.support_request_failed_delivery(p_ticket_id uuid, p_reason text, p_goods text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'failed_delivery');
  v_order public.orders%rowtype;
  v_prepaid bigint;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if p_reason not in ('customer_not_responding', 'problem_on_the_way', 'refused') or p_goods not in ('back_in_stock', 'lost') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
              where t.order_id = v_order.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  v_prepaid := core.order_prepaid(v_order.id);
  return public.support_file_request(p_ticket_id, 'failed_delivery', v_prepaid, null, '[]', null,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'prepaid', v_prepaid,
                       'reason', p_reason, 'goods', p_goods, 'status', v_order.status, 'rider_id', v_order.rider_id,
                       'penalty', core.door_penalty(v_order.id, p_reason), 'door', core.door_proof_text(v_order.id)),
    p_note);
end;
$$;

-- Failed delivery, as approved (0073): the penalty is kept from what the cancellation just gave
-- back (the online refunds it queued first, then what went to the wallet, never more than that).
create or replace function public.apply_failed_delivery(p_approval_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_reason text;
  v_goods text;
  v_note text;
  v_wallet bigint;
  v_res jsonb;
  v_ids jsonb := '[]'::jsonb;
  v_id uuid;
  v_have integer;
  v_size record;  -- a loose size draws on its basin (0072)
  v_rows jsonb;
  r record;
  v_pen jsonb;
  v_left bigint := 0;
  v_take bigint;
  v_from_online bigint := 0;
  v_from_wallet bigint := 0;
  v_before uuid[];
  v_total bigint := 0;
  v_owed bigint;
  v_dues uuid;
begin
  select * into v_ap from public.support_approvals where id = p_approval_id;
  select * into v_ticket from public.support_tickets where id = v_ap.ticket_id;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') or exists (select 1 from public.failed_deliveries where order_id = v_order.id) then
    raise exception 'ORDER_CHANGED' using errcode = 'P0001';  -- delivered, cancelled or recorded since
  end if;
  v_reason := v_ap.details->>'reason';
  v_goods := v_ap.details->>'goods';
  v_note := 'Failed delivery (' || lower(public.failed_delivery_reason_label(v_reason)) || ') · ticket ' || v_ticket.ticket_number;

  -- The penalty, by the rules as they stand now.
  v_pen := core.door_penalty(v_order.id, v_reason);
  if (v_pen->>'applies')::boolean then
    v_total := (v_pen->>'total')::bigint;
    v_left := v_total;
  end if;

  -- What has left stock already, before the cancellation releases the hold.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sold', x.sold, 'ordered', x.ordered) order by x.product_id), '[]'::jsonb)
    into v_rows
    from (select i.product_id, coalesce(max(s.quantity), 0) as sold, sum(i.quantity)::int as ordered
            from public.order_items i left join public.order_stock_out(v_order.id) s on s.product_id = i.product_id
           where i.order_id = v_order.id group by i.product_id) x;

  select coalesce(array_agg(f.id), '{}') into v_before from public.refunds f join public.payments p on p.id = f.payment_id where p.order_id = v_order.id;
  v_res := public.cancel_order(v_order.id, auth.uid(), 'Delivery failed: ' || public.failed_delivery_reason_label(v_reason), false);
  -- What really went back to the wallet now (the wallet part still held, and the online part when
  -- the customer chose wallet refunds), never the amount first paid.
  v_wallet := coalesce((v_res->>'refund_wallet')::bigint, 0);

  -- The penalty is kept from the refunds just queued (largest first), then from the wallet.
  for r in select f.id, f.amount from public.refunds f join public.payments p on p.id = f.payment_id
            where p.order_id = v_order.id and f.status = 'pending' and not (f.id = any (v_before))
            order by f.amount desc, f.id
  loop
    exit when v_left <= 0;
    v_take := least(v_left, r.amount);
    if v_take = r.amount then
      delete from public.refunds where id = r.id;
    else
      update public.refunds set amount = amount - v_take, reason = coalesce(reason, 'Order cancelled') || ' (penalty kept)' where id = r.id;
    end if;
    v_left := v_left - v_take;
    v_from_online := v_from_online + v_take;
  end loop;
  if v_left > 0 and v_wallet > 0 then
    v_take := least(v_left, v_wallet);
    update public.profiles set wallet_balance = wallet_balance - v_take where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
    values (v_order.user_id, -v_take, 'penalty', v_order.id, 'Penalty for a failed delivery (' || lower(public.failed_delivery_reason_label(v_reason)) || ')');
    v_left := v_left - v_take;
    v_from_wallet := v_take;
  end if;
  v_owed := greatest(v_left, 0);

  for r in select (e->>'product_id')::uuid as product_id, (e->>'sold')::int as sold, (e->>'ordered')::int as ordered from jsonb_array_elements(v_rows) e loop
    if v_goods = 'back_in_stock' then
      if r.sold > 0 then
        v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, r.sold, 'failed_return', v_order.order_number, 'Back in stock · ' || v_note);
        v_ids := v_ids || to_jsonb(v_id::text);
      end if;
    else
      if r.sold > 0 then
        -- The goods left stock as sold; they were lost instead.
        update public.stock_movements set kind = 'delivery_lost', ticket_id = v_ticket.id, note = 'Lost · ' || v_note
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'sale';
        select v_ids || coalesce(jsonb_agg(to_jsonb(id::text)), '[]'::jsonb) into v_ids from public.stock_movements
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'delivery_lost';
      end if;
      if r.ordered > r.sold then
        -- Only held for the order: the goods leave stock now, as lost.
        select * into v_size from public.loose_size_of(r.product_id);
        if v_size.group_id is not null then
          select quantity / v_size.amount into v_have from public.inventory where store_id = v_order.store_id and product_id = v_size.basin_product_id;
        else
          select quantity into v_have from public.inventory where store_id = v_order.store_id and product_id = r.product_id;
        end if;
        if least(r.ordered - r.sold, coalesce(v_have, 0)) > 0 then
          v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, -least(r.ordered - r.sold, v_have), 'delivery_lost', v_order.order_number, 'Lost · ' || v_note);
          v_ids := v_ids || to_jsonb(v_id::text);
        end if;
      end if;
    end if;
  end loop;

  insert into public.failed_deliveries (order_id, ticket_id, approval_id, store_id, rider_id, reason, goods, note, order_total,
                                        refund_online, refund_wallet, requested_by, approved_by, penalty, penalty_from_refund)
  values (v_order.id, v_ticket.id, v_ap.id, v_order.store_id, v_order.rider_id, v_reason, v_goods, nullif(trim(v_ap.note), ''), v_order.total,
          coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online, v_wallet - v_from_wallet, v_ap.requested_by, auth.uid(),
          v_total, v_from_online + v_from_wallet);

  if v_total > 0 then
    insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status, paid_via, settled_at, approval_id)
    values (v_order.user_id, v_order.id, v_order.order_number, v_reason, v_total,
            v_pen - 'applies' - 'prepaid' - 'from_refund' - 'owed' - 'total',
            v_from_online + v_from_wallet, v_owed,
            case when v_owed > 0 then 'open' else 'paid' end, case when v_owed = 0 then 'refund' end, case when v_owed = 0 then now() end, v_ap.id)
    returning id into v_dues;
    -- The customer reads why on their ticket (the same words the app shows on the order).
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
    values (v_ticket.id, auth.uid(), 'system',
            format('Your order %s could not be delivered (%s). A penalty of ₹%s applies: delivery fee ₹%s, handling fee ₹%s, the delivery partner''s trip ₹%s, packing ₹%s%s.',
                   v_order.order_number, lower(public.failed_delivery_reason_label(v_reason)), public.rupees_text(v_total),
                   public.rupees_text((v_pen->>'delivery_fee')::bigint), public.rupees_text((v_pen->>'handling_fee')::bigint),
                   public.rupees_text((v_pen->>'rider_pay')::bigint), public.rupees_text((v_pen->>'packing')::bigint),
                   case when (v_pen->>'gateway_fee')::bigint > 0 then ', payment gateway fee ₹' || public.rupees_text((v_pen->>'gateway_fee')::bigint) else '' end)
            || case when v_from_online + v_from_wallet > 0 then format(' ₹%s was kept from your refund.', public.rupees_text(v_from_online + v_from_wallet)) else '' end
            || case when v_owed > 0 then format(' ₹%s is due: cash on delivery is off until it is paid (Account > Dues).', public.rupees_text(v_owed)) else '' end,
            false);
  end if;

  perform public.support_log(v_ticket.id, 'failed_delivery', jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
    'reason', v_reason, 'goods', v_goods, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online,
    'refund_wallet', v_wallet - v_from_wallet, 'lines', jsonb_array_length(v_ids), 'penalty', v_total, 'penalty_from_refund', v_from_online + v_from_wallet,
    'owed', v_owed));
  return jsonb_build_object('order_id', v_order.id, 'movement_ids', v_ids, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online,
                            'refund_wallet', v_wallet - v_from_wallet, 'penalty', v_total, 'owed', v_owed, 'dues_id', v_dues);
end;
$$;
revoke execute on function public.apply_failed_delivery(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. The bill (as 0083): a refund that split is one line
-- ---------------------------------------------------------------------------------------------
create or replace function public.order_bill(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
  v_day date;
  v_entity record;
  v_buyer_gstin text;
  v_seller_state text;
  v_inter boolean;
  v_lines_total bigint;
  v_unitemised bigint;
  v_gap bigint;
  v_discount bigint;
  v_other bigint;
  v_free_delivery boolean;
  v_items jsonb;
  v_fees jsonb;
  v_gst jsonb;
  v_unset jsonb;
  v_payments jsonb;
  v_paid bigint;
  v_to_pay bigint;
  v_after jsonb;
  v_back bigint;
  v_charged bigint;
  v_seller jsonb;
  v_ist constant text := 'Asia/Kolkata';
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  -- The service key and the database itself (no app caller) read any bill.
  if public.current_role() is not null
     and o.user_id is distinct from auth.uid()
     and not public.is_support()
     and not public.is_store_member(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.stores where id = o.store_id;

  -- The bill's date: delivery, else when it was placed (India time), as the sales register.
  v_day := (coalesce(o.delivered_at, o.created_at) at time zone v_ist)::date;
  v_buyer_gstin := nullif(trim(o.business_snapshot->>'gstin'), '');
  select e.legal_name, e.registered_address, e.state_code,
         (select r.number from core.registrations r
           where r.legal_entity_id = e.id and r.kind = 'gstin' and r.valid_from <= v_day and (r.valid_to is null or r.valid_to >= v_day)
           order by r.valid_from desc limit 1) as gstin,
         (select r.number from core.registrations r
           where r.legal_entity_id = e.id and r.kind = 'fssai' and r.valid_from <= v_day and (r.valid_to is null or r.valid_to >= v_day)
           order by r.valid_from desc limit 1) as fssai
    into v_entity
    from core.legal_entities e where e.id = o.legal_entity_id;
  -- The seller's state as books_sale_lines: a shop's GSTIN, else the company's GSTIN or state.
  v_seller_state := case when s.kind = 'retailer' then left(s.gstin, 2) else coalesce(left(v_entity.gstin, 2), v_entity.state_code) end;
  v_inter := v_buyer_gstin is not null and v_seller_state is not null and left(v_buyer_gstin, 2) <> v_seller_state;

  -- Items -------------------------------------------------------------------------------------
  select coalesce(sum(line_total), 0) into v_lines_total from public.order_items where order_id = o.id;
  -- A B2B bill read from a photo can carry a total without lines (bill_photo_request).
  v_unitemised := greatest(o.subtotal - v_lines_total, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'name', x.name, 'unit_label', x.unit_label,
           'ordered', x.ordered, 'quantity', x.quantity, 'unit_price', x.unit_price, 'mrp', x.mrp, 'amount', x.line_total,
           'state', x.state, 'replaces', x.replaces, 'replaced_by', x.replaced_by,
           'packed_amount', case when x.basin_amount is not null and x.quantity > 0 then x.basin_amount * x.quantity end,
           'packed_unit', case when x.basin_amount is not null and x.quantity > 0 then x.basin_unit end,
           'gst_rate', case when x.rate_set then x.gst_rate end, 'hsn_code', x.hsn_code,
           'taxable_value', x.taxable_value, 'tax', x.tax_amount)
         order by x.sort_name, x.substitute_for is not null, x.name, x.id), '[]'::jsonb)
    into v_items
    from (select i.*, coalesce(i.original_quantity, i.quantity) as ordered,
                 not (i.hsn_code is null and i.gst_rate = 0) as rate_set,
                 par.name as replaces, sub.name as replaced_by, coalesce(par.name, i.name) as sort_name,
                 case when i.substitute_for is not null then 'substitute'
                      when i.quantity = 0 and sub.name is not null then 'replaced'
                      when i.quantity = 0 then 'removed'
                      when i.original_quantity is not null and i.original_quantity > i.quantity then 'reduced'
                      else 'ok' end as state
            from public.order_items i
            left join public.order_items par on par.id = i.substitute_for
            left join lateral (select y.name from public.order_items y where y.substitute_for = i.id order by y.id limit 1) sub on true
           where i.order_id = o.id) x;
  if v_unitemised > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', null, 'name', 'Items on the shop''s bill', 'unit_label', null, 'ordered', null, 'quantity', null, 'unit_price', null,
      'mrp', null, 'amount', v_unitemised, 'state', 'unitemised', 'replaces', null, 'replaced_by', null,
      'packed_amount', null, 'packed_unit', null, 'gst_rate', null, 'hsn_code', null, 'taxable_value', null, 'tax', null));
  end if;

  -- Fees, discount, tip ------------------------------------------------------------------------
  -- Whatever the lines, fees and tip come to beyond the total is the discount (the coupon, also
  -- after lines came down); a total above them is "other charges". The bill always adds up.
  v_gap := o.subtotal + o.delivery_fee + o.handling_fee + o.tip - o.total;
  v_discount := greatest(v_gap, 0);
  v_other := greatest(-v_gap, 0);
  v_free_delivery := o.coupon_code is not null and o.delivery_fee = 0
    and exists (select 1 from public.coupons c where upper(c.code) = upper(o.coupon_code) and c.discount_type = 'free_delivery');
  select coalesce(jsonb_agg(jsonb_build_object('kind', f.kind, 'amount', f.amount,
                                               'gst_rate', case when f.kind <> 'other' then 18 end,
                                               'taxable_value', case when f.kind <> 'other' then round(f.amount * 100.0 / 118)::bigint end,
                                               'tax', case when f.kind <> 'other' then f.amount - round(f.amount * 100.0 / 118)::bigint end)
                            order by f.ord), '[]'::jsonb)
    into v_fees
    from (values (1, 'delivery', o.delivery_fee), (2, 'handling', o.handling_fee), (3, 'other', v_other)) f(ord, kind, amount)
   where f.amount > 0;

  -- GST by rate ----------------------------------------------------------------------------------
  -- Line by line, as books_sale_lines: CGST is half the line's tax rounded down, SGST the rest, so
  -- the halves always add up; IGST in full to a business buyer in another state.
  with t as (
    select i.gst_rate as rate, i.line_total as value, i.taxable_value as taxable, i.tax_amount as tax, true as item
      from public.order_items i
     where i.order_id = o.id and i.quantity > 0 and not (i.hsn_code is null and i.gst_rate = 0)
    union all
    select (f->>'gst_rate')::numeric, (f->>'amount')::bigint, (f->>'taxable_value')::bigint, (f->>'tax')::bigint, false
      from jsonb_array_elements(v_fees) f where f->>'gst_rate' is not null
  ), s2 as (
    select t.*, case when v_inter then 0 else t.tax / 2 end as cgst,
                case when v_inter then 0 else t.tax - t.tax / 2 end as sgst,
                case when v_inter then t.tax else 0 end as igst
      from t
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'rate', g.rate, 'value', g.value, 'taxable_value', g.taxable, 'tax', g.tax, 'cgst', g.cgst, 'sgst', g.sgst, 'igst', g.igst,
           'items_taxable_value', g.items_taxable, 'items_tax', g.items_tax, 'fees_taxable_value', g.fees_taxable, 'fees_tax', g.fees_tax)
         order by g.rate), '[]'::jsonb)
    into v_gst
    from (select rate, sum(value)::bigint as value, sum(taxable)::bigint as taxable, sum(tax)::bigint as tax,
                 sum(cgst)::bigint as cgst, sum(sgst)::bigint as sgst, sum(igst)::bigint as igst,
                 coalesce(sum(taxable) filter (where item), 0)::bigint as items_taxable, coalesce(sum(tax) filter (where item), 0)::bigint as items_tax,
                 coalesce(sum(taxable) filter (where not item), 0)::bigint as fees_taxable, coalesce(sum(tax) filter (where not item), 0)::bigint as fees_tax
            from s2 group by rate) g;
  select jsonb_build_object('value', x.value + v_unitemised + v_other, 'lines', x.n + (v_unitemised > 0)::int + (v_other > 0)::int)
    into v_unset
    from (select coalesce(sum(line_total), 0)::bigint as value, count(*)::int as n from public.order_items i
           where i.order_id = o.id and i.quantity > 0 and i.hsn_code is null and i.gst_rate = 0) x;

  -- Payments -------------------------------------------------------------------------------------
  -- Paid: captured (refunds are listed after). Still to pay: cash on delivery not collected yet,
  -- or an online payment not made yet, while the order is live.
  select coalesce(jsonb_agg(jsonb_build_object('provider', p.provider, 'method', p.method, 'amount', p.amount, 'state', p.state,
                                               'collected_via', p.collected_via, 'at', coalesce(p.collected_at, p.updated_at))
                            order by p.created_at), '[]'::jsonb),
         coalesce(sum(p.amount) filter (where p.state = 'paid'), 0),
         coalesce(sum(p.amount) filter (where p.state in ('to_pay', 'waiting')), 0)
    into v_payments, v_paid, v_to_pay
    from (select p.*, case when p.status in ('captured', 'partially_refunded', 'refunded') then 'paid'
                           when p.status = 'failed' or o.status in ('cancelled', 'refunded') then null
                           when p.provider = 'cod' then 'to_pay'
                           else 'waiting' end as state
            from public.payments p where p.order_id = o.id and p.amount > 0) p
   where p.state is not null;

  -- After delivery: refunds, credits and charges ----------------------------------------------
  -- sign -1 takes money off what was paid, +1 adds to it; counts false: shown, not in net paid
  -- (a refund coupon is spent on a later order; a charge kept from a refund is in that refund).
  with a as (
    -- Back to the original payment (gateway refunds): short picks, cheaper replacements, help
    -- requests, cancellations. Failed attempts are left out. A confirmed one carries when it was
    -- confirmed ("done on <date>"); one on its way, when it was asked for. The part of the same
    -- refund that went back to the wallet (it came from there, 0093) is in its amount, as wallet_part.
    select case when f.status = 'processed' then coalesce(f.processed_at, f.created_at) else f.created_at end as at, 'refund' as kind,
           'Refund: ' || case when ad.note is not null then regexp_replace(ad.note, '^₹[0-9.,]+ refunded: ', '')
                              when t.ticket_number is not null then 'help request #' || t.ticket_number
                              when f.reason ~ '^Support ' then 'help request #' || substr(f.reason, 9)
                              else coalesce(nullif(trim(f.reason), ''), 'refund') end as label,
           f.amount + wp.amount as amount, 'original' as dest, p.method::text as method, case when f.status = 'processed' then 'done' else 'on_the_way' end as state,
           true as counts, -1 as sign, wp.amount as wallet_part
      from public.refunds f
      join public.payments p on p.id = f.payment_id
      cross join lateral (select coalesce(sum(w.amount), 0)::bigint as amount from public.wallet_transactions w
                           where w.split_refund_id = f.id and w.order_id = o.id and w.kind = 'refund' and w.amount > 0) wp
      left join public.order_adjustments ad on ad.refund_id = f.id
      left join public.support_refunds sr on sr.refund_id = f.id
      left join public.support_tickets t on t.id = sr.ticket_id
     where p.order_id = o.id and f.status <> 'failed'
    union all
    -- Back to the RATION wallet (the wallet line's note says why), unless it is in a refund above.
    select w.created_at, 'refund',
           'Refund: ' || case when w.note ~ '^₹[0-9.,]+ refunded: ' then regexp_replace(w.note, '^₹[0-9.,]+ refunded: ', '')
                              when w.note ~ '^Support ' then 'help request #' || substr(w.note, 9)
                              else coalesce(nullif(trim(w.note), ''), 'refund') end,
           w.amount, 'wallet', null, 'done', true, -1, 0
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.kind = 'refund' and w.amount > 0
       and not exists (select 1 from public.refunds f2 join public.payments p2 on p2.id = f2.payment_id
                        where f2.id = w.split_refund_id and p2.order_id = o.id and f2.status <> 'failed')
    union all
    -- Taken from the wallet for this order besides paying for it (a failed delivery's penalty).
    select w.created_at, 'charge', coalesce(nullif(trim(w.note), ''), 'Charge'), -w.amount, 'wallet', null, 'done', true, 1, 0
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.amount < 0 and w.kind not in ('order_debit', 'dues')
    union all
    -- Help-request refunds paid outside the app, and refund coupons.
    select sr.created_at, case when sr.destination = 'coupon' then 'coupon' else 'refund' end,
           case when sr.destination = 'coupon' then 'Refund coupon ' || coalesce(c.code, '') || ': help request #' || t.ticket_number
                else 'Refund: help request #' || t.ticket_number || ', paid outside the app' end,
           sr.amount, sr.destination, null, 'done', sr.destination = 'manual', -1, 0
      from public.support_refunds sr
      join public.support_tickets t on t.id = sr.ticket_id
      left join public.coupons c on c.id = sr.coupon_id
     where sr.order_id = o.id and sr.destination in ('manual', 'coupon')
    union all
    -- A failed delivery's charge (0073): kept from the refund (already in it), paid since, still
    -- due, or waived.
    select d.created_at, 'charge', 'Failed delivery charge, kept from the refund', d.from_refund, null, null, 'done', false, 1, 0
      from public.customer_dues d where d.order_id = o.id and d.from_refund > 0
    union all
    select coalesce(d.settled_at, d.created_at), case d.status when 'paid' then 'charge' when 'open' then 'owed' else 'waived' end,
           case d.status when 'paid' then 'Failed delivery charge paid' when 'open' then 'Failed delivery charge still due' else 'Failed delivery charge waived' end,
           d.owed, null, null, 'done', d.status = 'paid', 1, 0
      from public.customer_dues d where d.order_id = o.id and d.owed > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'label', a.label, 'amount', a.amount, 'to', a.dest, 'method', a.method,
                                               'state', a.state, 'counts', a.counts, 'sign', a.sign, 'at', a.at, 'wallet_part', a.wallet_part)
                            order by a.at, a.label), '[]'::jsonb),
         coalesce(sum(a.amount) filter (where a.counts and a.sign < 0), 0),
         coalesce(sum(a.amount) filter (where a.counts and a.sign > 0), 0)
    into v_after, v_back, v_charged
    from a;

  -- Seller -------------------------------------------------------------------------------------
  v_seller := case when s.kind = 'retailer' then
      jsonb_build_object('kind', 'shop', 'legal_name', s.name, 'gstin', s.gstin, 'fssai', s.fssai_number, 'address', s.address)
    else
      jsonb_build_object('kind', 'ration', 'legal_name', v_entity.legal_name, 'gstin', v_entity.gstin,
                         'fssai', coalesce(s.fssai_number, v_entity.fssai), 'address', v_entity.registered_address)
    end;

  return jsonb_build_object(
    'order_id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'channel', o.channel,
    'placed_at', o.created_at,
    'placed_at_ist', to_char(o.created_at at time zone v_ist, 'DD Mon YYYY, FMHH12:MI AM'),
    'delivered_at', o.delivered_at,
    'delivered_at_ist', to_char(o.delivered_at at time zone v_ist, 'DD Mon YYYY, FMHH12:MI AM'),
    'bill_date', v_day,
    'store', jsonb_build_object('name', s.name, 'code', s.code, 'kind', s.kind),
    'deliver_to', nullif(concat_ws(', ', nullif(trim(o.address_snapshot->>'line1'), ''), nullif(trim(o.address_snapshot->>'city'), ''),
                                   nullif(trim(o.address_snapshot->>'pincode'), '')), ''),
    'buyer', case when o.business_snapshot is not null and nullif(trim(o.business_snapshot->>'business_name'), '') is not null
                  then jsonb_build_object('business_name', o.business_snapshot->>'business_name', 'gstin', v_buyer_gstin) end,
    'seller', v_seller,
    'items', v_items,
    'item_total', o.subtotal,
    'mrp_savings', (select coalesce(sum(greatest(i.mrp - i.unit_price, 0) * i.quantity), 0) from public.order_items i where i.order_id = o.id),
    'fees', v_fees,
    'discount', v_discount,
    'coupon_code', o.coupon_code,
    'free_delivery', v_free_delivery,
    'tip', o.tip,
    'total', o.total,
    'payments', v_payments,
    'paid', v_paid,
    'to_pay', v_to_pay,
    'after', v_after,
    'refunded', v_back,
    'charged', v_charged,
    'net_paid', v_paid + v_charged - v_back,
    'gst', jsonb_build_object(
      'inter_state', v_inter,
      'groups', v_gst,
      'total_tax', (select coalesce(sum((g->>'tax')::bigint), 0) from jsonb_array_elements(v_gst) g),
      'not_set', case when (v_unset->>'lines')::int > 0 then v_unset end,
      'before_discount', v_discount > 0),
    -- Changed through a help request before 0052: the customer's item list shows the order as placed.
    'changed_after_placing', exists (select 1 from public.order_customer_copies c where c.order_id = o.id)
  );
end;
$$;
revoke execute on function public.order_bill(uuid) from public, anon;
grant execute on function public.order_bill(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 7. Stock from a help ticket (as 0087): "arrived cold?" for chilled and frozen goods in
-- ---------------------------------------------------------------------------------------------
-- A store that cannot use the Console asks support to record its goods. Goods in (intake) of a
-- cold item asks "arrived cold?" (p_arrived_cold), as the stock form and purchase orders do (0088):
-- not answered, ARRIVED_COLD_ASK; no, the stock is refused (nothing enters), the answer is kept
-- (cold_intake_checks) and the ticket says why. Answers the stock as it is then.
drop function public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean);
create function public.support_stock_change(p_ticket_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null,
                                            p_reference text default null, p_unit_cost bigint default null, p_to_store uuid default null, p_force boolean default false,
                                            p_arrived_cold boolean default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
  v_force boolean;
  v_cold text;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'TICKET_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_ticket.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  if v_ticket.assignee_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_ASSIGNED' using errcode = 'P0001';
  end if;
  if v_ticket.store_id is null or (select kind from public.stores where id = v_ticket.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_kind = 'count' then
    raise exception 'USE_STOCK_LEFT' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'return', 'outtake', 'damage', 'transfer') or p_quantity is null or p_quantity <= 0
     or (nullif(trim(p_note), '') is null and not public.is_admin()) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label, cold_chain into v_product, v_cold from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := coalesce(nullif(trim(p_note), ''), 'Changed by an admin');
  v_force := p_force or public.is_admin();

  -- Cold chain (0088): a cold item's goods in must say whether they arrived cold.
  if p_kind = 'intake' and v_cold is not null then
    if p_arrived_cold is null then
      raise exception 'ARRIVED_COLD_ASK' using errcode = 'P0001';
    end if;
    insert into public.cold_intake_checks (store_id, product_id, quantity, arrived_cold, source, reference, checked_by)
    values (v_ticket.store_id, p_product_id, p_quantity, p_arrived_cold, 'ticket', v_ref, auth.uid());
    if not p_arrived_cold then
      v_after := coalesce((select quantity from public.inventory where store_id = v_ticket.store_id and product_id = p_product_id), 0);
      perform public.support_log(p_ticket_id, 'stock_refused', jsonb_strip_nulls(jsonb_build_object(
        'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'cold', v_cold,
        'stock_after', v_after, 'reference', nullif(trim(p_reference), ''), 'why', 'not_cold')));
      insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
      values (p_ticket_id, auth.uid(), 'system',
              format('Stock refused: %s × %s did not arrive cold (%s), so nothing entered stock (%s). Stock still %s. Ask the supplier to replace it.',
                     p_quantity, v_product, case v_cold when 'frozen' then 'frozen item' else 'chilled item' end, v_note, v_after), true);
      return v_after;
    end if;
  end if;

  perform set_config('ration.stock_ticket', p_ticket_id::text, true);
  if p_kind = 'transfer' then
    if p_to_store is null or p_to_store = v_ticket.store_id or (select kind from public.stores where id = p_to_store) not in ('dark_store', 'godown') then
      raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
    end if;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, -p_quantity, 'transfer_out', v_ref, v_note, null, v_force);
    perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref, v_note);
  else
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id,
      case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
      p_kind, v_ref, v_note, case when p_kind = 'intake' and public.is_admin() then p_unit_cost end, v_force);
  end if;
  perform set_config('ration.stock_ticket', '', true);

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''),
    'arrived_cold', case when p_kind = 'intake' and v_cold is not null then true end)));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          format('Stock %s: %s × %s (%s%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note,
                 case when p_kind = 'intake' and v_cold is not null then ', arrived cold' else '' end, v_after), true);
  return v_after;
end;
$$;
revoke execute on function public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean) from public, anon;
grant execute on function public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean) to authenticated, service_role;
