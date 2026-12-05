-- 0167 (fixer rvmoney, 5 Dec 2026): the review of the payments and money code (0160, 0161).
-- supabase/tests/fix-review-money.sql checks each fix.
--
--   1. A refund paid by transfer stays paid by transfer: a late "failed" event from the gateway no
--      longer turns it back to failed (the alert reopened, the payment's room for refunds went back up
--      and "Try again" could pay it twice). A late "processed" event means the customer got the money
--      twice: the refund stays as it is and the Console gets an alert (once).
--   2. A Cashfree refund that Cashfree cancelled or rejected cannot be sent again: Cashfree takes each
--      refund id once, so a retry only reads the same cancelled refund back (after ~31 minutes of
--      tries, while the Console said "sent again"). Now the worker keeps Cashfree's refund id and marks
--      it failed at once, "Try again" is not offered and admin_refund_retry refuses it
--      (GATEWAY_CANCELLED): the admin pays it by bank or UPI transfer.
--   3. Money paid twice (extra_payments) whose refund the gateway cancels opens a Console alert (it
--      failed silently before), and refunds of it left "submitted" are asked about after 6 hours
--      (claim_submitted_extra_refunds), as order refunds are since 0161.
--   4. A failed refund (still owed to the customer) holds the account's deletion, as a refund being
--      paid does (waiting_for 'refunds', OPEN_REFUNDS).
--   6. A morning payment's checkout paid with another amount is marked failed, so the next Pay opens a
--      new checkout (before, every Pay found the paid Cashfree order, settled it to amount_mismatch
--      again and gave no checkout: the booking could never be paid).
--   (5, the Razorpay webhook and an older Razorpay order, is fixed in the webhook: no database change.)
--
-- Replaced (create or replace, from their latest definitions): public.record_refund_event (0160),
-- public.record_refund_attempt (0011), core.failed_refund_json (0161), public.admin_refund_retry (0161),
-- core.account_open_work (0161), public.confirm_morning_payment (0160).
-- Altered: public.morning_payment_attempts (status check: 'failed').
-- New: public.claim_submitted_extra_refunds.

-- ---------------------------------------------------------------------------------------------
-- 1 and 3. Refund events from the gateway (the webhooks and the worker's 6-hour check)
-- ---------------------------------------------------------------------------------------------
-- As 0160; rvmoney: a refund paid by transfer is never turned back (1); an extra payment's refund that
-- fails opens an alert (3).
create or replace function public.record_refund_event(p_provider_refund_id text, p_refund_id uuid, p_processed boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds%rowtype;
  v_extra public.extra_payments%rowtype;
  v_order public.orders%rowtype;
begin
  select * into v_refund from public.refunds
   where provider_refund_id = p_provider_refund_id or (p_refund_id is not null and id = p_refund_id)
   order by (provider_refund_id = p_provider_refund_id) desc nulls last
   limit 1 for update;
  if not found then
    -- pay: an extra payment's refund (its id is the extra payment's).
    select * into v_extra from public.extra_payments
     where (provider_refund_id = p_provider_refund_id or (p_refund_id is not null and id = p_refund_id))
       and status in ('pending', 'processing', 'submitted', 'failed')
     order by (provider_refund_id = p_provider_refund_id) desc nulls last
     limit 1 for update;
    if not found then
      return;
    end if;
    update public.extra_payments
       set provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
           status = case when p_processed then 'processed' else 'failed' end,
           processed_at = case when p_processed then now() end,
           last_error = case when p_processed then null else coalesce(left(p_error, 1000), 'Refund failed at the gateway') end,
           updated_at = now()
     where id = v_extra.id;
    -- rvmoney (3): the gateway cancelled it: nothing tries it again, so a person must know.
    if not p_processed and v_extra.status <> 'failed' then
      perform core.pay_alert(jsonb_build_object('what', 'refund_failed', 'ref', v_extra.ref, 'paid', v_extra.paid, 'refund', v_extra.refund_amount,
                                                'provider', v_extra.provider, 'extra_payment_id', v_extra.id,
                                                'error', left(coalesce(p_error, 'Refund failed at the gateway'), 200)));
    end if;
    return;
  end if;
  if v_refund.status = 'processed' then
    return;
  end if;
  -- rvmoney (1): paid by bank or UPI transfer (0161). A late failure changes nothing; a late success
  -- means the gateway paid it too: the customer has it twice, so the admins are told (once).
  if v_refund.status = 'paid_outside' then
    if p_processed and not exists (select 1 from public.console_alerts
                                    where kind = 'extra_payment' and details->>'what' = 'refund_twice' and details->>'refund_id' = v_refund.id::text) then
      select o.* into v_order from public.payments p join public.orders o on o.id = p.order_id where p.id = v_refund.payment_id;
      perform core.pay_alert(jsonb_build_object('what', 'refund_twice', 'ref', v_order.order_number, 'order_id', v_order.id,
                                                'refund_id', v_refund.id, 'paid', v_refund.amount, 'refund', 0,
                                                'provider_refund_id', p_provider_refund_id, 'paid_reference', v_refund.paid_reference));
    end if;
    return;
  end if;
  update public.refunds
     set provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
         status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then now() end,
         last_error = case when p_processed then null else coalesce(left(p_error, 1000), 'Refund failed at Razorpay') end
   where id = v_refund.id;
  if p_processed then
    perform public.sync_payment_refund_status(v_refund.payment_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. A refund Cashfree cancelled is not sent again under the same id
-- ---------------------------------------------------------------------------------------------
-- As 0011; rvmoney: an error that comes with the gateway's refund id is the gateway's own answer for
-- this refund (Cashfree cancelled or rejected it: _shared/payments.ts sendRefund). Trying the same
-- refund id again only reads that answer back, so the refund fails at once and keeps the id.
-- Other errors (the network, no keys) are retried with backoff as before.
create or replace function public.record_refund_attempt(p_refund_id uuid, p_provider_refund_id text, p_provider_status text, p_error text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds%rowtype;
  v_final boolean := p_provider_refund_id is not null;
begin
  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'REFUND_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_refund.status in ('processed', 'failed') then
    return v_refund.status;
  end if;
  if p_error is not null then
    update public.refunds
       set status = case when v_refund.attempts >= 6 or v_final then 'failed' else 'pending' end,
           provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
           last_error = left(p_error, 1000),
           next_attempt_at = now() + make_interval(mins => power(2, greatest(v_refund.attempts - 1, 0))::integer)
     where id = p_refund_id;
  else
    update public.refunds
       set status = case when p_provider_status = 'processed' then 'processed' else 'submitted' end,
           provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
           processed_at = case when p_provider_status = 'processed' then now() end,
           last_error = null
     where id = p_refund_id;
    if p_provider_status = 'processed' then
      perform public.sync_payment_refund_status(v_refund.payment_id);
    end if;
  end if;
  return (select status from public.refunds where id = p_refund_id);
end;
$$;

-- As 0161; rvmoney: can_retry is false for a Cashfree refund Cashfree already has (it cancelled or
-- rejected that refund id), and no_retry says why Try again is not offered.
create or replace function core.failed_refund_json(r public.refunds)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'amount', r.amount, 'reason', r.reason, 'status', r.status, 'last_error', r.last_error, 'attempts', r.attempts,
    'asked_at', r.created_at, 'failed_at', r.updated_at,
    'order_id', o.id, 'order_number', o.order_number, 'store_code', s.code, 'customer_name', c.full_name,
    'provider', p.provider, 'method', p.method,
    'resolved_at', r.resolved_at, 'resolved_by_name', (select x.full_name from public.profiles x where x.id = r.resolved_by),
    'resolve_note', r.resolve_note, 'paid_reference', r.paid_reference,
    -- Whether trying again can work: the payment still holds the amount, and the gateway can take it again.
    'can_retry', r.status = 'failed' and public.refundable_amount(p.id) >= r.amount and p.provider_payment_id is not null
                 and not (p.provider = 'cashfree' and r.provider_refund_id is not null),
    'no_retry', case when r.status <> 'failed' then null
                     when p.provider = 'cashfree' and r.provider_refund_id is not null then 'gateway_cancelled'
                     when public.refundable_amount(p.id) < r.amount or p.provider_payment_id is null then 'no_room' end)
    from public.payments p join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
    left join public.profiles c on c.id = o.user_id
   where p.id = r.payment_id;
$$;

-- As 0161; rvmoney: GATEWAY_CANCELLED for a Cashfree refund Cashfree already has.
create or replace function public.admin_refund_retry(p_refund_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.refunds%rowtype;
  o public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into r from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'failed' then
    raise exception 'NOT_FAILED' using errcode = 'P0001';
  end if;
  -- rvmoney: Cashfree takes a refund id once; this one it cancelled or rejected, so a retry would only
  -- read that back and fail again. It is paid by transfer instead.
  if r.provider_refund_id is not null and exists (select 1 from public.payments where id = r.payment_id and provider = 'cashfree') then
    raise exception 'GATEWAY_CANCELLED' using errcode = 'P0001';
  end if;
  -- Locks the payment as queue_refund does: nothing else may take the same money meanwhile.
  perform 1 from public.payments where id = r.payment_id for update;
  if public.refundable_amount(r.payment_id) < r.amount then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
  update public.refunds
     set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null,
         resolved_by = auth.uid(), resolved_at = now(), resolve_note = left(coalesce(nullif(btrim(p_note), ''), 'Tried again'), 300)
   where id = r.id;
  select o2.* into o from public.payments p join public.orders o2 on o2.id = p.order_id where p.id = r.payment_id;
  perform public.append_order_event(o.id, o.status, format('Refund of ₹%s tried again', public.rupees_text(r.amount)), auth.uid());
  perform public.kick_payments_worker();
  return core.failed_refund_json((select x from public.refunds x where x.id = r.id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Extra payments' refunds left "submitted" are asked about (as claim_submitted_refunds, 0161)
-- ---------------------------------------------------------------------------------------------
-- A lost webhook left one "submitted" for good. The payments worker asks Cashfree about those
-- submitted more than p_hours ago, each at most every p_hours (updated_at moves when handed out), and
-- records the answer through record_refund_event.
create or replace function public.claim_submitted_extra_refunds(p_hours integer default 6, p_limit integer default 10)
returns table (id uuid, provider text, provider_order_id text, provider_refund_id text, amount bigint)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select e.id from public.extra_payments e
     where e.status = 'submitted' and e.updated_at < now() - make_interval(hours => greatest(coalesce(p_hours, 6), 1))
     order by e.updated_at
     limit greatest(1, least(coalesce(p_limit, 10), 50))
     for update skip locked
  ), asked as (
    update public.extra_payments e set updated_at = now() from due where e.id = due.id
    returning e.id, e.provider, e.provider_order_id, e.provider_refund_id, e.refund_amount
  )
  select a.id, a.provider, a.provider_order_id, a.provider_refund_id, a.refund_amount from asked a;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. A failed refund holds the account's deletion
-- ---------------------------------------------------------------------------------------------
-- As 0161; rvmoney: a failed refund is still owed (an admin tries it again or pays it by transfer, and
-- needs the customer for that), so it holds the erase as a refund being paid does.
create or replace function core.account_open_work(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.orders o
                  where (o.user_id = p_user or o.rider_id = p_user)
                    and o.status in ('pending_payment', 'awaiting_confirmation', 'awaiting_customer', 'placed', 'accepted',
                                     'packing', 'ready', 'picked_up', 'out_for_delivery')) then 'open_orders'
    when exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
                  where o.user_id = p_user and r.status in ('pending', 'processing', 'submitted', 'failed')) then 'refunds'
    -- 0161 (R1): dues from a failed delivery still to pay.
    when exists (select 1 from public.customer_dues cd where cd.user_id = p_user and cd.status = 'open' and cd.owed > 0) then 'dues'
  end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. A morning checkout paid with another amount is closed
-- ---------------------------------------------------------------------------------------------
alter table public.morning_payment_attempts drop constraint morning_payment_attempts_status_check;
alter table public.morning_payment_attempts add constraint morning_payment_attempts_status_check
  -- failed (rvmoney): paid with another amount (refunded in full); the next Pay opens a new checkout.
  check (status in ('created', 'captured', 'failed'));

-- As 0160; rvmoney: the amount_mismatch branch marks its checkout failed.
create or replace function public.confirm_morning_payment(p_provider_order_id text, p_provider_payment_id text, p_amount bigint,
                                                          p_method public.payment_method, p_raw jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  a public.morning_payment_attempts%rowtype;
  p public.morning_payments%rowtype;
  v_booking text;
begin
  select * into a from public.morning_payment_attempts where provider_order_id = p_provider_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into p from public.morning_payments where id = a.payment_id for update;
  v_booking := (select booking_number from public.morning_bookings where id = p.booking_id);
  if p.status = 'captured' then
    if p.provider_payment_id = p_provider_payment_id then
      return 'captured';
    end if;
    -- pay (R2): paid twice (an old checkout still open): recorded, and it goes back in full.
    perform core.extra_payment_record('morning', p.id, null, p.user_id, v_booking, 'cashfree', p_provider_order_id, p_provider_payment_id,
                                      coalesce(p_amount, a.amount), coalesce(p_amount, a.amount), 'Morning deliveries paid twice', 'morning_twice');
    return 'already_paid';
  end if;
  if p_amount is not null and p_amount <> a.amount then
    -- pay (R2): another amount than the checkout's: recorded and refunded in full (no longer an error
    -- the webhook answered 500 to until Cashfree gave up); the payment stays open to pay again.
    perform core.extra_payment_record('morning', p.id, null, p.user_id, v_booking, 'cashfree', p_provider_order_id, p_provider_payment_id,
                                      p_amount, p_amount, 'Morning deliveries paid with a different amount', 'morning_amount');
    -- rvmoney: that Cashfree order is paid and takes nothing more, so it is no longer the open
    -- checkout: morning-pay opens a new one (it gave back no checkout for good before).
    update public.morning_payment_attempts set status = 'failed' where provider_order_id = a.provider_order_id and status = 'created';
    return 'amount_mismatch';
  end if;
  update public.morning_payment_attempts set status = 'captured' where provider_order_id = a.provider_order_id;
  update public.morning_payments
     set status = 'captured', provider_order_id = a.provider_order_id, provider_payment_id = p_provider_payment_id,
         method = coalesce(p_method, 'upi'), raw = p_raw, paid_at = now(), updated_at = now()
   where id = p.id;
  perform core.morning_apply(p.id, now());
  return 'captured';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing without a login; the worker's function for the service role only)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.claim_submitted_extra_refunds(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_submitted_extra_refunds(integer, integer) to service_role;
