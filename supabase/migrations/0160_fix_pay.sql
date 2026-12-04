-- 0160: payments and the server functions' security (build "pay", the scheduled fixes of 5 Dec 2026,
-- from the 4 Dec 2026 code check: docs/TODO.md "Fixes from the 4 Dec 2026 code check").
--
-- 1. H1 and M1: a gateway payment places an order only when it is the gateway order opened for that
--    order (a payment's notes can be set by the customer's own checkout) and covers what is due. A
--    payment that comes short (a late payment on an old, smaller checkout) is recorded, goes back in
--    full, and the order keeps waiting for its payment; the Console gets an alert.
-- 2. R2 and R17: money that came in and that we cannot use (a morning booking paid twice or with a
--    different amount, dues paid twice or beyond what was owed) is recorded in extra_payments and
--    refunded by the payments worker, with a Console alert. Before, the second morning payment was
--    dropped ("already_paid") and a different amount made the webhook fail until Cashfree gave up;
--    extra dues money was kept.
-- 3. R61: a paid gateway order with no RATION order here (an order lost in a restore) is recorded as
--    held in extra_payments with a Console alert, for a person to decide (refund it, or make the
--    order again). Before, it was logged and the webhook marked it handled.
-- 4. M2: only the AI functions record AI work. An API request to ai_record_recommendation must carry
--    the AI functions' key (worked out from the server's service key, which the database holds in the
--    vault); negative or absurd costs and token counts are refused.
--
-- Replaced (from their latest definitions): public.confirm_payment (0065), public.confirm_morning_payment
-- (0144), public.confirm_dues_payment (0073), public.record_refund_event (0011), public.console_alert_seen
-- (0156), public.ai_record_recommendation (0042).
-- Altered: public.console_alerts (kind check: 'extra_payment').
-- New: table public.extra_payments; functions core.pay_alert, core.extra_payment_record,
-- public.record_unmatched_payment, public.claim_extra_refunds, public.record_extra_refund_attempt,
-- core.ai_recorder_ok.

-- ---------------------------------------------------------------------------------------------
-- 0. Console alerts for money that needs a look
-- ---------------------------------------------------------------------------------------------
-- pay: one more kind (other builds may add kinds too: the lists are merged at merge time).
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment'));
-- (close_reason: 'seen' already covers it.)

-- An alert for the admins: details.what says which case (order_short, morning_twice, morning_amount,
-- dues_extra, no_order, refund_failed), with the amounts in paise and the number people know it by.
create or replace function core.pay_alert(p_details jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.console_alerts (kind, details) values ('extra_payment', p_details);
end;
$$;
revoke execute on function core.pay_alert(jsonb) from public, anon, authenticated, service_role;

-- As 0156; pay: Seen also closes a payment alert (each is about one payment, already recorded).
create or replace function public.console_alert_seen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.console_alerts%rowtype;
begin
  select * into v from public.console_alerts where id = p_id and closed_at is null for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or (v.kind in ('low_stock', 'cold_wait', 'no_rider') and public.current_role() = 'store_staff' and public.is_location_staff(v.store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.console_alerts
     set seen_by = auth.uid(), seen_at = now(),
         closed_at = case when kind in ('login_codes', 'road_map', 'extra_payment') then now() end,
         close_reason = case when kind in ('login_codes', 'road_map', 'extra_payment') then 'seen' end
   where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1. Money we cannot use: recorded, and refunded by the payments worker (or held for a person)
-- ---------------------------------------------------------------------------------------------
create table public.extra_payments (
  id uuid primary key default gen_random_uuid(),
  -- morning: a morning payment paid twice or with another amount; dues: dues paid twice or beyond what
  -- was owed; no_order: a gateway payment for an order this database does not have.
  source text not null check (source in ('morning', 'dues', 'no_order')),
  morning_payment_id uuid references public.morning_payments (id) on delete set null,
  dues_id uuid references public.customer_dues (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  -- What people know it by: the booking number, the dues' order number, or the order id the gateway named.
  ref text,
  provider text not null check (provider in ('cashfree', 'razorpay')),
  provider_order_id text not null,
  provider_payment_id text not null unique,
  paid bigint not null check (paid >= 0),
  refund_amount bigint not null check (refund_amount >= 0),
  reason text not null,
  -- held: a person decides (no_order); the others as public.refunds.
  status text not null check (status in ('held', 'pending', 'processing', 'submitted', 'processed', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_refund_id text unique,
  last_error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (refund_amount <= paid)
);
create index extra_payments_due on public.extra_payments (next_attempt_at) where status in ('pending', 'processing');
alter table public.extra_payments enable row level security;  -- no policies: the functions below
revoke all on table public.extra_payments from public, anon, authenticated;
grant select on table public.extra_payments to service_role;

-- Records one payment's extra money once (by the gateway's payment id): refunded by the worker when
-- p_refund > 0 and the source is not no_order; an alert either way. Answers whether it was new.
create or replace function core.extra_payment_record(
  p_source text, p_morning_payment_id uuid, p_dues_id uuid, p_user_id uuid, p_ref text, p_provider text,
  p_provider_order_id text, p_provider_payment_id text, p_paid bigint, p_refund bigint, p_reason text, p_what text
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_status text := case when p_source = 'no_order' or coalesce(p_refund, 0) <= 0 then 'held' else 'pending' end;
begin
  insert into public.extra_payments (source, morning_payment_id, dues_id, user_id, ref, provider, provider_order_id, provider_payment_id,
                                     paid, refund_amount, reason, status)
  values (p_source, p_morning_payment_id, p_dues_id, p_user_id, p_ref, p_provider, p_provider_order_id, p_provider_payment_id,
          greatest(coalesce(p_paid, 0), 0), least(greatest(coalesce(p_refund, 0), 0), greatest(coalesce(p_paid, 0), 0)), p_reason, v_status)
  on conflict (provider_payment_id) do nothing
  returning id into v_id;
  if v_id is null then
    return false;
  end if;
  perform core.pay_alert(jsonb_build_object('what', p_what, 'ref', p_ref, 'paid', greatest(coalesce(p_paid, 0), 0),
                                            'refund', case when v_status = 'pending' then least(greatest(coalesce(p_refund, 0), 0), greatest(coalesce(p_paid, 0), 0)) else 0 end,
                                            'provider', p_provider, 'extra_payment_id', v_id));
  if v_status = 'pending' then
    perform public.kick_payments_worker();
  end if;
  return true;
end;
$$;
revoke execute on function core.extra_payment_record(text, uuid, uuid, uuid, text, text, text, text, bigint, bigint, text, text)
  from public, anon, authenticated, service_role;

-- R61: a gateway payment whose RATION order is not here (lost in a restore, or an old checkout no
-- longer attached to any order). Held for a person; the webhook then records the event as handled.
create or replace function public.record_unmatched_payment(p_provider text, p_provider_order_id text, p_provider_payment_id text,
                                                           p_amount bigint, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_provider not in ('cashfree', 'razorpay') or p_provider_order_id is null or p_provider_payment_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Already recorded against an order (a race with the worker): nothing to hold.
  if exists (select 1 from public.payments where provider_payment_id = p_provider_payment_id) then
    return;
  end if;
  perform core.extra_payment_record('no_order', null, null, null, left(p_ref, 100), p_provider, p_provider_order_id, p_provider_payment_id,
                                    coalesce(p_amount, 0), 0, 'Paid at the gateway, but no RATION order here matches it', 'no_order');
end;
$$;
revoke execute on function public.record_unmatched_payment(text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_unmatched_payment(text, text, text, bigint, text) to service_role;

-- The worker claims due extra refunds (as claim_due_refunds: skip locked, a stuck one again after 10 minutes).
create or replace function public.claim_extra_refunds(p_limit integer default 10)
returns table (id uuid, provider text, provider_order_id text, provider_payment_id text, amount bigint, attempts integer)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select e.id from public.extra_payments e
     where (e.status = 'pending' and e.next_attempt_at <= now())
        or (e.status = 'processing' and e.updated_at < now() - interval '10 minutes')
     order by e.next_attempt_at
     limit p_limit
     for update skip locked
  ), claimed as (
    update public.extra_payments e set status = 'processing', attempts = e.attempts + 1, updated_at = now()
      from due where e.id = due.id
    returning e.id, e.provider, e.provider_order_id, e.provider_payment_id, e.refund_amount, e.attempts
  )
  select c.id, c.provider, c.provider_order_id, c.provider_payment_id, c.refund_amount, c.attempts from claimed c;
end;
$$;
revoke execute on function public.claim_extra_refunds(integer) from public, anon, authenticated;
grant execute on function public.claim_extra_refunds(integer) to service_role;

-- One refund call's result (as record_refund_attempt: backoff 1, 2, 4, 8, 16 minutes, failed after 6).
create or replace function public.record_extra_refund_attempt(p_id uuid, p_provider_refund_id text, p_provider_status text, p_error text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v public.extra_payments%rowtype;
begin
  select * into v from public.extra_payments where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status in ('processed', 'failed', 'held') then
    return v.status;
  end if;
  if p_error is not null then
    update public.extra_payments
       set status = case when v.attempts >= 6 then 'failed' else 'pending' end,
           last_error = left(p_error, 1000),
           next_attempt_at = now() + make_interval(mins => power(2, greatest(v.attempts - 1, 0))::integer),
           updated_at = now()
     where id = p_id;
    if v.attempts >= 6 then
      perform core.pay_alert(jsonb_build_object('what', 'refund_failed', 'ref', v.ref, 'paid', v.paid, 'refund', v.refund_amount,
                                                'provider', v.provider, 'extra_payment_id', v.id, 'error', left(p_error, 200)));
    end if;
  else
    update public.extra_payments
       set status = case when p_provider_status = 'processed' then 'processed' else 'submitted' end,
           provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
           processed_at = case when p_provider_status = 'processed' then now() end,
           last_error = null, updated_at = now()
     where id = p_id;
  end if;
  return (select status from public.extra_payments where id = p_id);
end;
$$;
revoke execute on function public.record_extra_refund_attempt(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_extra_refund_attempt(uuid, text, text, text) to service_role;

-- As 0011; pay: a refund the order refunds do not know may be an extra payment's (R2, R17).
create or replace function public.record_refund_event(p_provider_refund_id text, p_refund_id uuid, p_processed boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds%rowtype;
begin
  select * into v_refund from public.refunds
   where provider_refund_id = p_provider_refund_id or (p_refund_id is not null and id = p_refund_id)
   order by (provider_refund_id = p_provider_refund_id) desc nulls last
   limit 1 for update;
  if not found then
    -- pay: an extra payment's refund (its id is the extra payment's).
    update public.extra_payments
       set provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
           status = case when p_processed then 'processed' else 'failed' end,
           processed_at = case when p_processed then now() end,
           last_error = case when p_processed then null else coalesce(left(p_error, 1000), 'Refund failed at the gateway') end,
           updated_at = now()
     where (provider_refund_id = p_provider_refund_id or (p_refund_id is not null and id = p_refund_id))
       and status in ('pending', 'processing', 'submitted', 'failed');
    return;
  end if;
  if v_refund.status = 'processed' then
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
-- 2. H1 and M1: confirm_payment checks the gateway order and the amount (from 0065)
-- ---------------------------------------------------------------------------------------------
create or replace function public.confirm_payment(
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
  v_due bigint;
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

  -- pay (H1): a gateway order opened for another RATION order never pays this one.
  if p_provider_order_id is not null
     and exists (select 1 from public.payments where provider_order_id = p_provider_order_id and order_id <> p_order_id) then
    raise exception 'ORDER_MISMATCH' using errcode = 'P0001';
  end if;
  -- pay (M1): what is still due before this payment counts.
  v_due := public.order_amount_due(p_order_id);

  select * into v_payment from public.payments
   where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is null
     and status in ('created', 'authorized', 'failed')
   order by (provider_order_id is not distinct from p_provider_order_id) desc, created_at limit 1 for update;

  -- pay (M1): a payment that does not cover what is due (a late payment on an old, smaller checkout)
  -- places nothing. It is recorded on its own row, so the open checkout row stays for the next try,
  -- and goes back in full. (Without an amount, as the checkout return of Razorpay sends, the amount
  -- is the gateway order's own, which was opened for what was due.)
  if v_order.status = 'pending_payment' and p_amount is not null and p_amount < v_due then
    insert into public.payments (order_id, provider, provider_order_id, provider_payment_id, method, amount, status, raw)
    values (p_order_id, coalesce(p_provider, v_payment.provider, 'razorpay'), p_provider_order_id, p_provider_payment_id,
            coalesce(p_method, v_payment.method, case when v_order.payment_method in ('cod', 'ration_wallet') then 'upi' else v_order.payment_method end),
            p_amount, 'captured', p_raw)
    returning * into v_payment;
    if p_amount > 0 then
      perform public.queue_refund(v_payment.id, p_amount, 'Paid less than the amount due');
    end if;
    perform public.append_order_event(p_order_id, v_order.status, 'Payment less than the amount due; refund queued');
    perform core.pay_alert(jsonb_build_object('what', 'order_short', 'ref', v_order.order_number, 'order_id', p_order_id,
                                              'paid', p_amount, 'due', v_due, 'refund', p_amount, 'provider', v_payment.provider));
    return v_order.status;
  end if;

  if v_payment.id is not null then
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

-- ---------------------------------------------------------------------------------------------
-- 3. R2: a morning payment paid twice, or with another amount (from 0144)
-- ---------------------------------------------------------------------------------------------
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
-- 4. R17: dues paid twice, or beyond what was owed (from 0073)
-- ---------------------------------------------------------------------------------------------
create or replace function public.confirm_dues_payment(p_provider_order_id text, p_provider_payment_id text, p_amount bigint, p_raw jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  p public.customer_dues_payments%rowtype;
  v public.customer_dues%rowtype;
  v_amount bigint;
  v_before bigint;
  v_extra bigint := 0;
  v_ref text;
begin
  select * into p from public.customer_dues_payments where provider_order_id = p_provider_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v from public.customer_dues where id = p.dues_id for update;
  v_ref := v.order_number;
  if p.status = 'captured' then
    -- The same payment again (the checkout's check, the webhook): nothing new.
    if p.provider_payment_id is not distinct from p_provider_payment_id or p_provider_payment_id is null then
      return v.status;
    end if;
    -- pay (R17): a second payment on the same Cashfree order: all of it goes back.
    v_amount := coalesce(nullif(p_amount, 0), p.amount);
    perform core.extra_payment_record('dues', null, v.id, v.user_id, v_ref, 'cashfree', p_provider_order_id, p_provider_payment_id,
                                      v_amount, v_amount, 'Dues paid twice', 'dues_extra');
    return v.status;
  end if;
  v_before := (select coalesce(sum(amount), 0) from public.customer_dues_payments where dues_id = v.id and status = 'captured');
  update public.customer_dues_payments
     set status = 'captured', provider_payment_id = p_provider_payment_id, amount = coalesce(nullif(p_amount, 0), amount), raw = p_raw, updated_at = now()
   where id = p.id
  returning amount into v_amount;
  if v.status <> 'open' then
    -- pay (R17): the dues were settled already (paid, or waived): all of it goes back.
    v_extra := v_amount;
  elsif v_before + v_amount >= v.owed then
    v_extra := least(v_amount, v_before + v_amount - v.owed);
    perform core.settle_dues(v.id, 'paid', 'online', v.user_id, 'Paid online · ' || p_provider_payment_id);
  end if;
  if v_extra > 0 then
    perform core.extra_payment_record('dues', null, v.id, v.user_id, v_ref, 'cashfree', p_provider_order_id, p_provider_payment_id,
                                      v_amount, v_extra, case when v.status <> 'open' then 'Dues paid after they were settled' else 'Dues paid beyond what was owed' end,
                                      'dues_extra');
  end if;
  return (select status from public.customer_dues where id = v.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. M2: only the AI functions record AI work (from 0042)
-- ---------------------------------------------------------------------------------------------
-- The header "x-ration-service: ai" only narrows a request to the ai_service role, so anyone logged in
-- may send it; that alone must not let them write AI records (a made-up cost used up or undid a
-- feature's budget). A request through the API must also carry the AI functions' key: the SHA-256 of
-- the service key and ":ai-record" (aiRecordKey in _shared/serviceKey.ts), which only the edge functions and the database
-- (its vault, set at every start by set_notify_config) know. The database's own sessions (no API
-- request: the owner's psql, the tests) are not asked for it.
create or replace function core.ai_recorder_ok()
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_headers jsonb;
  v_key text;
  v_secret text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return false;
  end;
  -- Not an API request: PostgREST sets the method and the headers of every request it serves.
  if nullif(current_setting('request.method', true), '') is null
     and (v_headers is null or jsonb_typeof(v_headers) <> 'object' or v_headers = '{}'::jsonb) then
    return true;
  end if;
  v_key := v_headers ->> 'x-ration-ai-key';
  if v_key is null or to_regclass('vault.decrypted_secrets') is null then
    return false;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'ration_service_role_key';
  return v_secret is not null and v_key = encode(sha256(convert_to(v_secret || ':ai-record', 'UTF8')), 'hex');
end;
$$;
revoke execute on function core.ai_recorder_ok() from public, anon, authenticated, service_role;
-- (Called from ai_record_recommendation, which runs as its owner: ai_service gets nothing in core.)

create or replace function public.ai_record_recommendation(
  p_feature text, p_subject_type text, p_subject_id text, p_input_summary jsonb, p_output jsonb,
  p_model text, p_service_version text, p_status text default 'pending', p_error text default null,
  p_latency_ms integer default null, p_input_tokens integer default null, p_output_tokens integer default null, p_cost_usd numeric default null,
  p_provider text default null, p_attempts jsonb default '[]'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_mode text := (select mode from public.ai_features where key = p_feature);
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- pay (M2): only the AI functions record.
  if not core.ai_recorder_ok() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- pay (M2): a cost or a count no AI call can have (the functions work them out from the provider's answer).
  if p_cost_usd < 0 or p_cost_usd > 100 or p_input_tokens < 0 or p_output_tokens < 0 or p_latency_ms < 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_mode is null or v_mode = 'off' or (v_mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status, error,
                                         latency_ms, input_tokens, output_tokens, cost_usd, provider, attempts)
  values (p_feature, p_subject_type, p_subject_id, auth.uid(), p_input_summary, p_output, p_model, p_service_version,
          case when p_status = 'failed' then 'failed' else 'pending' end, left(p_error, 2000),
          p_latency_ms, p_input_tokens, p_output_tokens, p_cost_usd,
          case when p_provider in ('local', 'gemini', 'anthropic', 'rules') then p_provider end,
          case when jsonb_typeof(p_attempts) = 'array' then p_attempts else '[]'::jsonb end)
  returning id into v_id;
  return v_id;
end;
$$;
