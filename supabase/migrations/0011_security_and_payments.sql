-- Soft launch: security and money fixes.
--
--   1. Customers can only edit their own name, email and photo (not their wallet balance).
--   2. A store's selling price can never exceed the product's MRP.
--   3. Catalogue and settings writes are admin-only; store staff work through staff_* RPCs.
--   4. Orders only move forward, one step at a time for store staff.
--   5. Storage buckets for product and banner images.
--   6. Online refunds go through a durable queue (public.refunds) worked by the
--      payments-worker edge function, so a failed Razorpay call is retried, not lost.
--   7. confirm_payment refunds payments that arrive for a cancelled order and duplicate
--      payments for an order that is already paid.
--   8. Unpaid online orders expire; housekeeping jobs run on pg_cron where available.
--   9. place_order takes the total the customer saw and refuses a different one.
--
-- pg_cron, pg_net, Vault and the storage schema exist on Supabase but not in plain Postgres
-- (CI, the smoke test), so everything that needs them is guarded.

-- ---------------------------------------------------------------------------
-- 1. Profiles: column-level update rights
-- ---------------------------------------------------------------------------
drop policy "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from anon, authenticated;
grant update (full_name, email, avatar_url) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Store prices: positive and never above MRP
-- ---------------------------------------------------------------------------
alter table public.inventory add constraint inventory_price_override_positive check (price_override is null or price_override > 0);

create or replace function public.inventory_check_price()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.price_override is not null and new.price_override > (select mrp from public.products where id = new.product_id) then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger inventory_check_price before insert or update of price_override, product_id on public.inventory
  for each row execute function public.inventory_check_price();

-- When a product's MRP drops, store prices above the new MRP come down to it.
create or replace function public.products_clamp_store_prices()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.inventory set price_override = new.mrp where product_id = new.id and price_override > new.mrp;
  return null;
end;
$$;
create trigger products_clamp_store_prices after update of mrp on public.products
  for each row when (new.mrp < old.mrp) execute function public.products_clamp_store_prices();
revoke execute on function public.products_clamp_store_prices() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Admin-only catalogue and settings writes
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable as $$
  select public.current_role() = 'admin';
$$;

-- Store staff no longer write orders or stock directly: staff_advance_order, staff_cancel_order,
-- staff_assign_rider and staff_set_stock check what they may do.
drop policy "orders staff update" on public.orders;
drop policy "inventory staff write" on public.inventory;

drop policy "stores staff write" on public.stores;
drop policy "categories staff write" on public.categories;
drop policy "brands staff write" on public.brands;
drop policy "products staff write" on public.products;
drop policy "banners staff write" on public.banners;
drop policy "coupons staff write" on public.coupons;
drop policy "product_categories staff write" on public.product_categories;

create policy "stores admin write" on public.stores for all using (public.is_admin()) with check (public.is_admin());
create policy "categories admin write" on public.categories for all using (public.is_admin()) with check (public.is_admin());
create policy "brands admin write" on public.brands for all using (public.is_admin()) with check (public.is_admin());
create policy "products admin write" on public.products for all using (public.is_admin()) with check (public.is_admin());
create policy "banners admin write" on public.banners for all using (public.is_admin()) with check (public.is_admin());
create policy "coupons admin write" on public.coupons for all using (public.is_admin()) with check (public.is_admin());
create policy "product_categories admin write" on public.product_categories for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 4. Order progression: forward only
-- ---------------------------------------------------------------------------
create or replace function public.order_status_step(p_status public.order_status)
returns integer language sql immutable as $$
  select case p_status
    when 'placed' then 1 when 'accepted' then 2 when 'packing' then 3 when 'ready' then 4
    when 'picked_up' then 5 when 'out_for_delivery' then 6 when 'delivered' then 7
  end;
$$;

-- Moves an order forward (never back, never out of a final state), so stock is taken and
-- cash on delivery is captured exactly once.
create or replace function public.advance_order(p_order_id uuid, p_status public.order_status, p_actor uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if public.order_status_step(v_order.status) is null or public.order_status_step(p_status) is null
     or public.order_status_step(p_status) <= public.order_status_step(v_order.status)
     or v_order.status = 'delivered' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    update public.inventory i
       set quantity = greatest(0, i.quantity - oi.quantity), reserved = greatest(0, i.reserved - oi.quantity)
      from public.order_items oi
     where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;
    update public.payments set status = 'captured' where order_id = p_order_id and provider = 'cod';
    update public.orders set status = p_status, delivered_at = now() where id = p_order_id;
  else
    update public.orders set status = p_status where id = p_order_id;
  end if;
  perform public.append_order_event(p_order_id, p_status, p_note, p_actor);
end;
$$;

-- Store staff move an order one step at a time; admins may skip ahead (still forward only).
create or replace function public.staff_advance_order(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current public.order_status;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select status into v_current from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_admin() and public.order_status_step(p_status) is distinct from public.order_status_step(v_current) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Storage: public product and banner images, uploaded by admins
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; image buckets not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('product-images', 'product-images', true, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
    ('banners', 'banners', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
  on conflict (id) do update set public = true;
  execute $p$create policy "ration images public read" on storage.objects for select using (bucket_id in ('product-images', 'banners'))$p$;
  execute $p$create policy "ration images admin insert" on storage.objects for insert to authenticated with check (bucket_id in ('product-images', 'banners') and public.is_admin())$p$;
  execute $p$create policy "ration images admin update" on storage.objects for update to authenticated using (bucket_id in ('product-images', 'banners') and public.is_admin()) with check (bucket_id in ('product-images', 'banners') and public.is_admin())$p$;
  execute $p$create policy "ration images admin delete" on storage.objects for delete to authenticated using (bucket_id in ('product-images', 'banners') and public.is_admin())$p$;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Refund queue
--
-- status: pending (waiting for an attempt) -> processing (claimed by the worker)
--         -> submitted (Razorpay accepted it) -> processed (money sent), or failed.
-- ---------------------------------------------------------------------------
alter table public.refunds
  add column attempts integer not null default 0,
  add column last_error text,
  add column next_attempt_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add column processed_at timestamptz,
  add constraint refunds_status_check check (status in ('pending', 'processing', 'submitted', 'processed', 'failed')),
  add constraint refunds_amount_positive check (amount > 0);
create index refunds_due_idx on public.refunds (next_attempt_at) where status in ('pending', 'processing');
create index refunds_payment_idx on public.refunds (payment_id);
create trigger refunds_set_updated_at before update on public.refunds for each row execute function public.set_updated_at();

-- Queues a refund of a captured online payment. Never refunds more than was paid.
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
  if v_payment.provider <> 'razorpay' or v_payment.status not in ('captured', 'partially_refunded') or v_payment.provider_payment_id is null then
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

-- What is still refundable on a payment (captured amount less refunds that have not failed).
create or replace function public.refundable_amount(p_payment_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select p.amount - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = p.id and r.status <> 'failed'), 0)
  from public.payments p where p.id = p_payment_id;
$$;

-- Marks the payment refunded or partly refunded from its processed refunds.
create or replace function public.sync_payment_refund_status(p_payment_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.payments p
     set status = case when r.done >= p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end
    from (select coalesce(sum(amount), 0) as done from public.refunds where payment_id = p_payment_id and status = 'processed') r
   where p.id = p_payment_id and r.done > 0;
$$;

-- The worker claims due refunds. A refund stuck in processing for 10 minutes (worker died
-- mid-call) is claimed again; Razorpay's receipt and our notes let the webhook match it.
create or replace function public.claim_due_refunds(p_limit integer default 10)
returns table (refund_id uuid, payment_id uuid, provider_payment_id text, amount bigint, order_id uuid, attempts integer)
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
  select c.id, c.payment_id, p.provider_payment_id, c.amount, p.order_id, c.attempts
    from claimed c join public.payments p on p.id = c.payment_id;
end;
$$;

-- Records the result of one Razorpay refund call. On error the refund is retried with
-- backoff (1, 2, 4, 8, 16 minutes) and marked failed after 6 attempts.
create or replace function public.record_refund_attempt(p_refund_id uuid, p_provider_refund_id text, p_provider_status text, p_error text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds%rowtype;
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
       set status = case when v_refund.attempts >= 6 then 'failed' else 'pending' end,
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

-- Webhook: refund.processed / refund.failed. Matched by Razorpay's refund id, or by our refund
-- id (sent as the receipt and in notes) when the worker never saw Razorpay's reply.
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
  if not found or v_refund.status = 'processed' then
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

-- Wakes the payments-worker edge function (Vault settings from set_notify_config, migration 0008).
create or replace function public.kick_payments_worker()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/payments-worker',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 30000
  );
end;
$$;

create or replace function public.refunds_kick_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.kick_payments_worker();
  return null;
end;
$$;
create trigger refunds_kick after insert on public.refunds
  for each statement execute function public.refunds_kick_trigger();

-- Cancellation: releases stock, reverses coupon use, refunds wallet payments at once and
-- queues refunds for every captured online payment on the order.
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
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.status not in ('pending_payment', 'placed', 'accepted') then
    raise exception 'ORDER_ALREADY_PACKED' using errcode = 'P0001';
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
    elsif v_payment.provider = 'razorpay' and v_payment.provider_payment_id is not null then
      v_amount := public.refundable_amount(v_payment.id);
      if v_amount > 0 then
        perform public.queue_refund(v_payment.id, v_amount, coalesce(p_reason, 'Order cancelled'));
        v_refund_online := v_refund_online + v_amount;
      end if;
    end if;
  end loop;
  -- An unpaid online order: its open payment attempt will never complete now.
  update public.payments set status = 'failed' where order_id = p_order_id and provider = 'razorpay' and status = 'created';

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_order_id;
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Payment confirmation
--
-- Idempotent on the Razorpay payment id. The first captured payment of an unpaid order
-- places it. A payment for an order that is already paid (customer paid twice) or that was
-- cancelled (payment arrived after expiry) is recorded and refunded in full.
-- ---------------------------------------------------------------------------
drop function public.confirm_payment(uuid, text, text, public.payment_method, jsonb);
create function public.confirm_payment(
  p_order_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_method public.payment_method default null,
  p_raw jsonb default null,
  p_amount bigint default null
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
  if p_provider_payment_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.payments where provider_payment_id = p_provider_payment_id) then
    return v_order.status; -- already recorded (the app and the webhook both report each payment)
  end if;

  select * into v_payment from public.payments
   where order_id = p_order_id and provider = 'razorpay' and provider_payment_id is null
     and status in ('created', 'authorized', 'failed')
   order by created_at limit 1 for update;

  if found and v_order.status = 'pending_payment' then
    update public.payments
       set provider_order_id = coalesce(provider_order_id, p_provider_order_id),
           provider_payment_id = p_provider_payment_id,
           method = coalesce(p_method, method),
           amount = coalesce(p_amount, amount),
           status = 'captured',
           raw = coalesce(p_raw, raw)
     where id = v_payment.id;
    update public.orders set status = 'placed' where id = p_order_id;
    perform public.append_order_event(p_order_id, 'placed', 'Payment received');
    return 'placed';
  end if;

  if found then
    update public.payments
       set provider_order_id = coalesce(provider_order_id, p_provider_order_id),
           provider_payment_id = p_provider_payment_id,
           method = coalesce(p_method, method),
           amount = coalesce(p_amount, amount),
           status = 'captured',
           raw = coalesce(p_raw, raw)
     where id = v_payment.id
    returning * into v_payment;
  else
    insert into public.payments (order_id, provider, provider_order_id, provider_payment_id, method, amount, status, raw)
    values (p_order_id, 'razorpay', p_provider_order_id, p_provider_payment_id,
            coalesce(p_method, case when v_order.payment_method in ('cod', 'ration_wallet') then 'upi' else v_order.payment_method end),
            coalesce(p_amount, v_order.total), 'captured', p_raw)
    returning * into v_payment;
  end if;

  if v_order.status = 'pending_payment' then
    update public.orders set status = 'placed' where id = p_order_id;
    perform public.append_order_event(p_order_id, 'placed', 'Payment received');
    return 'placed';
  end if;

  perform public.queue_refund(v_payment.id, v_payment.amount,
    case when v_order.status in ('cancelled', 'refunded') then 'Payment received after the order was cancelled' else 'Duplicate payment' end);
  perform public.append_order_event(p_order_id, v_order.status,
    case when v_order.status in ('cancelled', 'refunded') then 'Late payment received; refund queued' else 'Duplicate payment received; refund queued' end);
  return v_order.status;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Unpaid orders and housekeeping
-- ---------------------------------------------------------------------------
-- Online orders still unpaid after p_minutes. The worker asks Razorpay about each one before
-- expiring it, so a payment whose webhook was lost still places the order.
create or replace function public.stale_unpaid_orders(p_minutes integer default 30, p_limit integer default 20)
returns table (order_id uuid, provider_order_id text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, (select p.provider_order_id from public.payments p where p.order_id = o.id and p.provider = 'razorpay' and p.provider_order_id is not null order by p.created_at limit 1), o.created_at
    from public.orders o
   where o.status = 'pending_payment' and o.created_at < now() - make_interval(mins => p_minutes)
   order by o.created_at
   limit p_limit;
$$;

-- Cancels one unpaid order (no-op once it is paid or already closed).
create or replace function public.expire_unpaid_order(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.orders where id = p_order_id and status = 'pending_payment') then
    return false;
  end if;
  perform public.cancel_order(p_order_id, null, 'Payment not completed', false);
  return true;
end;
$$;

-- Database-only fallback: orders with no Razorpay order at all (it was never created), or
-- anything unpaid for a day, are expired without asking Razorpay.
create or replace function public.expire_unpaid_orders(p_minutes integer default 30)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select o.id from public.orders o
     where o.status = 'pending_payment'
       and ((o.created_at < now() - make_interval(mins => p_minutes)
             and not exists (select 1 from public.payments p where p.order_id = o.id and p.provider_order_id is not null))
            or o.created_at < now() - interval '24 hours')
  loop
    if public.expire_unpaid_order(v_id) then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

create or replace function public.purge_housekeeping()
returns void language sql security definer set search_path = public as $$
  delete from public.idempotency_keys where created_at < now() - interval '2 days';
  delete from public.webhook_events where received_at < now() - interval '30 days';
$$;

do $$
begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron not available (%); schedule payments-worker and expire_unpaid_orders another way', sqlerrm;
end $$;

do $$
begin
  if to_regnamespace('cron') is null then
    return;
  end if;
  perform cron.schedule('ration-payments-worker', '*/5 * * * *', 'select public.kick_payments_worker()');
  perform cron.schedule('ration-expire-unpaid', '*/10 * * * *', 'select public.expire_unpaid_orders(30)');
  perform cron.schedule('ration-housekeeping', '17 3 * * *', 'select public.purge_housekeeping()');
end $$;

-- ---------------------------------------------------------------------------
-- 9. place_order: refuses a total different from the one the customer confirmed
-- (body as in 0003, plus p_expected_total)
-- ---------------------------------------------------------------------------
drop function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text);
create function public.place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_coupon_code text default null,
  p_tip bigint default 0,
  p_customer_note text default null,
  p_expected_total bigint default null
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
  v_handling bigint := 500;
  v_discount bigint := 0;
  v_free_delivery boolean := false;
  v_tip bigint := greatest(0, least(coalesce(p_tip, 0), 10000));
  v_total bigint;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_redeemed integer;
begin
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

  if public.find_serving_store(v_address.lat, v_address.lng) is distinct from v_store then
    -- the address must be served by the requested store
    if (select id from public.find_serving_store(v_address.lat, v_address.lng)) is distinct from p_store_id then
      raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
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

  -- Fees
  v_base_delivery := case when v_subtotal >= v_store.free_delivery_above then 0 else v_store.delivery_fee end;
  v_small_order := case when v_subtotal < v_store.min_order_amount then 2000 else 0 end;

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
  v_total := greatest(0, v_subtotal - (case when v_free_delivery then 0 else v_discount end)) + v_delivery + v_small_order + v_handling + v_tip;

  -- The customer confirmed a total; if prices, fees or the coupon changed since, show them the new one.
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;

  insert into public.orders (
    user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee,
    handling_fee, tip, total, coupon_code, promised_at, customer_note
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when p_payment_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    p_payment_method, v_subtotal, v_discount, v_delivery, v_handling + v_small_order, v_tip, v_total,
    case when v_coupon.id is not null then v_coupon.code else null end,
    now() + make_interval(mins => v_store.promised_minutes), p_customer_note
  ) returning id into v_order_id;

  insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
  select v_order_id, (l->>'product_id')::uuid, l->>'name', l->>'unit_label', l->>'image_url',
         (l->>'quantity')::int, (l->>'unit_price')::bigint, (l->>'mrp')::bigint, (l->>'line_total')::bigint
  from jsonb_array_elements(v_lines) l;

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, p_user_id, v_order_id);
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

  if p_payment_method = 'ration_wallet' then
    update public.profiles set wallet_balance = wallet_balance - v_total where id = p_user_id and wallet_balance >= v_total;
    if not found then
      raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
    end if;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_total, 'order_debit', v_order_id, 'Order payment');
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_total, 'captured');
  elsif p_payment_method = 'cod' then
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'cod', 'cod', v_total, 'created');
  else
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'razorpay', p_payment_method, v_total, 'created');
  end if;

  perform public.append_order_event(v_order_id, (select status from public.orders where id = v_order_id), 'Order created', p_user_id);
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
    'handling_fee', v_handling + v_small_order,
    'tip', v_tip
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- The CSV import edits the shared catalogue, so it is admin-only too (body as in 0010).
-- ---------------------------------------------------------------------------
create or replace function public.staff_import_products(p_rows jsonb, p_store_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_row integer;
  v_cat_ids uuid[];
  v_missing text;
  v_brand_id uuid;
  v_brand text;
  v_product_id uuid;
  v_inserted boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_brands integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_slug text;
  v_base text;
  i integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'BATCH_TOO_LARGE' using errcode = 'P0001';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce((r->>'row')::integer, 0);
    begin
      if coalesce(trim(r->>'name'), '') = '' or coalesce(trim(r->>'unit_label'), '') = '' or coalesce(trim(r->>'slug'), '') = '' then
        raise exception 'name, unit_label and slug are required';
      end if;
      if (r->>'price')::bigint <= 0 or (r->>'price')::bigint > (r->>'mrp')::bigint then
        raise exception 'price must be positive and not above MRP';
      end if;

      select array_agg(c.id order by s.ord), string_agg(case when c.id is null then s.slug end, ', ')
        into v_cat_ids, v_missing
      from jsonb_array_elements_text(coalesce(r->'subcategories', '[]'::jsonb)) with ordinality as s(slug, ord)
      left join public.categories c on c.slug = s.slug;
      if v_missing is not null then
        raise exception 'unknown subcategory: %', v_missing;
      end if;
      if v_cat_ids is null or array_length(v_cat_ids, 1) is null then
        raise exception 'at least one subcategory is required';
      end if;

      v_brand := nullif(trim(r->>'brand'), '');
      v_brand_id := null;
      if v_brand is not null then
        select id into v_brand_id from public.brands where lower(name) = lower(v_brand);
        if v_brand_id is null then
          v_base := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
          v_slug := coalesce(nullif(v_base, ''), 'brand');
          i := 2;
          while exists (select 1 from public.brands where slug = v_slug) loop
            v_slug := v_base || '-' || i;
            i := i + 1;
          end loop;
          insert into public.brands (name, slug) values (v_brand, v_slug) returning id into v_brand_id;
          v_brands := v_brands + 1;
        end if;
      end if;

      insert into public.products as p (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, orderable, image_credit)
      values (
        v_cat_ids[1], v_brand_id, trim(r->>'name'), trim(r->>'slug'), nullif(trim(r->>'description'), ''), trim(r->>'unit_label'),
        (r->>'mrp')::bigint, (r->>'price')::bigint, coalesce((r->>'tax_rate')::numeric, 0),
        case when nullif(trim(r->>'image_url'), '') is null then '{}'::text[] else array[trim(r->>'image_url')] end,
        coalesce(array(select jsonb_array_elements_text(r->'tags')), '{}'::text[]),
        (r->>'is_veg')::boolean, coalesce((r->>'is_active')::boolean, true), coalesce((r->>'orderable')::boolean, true),
        nullif(trim(r->>'image_credit'), '')
      )
      on conflict (slug) do update set
        category_id = excluded.category_id, brand_id = excluded.brand_id, name = excluded.name, description = excluded.description,
        unit_label = excluded.unit_label, mrp = excluded.mrp, price = excluded.price, tax_rate = excluded.tax_rate,
        images = case when excluded.images = '{}'::text[] then p.images else excluded.images end,
        image_credit = case when excluded.images = '{}'::text[] then p.image_credit else excluded.image_credit end,
        tags = excluded.tags, is_veg = excluded.is_veg, is_active = excluded.is_active, orderable = excluded.orderable, updated_at = now()
      returning id, (xmax = 0) into v_product_id, v_inserted;

      delete from public.product_categories where product_id = v_product_id and not (category_id = any (v_cat_ids));
      insert into public.product_categories (product_id, category_id, sort_order)
      select v_product_id, c, coalesce((select max(sort_order) from public.product_categories where category_id = c), 0) + 1
      from unnest(v_cat_ids) as c
      on conflict do nothing;

      if p_store_id is not null and r ? 'stock' and jsonb_typeof(r->'stock') = 'number' then
        if (r->>'stock')::integer < 0 then raise exception 'stock cannot be negative'; end if;
        insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_product_id, (r->>'stock')::integer)
        on conflict (store_id, product_id) do update set quantity = excluded.quantity, updated_at = now();
      end if;

      if v_inserted then v_created := v_created + 1; else v_updated := v_updated + 1; end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', v_row, 'message', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'brands_created', v_brands, 'errors', v_errors);
end;
$$;

-- ---------------------------------------------------------------------------
-- Only the service role (edge functions, pg_cron) may call these.
-- ---------------------------------------------------------------------------
revoke execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint) from public, anon, authenticated;
revoke execute on function public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint) from public, anon, authenticated;
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.advance_order(uuid, public.order_status, uuid, text) from public, anon, authenticated;
revoke execute on function public.queue_refund(uuid, bigint, text) from public, anon, authenticated;
revoke execute on function public.refundable_amount(uuid) from public, anon, authenticated;
revoke execute on function public.sync_payment_refund_status(uuid) from public, anon, authenticated;
revoke execute on function public.claim_due_refunds(integer) from public, anon, authenticated;
revoke execute on function public.record_refund_attempt(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.record_refund_event(text, uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.kick_payments_worker() from public, anon, authenticated;
revoke execute on function public.refunds_kick_trigger() from public, anon, authenticated;
revoke execute on function public.stale_unpaid_orders(integer, integer) from public, anon, authenticated;
revoke execute on function public.expire_unpaid_order(uuid) from public, anon, authenticated;
revoke execute on function public.expire_unpaid_orders(integer) from public, anon, authenticated;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;
