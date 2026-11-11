-- 0065: Cashfree as the main payment gateway, Razorpay kept as a switchable backup (owner's
-- decision, Nov 2026; audit X-H3).
--
-- * payments.provider names the gateway that took (or is taking) the money: 'cashfree' or
--   'razorpay' (public.is_gateway). Orders are still created with an online payment row marked
--   'razorpay' until the edge function has opened the gateway's order; attach_provider_order now
--   says which gateway it was (default 'razorpay', as before).
-- * confirm_payment, queue_refund, cancel_order and the unpaid-order sweep accept either gateway.
--   confirm_payment takes the gateway (p_provider) for a payment it has to add.
-- * claim_due_refunds and stale_unpaid_orders also answer the gateway and its order id, so the
--   payments worker sends each refund to the gateway that took the money (Cashfree refunds are
--   made against the gateway's order).
-- * Nothing here decides by itself: the same idempotent functions serve the checkout return, the
--   webhook and the worker.

create or replace function public.is_gateway(p_provider text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_provider in ('razorpay', 'cashfree'), false);
$$;
revoke execute on function public.is_gateway(text) from public, anon;
grant execute on function public.is_gateway(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The gateway's order on the open payment
-- ---------------------------------------------------------------------------
drop function public.attach_provider_order(uuid, text);
create function public.attach_provider_order(p_order_id uuid, p_provider_order_id text, p_provider text default 'razorpay')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_gateway(p_provider) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.payments
     set provider_order_id = p_provider_order_id, provider = p_provider
   where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is null and status in ('created', 'failed');
end;
$$;
revoke execute on function public.attach_provider_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_provider_order(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Confirmation (as 0011, for either gateway)
-- ---------------------------------------------------------------------------
drop function public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint);
create function public.confirm_payment(
  p_order_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_method public.payment_method default null,
  p_raw jsonb default null,
  p_amount bigint default null,
  p_provider text default null
)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
begin
  if p_provider_payment_id is null or (p_provider is not null and not public.is_gateway(p_provider)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.payments where provider_payment_id = p_provider_payment_id) then
    return v_order.status; -- already recorded (the checkout return, the webhook and the worker all report each payment)
  end if;

  select * into v_payment from public.payments
   where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is null
     and status in ('created', 'authorized', 'failed')
   order by (provider_order_id is not distinct from p_provider_order_id) desc, created_at limit 1 for update;

  if found then
    update public.payments
       set provider_order_id = coalesce(p_provider_order_id, provider_order_id),
           provider = coalesce(p_provider, provider),
           provider_payment_id = p_provider_payment_id,
           method = coalesce(p_method, method),
           amount = coalesce(p_amount, amount),
           status = 'captured',
           raw = coalesce(p_raw, raw)
     where id = v_payment.id
    returning * into v_payment;
  else
    insert into public.payments (order_id, provider, provider_order_id, provider_payment_id, method, amount, status, raw)
    values (p_order_id, coalesce(p_provider, 'razorpay'), p_provider_order_id, p_provider_payment_id,
            coalesce(p_method, case when v_order.payment_method in ('cod', 'ration_wallet') then 'upi' else v_order.payment_method end),
            coalesce(p_amount, v_order.total), 'captured', p_raw)
    returning * into v_payment;
  end if;

  if v_order.status = 'pending_payment' then
    update public.orders set status = 'placed' where id = p_order_id;
    perform public.append_order_event(p_order_id, 'placed', 'Payment received');
    return 'placed';
  end if;

  -- Paid twice, or paid after the order was closed: the money goes back in full.
  perform public.queue_refund(v_payment.id, v_payment.amount,
    case when v_order.status in ('cancelled', 'refunded') then 'Payment received after the order was cancelled' else 'Duplicate payment' end);
  perform public.append_order_event(p_order_id, v_order.status,
    case when v_order.status in ('cancelled', 'refunded') then 'Late payment received; refund queued' else 'Duplicate payment received; refund queued' end);
  return v_order.status;
end;
$$;
revoke execute on function public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint, text) from public, anon, authenticated;
grant execute on function public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint, text) to service_role;

-- ---------------------------------------------------------------------------
-- Refunds (as 0011, for either gateway)
-- ---------------------------------------------------------------------------
create or replace function public.queue_refund(p_payment_id uuid, p_amount bigint, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_refunded bigint;
  v_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_gateway(v_payment.provider) or v_payment.status not in ('captured', 'partially_refunded') or v_payment.provider_payment_id is null then
    raise exception 'PAYMENT_NOT_REFUNDABLE' using errcode = 'P0001';
  end if;
  select coalesce(sum(amount), 0) into v_refunded from public.refunds where payment_id = p_payment_id and status <> 'failed';
  if p_amount is null or p_amount <= 0 or v_refunded + p_amount > v_payment.amount then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
  insert into public.refunds (payment_id, amount, reason) values (p_payment_id, p_amount, p_reason) returning id into v_id;
  return v_id;
end;
$$;

-- The worker claims due refunds, now with the gateway and its order id (Cashfree refunds name it).
drop function public.claim_due_refunds(integer);
create function public.claim_due_refunds(p_limit integer default 10)
returns table (refund_id uuid, payment_id uuid, provider text, provider_order_id text, provider_payment_id text, amount bigint, order_id uuid, attempts integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with due as (
    select r.id from public.refunds r
     where (r.status = 'pending' and r.next_attempt_at <= now())
        or (r.status = 'processing' and r.updated_at < now() - interval '10 minutes')
     order by r.next_attempt_at
     limit p_limit
     for update skip locked
  ), claimed as (
    update public.refunds r set status = 'processing', attempts = r.attempts + 1
      from due where r.id = due.id
    returning r.id, r.payment_id, r.amount, r.attempts
  )
  select c.id, c.payment_id, p.provider, p.provider_order_id, p.provider_payment_id, c.amount, p.order_id, c.attempts
    from claimed c join public.payments p on p.id = c.payment_id;
end;
$$;
revoke execute on function public.claim_due_refunds(integer) from public, anon, authenticated;
grant execute on function public.claim_due_refunds(integer) to service_role;

-- ---------------------------------------------------------------------------
-- Cancellation (as 0054, for either gateway)
-- ---------------------------------------------------------------------------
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
  v_refund_online bigint := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.user_id <> p_actor then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Once ordered is ordered: a customer may only close an order whose online payment never
  -- completed at checkout (not a B2B order the shop already confirmed).
  if p_by_customer and (v_order.status <> 'pending_payment' or v_order.channel = 'b2b'
                        or exists (select 1 from public.payments p where p.order_id = p_order_id
                                     and p.status in ('authorized', 'captured', 'partially_refunded'))) then
    raise exception 'ORDER_CANNOT_BE_CANCELLED' using errcode = 'P0001';
  end if;
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;

  update public.inventory i
     set reserved = greatest(0, i.reserved - oi.quantity)
    from public.order_items oi
   where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;

  update public.coupons c set used_count = greatest(0, c.used_count - 1)
   where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
  delete from public.coupon_redemptions where order_id = p_order_id;

  for v_payment in select * from public.payments where order_id = p_order_id and status in ('captured', 'partially_refunded') order by created_at for update loop
    if v_payment.provider = 'wallet' then
      update public.profiles set wallet_balance = wallet_balance + v_payment.amount where id = v_order.user_id;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_order.user_id, v_payment.amount, 'refund', p_order_id, 'Order cancelled');
      update public.payments set status = 'refunded' where id = v_payment.id;
    elsif public.is_gateway(v_payment.provider) and v_payment.provider_payment_id is not null then
      v_amount := public.refundable_amount(v_payment.id);
      if v_amount > 0 then
        perform public.queue_refund(v_payment.id, v_amount, coalesce(p_reason, 'Order cancelled'));
        v_refund_online := v_refund_online + v_amount;
      end if;
    end if;
  end loop;
  -- An unpaid online order: its open payment attempt will never complete now.
  update public.payments set status = 'failed' where order_id = p_order_id and public.is_gateway(provider) and status = 'created';

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_order_id;
  update public.photo_requests set status = 'declined' where order_id = p_order_id and status = 'billed';
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online);
end;
$$;

-- ---------------------------------------------------------------------------
-- Unpaid orders (as 0015), with the gateway
-- ---------------------------------------------------------------------------
drop function public.stale_unpaid_orders(integer, integer);
create function public.stale_unpaid_orders(p_minutes integer default 30, p_limit integer default 20)
returns table (order_id uuid, provider text, provider_order_id text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, g.provider, g.provider_order_id, o.created_at
    from public.orders o
    left join lateral (
      select p.provider, p.provider_order_id from public.payments p
       where p.order_id = o.id and public.is_gateway(p.provider) and p.provider_order_id is not null
       order by p.created_at limit 1) g on true
   where o.status = 'pending_payment' and coalesce(o.respond_by, o.created_at + make_interval(mins => p_minutes)) < now()
   order by o.created_at
   limit p_limit;
$$;
revoke execute on function public.stale_unpaid_orders(integer, integer) from public, anon, authenticated;
grant execute on function public.stale_unpaid_orders(integer, integer) to service_role;
