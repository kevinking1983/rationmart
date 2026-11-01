-- 0054: the shopping assistant serves every common customer need, and "once ordered is ordered".
--
-- 1. Once ordered is ordered (owner decision). A customer, B2B buyers included, can no longer
--    cancel an order they placed: cancel_order refuses customer requests with
--    ORDER_CANNOT_BE_CANCELLED. The one exception is an order whose online payment never
--    completed (still pending_payment at checkout, nothing captured): the app closes it when the
--    payment sheet is cancelled or fails, as before. A B2B order waiting for payment after the shop
--    confirmed it is not closed by the buyer; its payment deadline (a fixed rule) handles it.
--    Support's plain "cancel before delivery" (support_cancel_order) is removed: from a ticket, an
--    order is cancelled only through the failed-delivery request of 0052, which an admin approves.
--    These stay, unchanged: the fixed deadlines (unpaid orders, a B2B shop that does not confirm in
--    time, changes not accepted in time), a B2B shop declining an order it has not confirmed, a
--    customer declining a shop's changes or photo bill (respond_to_proposal: the order they placed
--    was changed by the shop), and the admin and store tools (staff_cancel_order, admin orders).
-- 2. "Tell me when it is back": a customer asks, in the assistant or on an out-of-stock product, to
--    be told when an item is back at their location. Saved only when the customer confirms (their
--    consent), listed and removable in What RATION remembers, deleted by "Forget all my
--    preferences". When the item's free stock comes back, a push is sent once (through notify-order,
--    when notifications are set up) and the app shows it.
-- 3. Rating a delivered order (1 to 5, with an optional note), by the customer, from the order page
--    or the assistant (confirmed first). Support and admins can read the ratings.
--
-- The assistant's new intents add no AI feature: they run under voice_order (Off by default). The
-- AI only classifies what was said and extracts words; everything shown comes from these and the
-- existing customer functions, read with the customer's own session, never sent to the AI.
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. Once ordered is ordered
-- ---------------------------------------------------------------------------------------------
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
  update public.photo_requests set status = 'declined' where order_id = p_order_id and status = 'billed';
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online);
end;
$$;
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, uuid, text, boolean) to service_role;

-- Support no longer cancels an order from a ticket; a failed delivery goes through
-- support_request_failed_delivery (0052) and an admin's approval.
drop function if exists public.support_cancel_order(uuid, text);

-- ---------------------------------------------------------------------------------------------
-- 2. "Tell me when it is back"
-- ---------------------------------------------------------------------------------------------
create table public.stock_alerts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- When its stock came back (and the customer was told, once).
  back_at timestamptz,
  primary key (user_id, store_id, product_id)
);
create index stock_alerts_waiting_idx on public.stock_alerts (store_id, product_id) where back_at is null;
alter table public.stock_alerts enable row level security;
create policy "stock_alerts own read" on public.stock_alerts for select using (user_id = auth.uid());
revoke all on table public.stock_alerts from public, anon, authenticated, service_role;
grant select on table public.stock_alerts to authenticated;
grant all on table public.stock_alerts to service_role;

-- Saved or removed only by the customer (their "yes" in the assistant, or the button on the product).
create or replace function public.customer_stock_alert(p_store_id uuid, p_product_id uuid, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null or p_product_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_on, true) then
    delete from public.stock_alerts where user_id = v_uid and store_id = p_store_id and product_id = p_product_id;
    return;
  end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active)
     or not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p_product_id and public.available(i) > 0) then
    raise exception 'IN_STOCK' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stock_alerts where user_id = v_uid) >= 30
     and not exists (select 1 from public.stock_alerts where user_id = v_uid and store_id = p_store_id and product_id = p_product_id) then
    raise exception 'ALERT_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.stock_alerts (user_id, store_id, product_id) values (v_uid, p_store_id, p_product_id)
  on conflict (user_id, store_id, product_id) do update set created_at = now(), back_at = null;
end;
$$;
revoke execute on function public.customer_stock_alert(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.customer_stock_alert(uuid, uuid, boolean) to authenticated;

-- The customer's alerts, with whether each item can be ordered now.
create or replace function public.customer_stock_alerts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'store_id', a.store_id, 'store_name', s.name, 'product_id', a.product_id, 'name', p.name, 'unit_label', p.unit_label,
             'created_at', a.created_at, 'back_at', a.back_at,
             'back', coalesce((select public.available(i) > 0 from public.inventory i where i.store_id = a.store_id and i.product_id = a.product_id), false))
           order by a.back_at desc nulls last, p.name)
      from public.stock_alerts a join public.products p on p.id = a.product_id join public.stores s on s.id = a.store_id
     where a.user_id = v_uid), '[]'::jsonb);
end;
$$;
revoke execute on function public.customer_stock_alerts() from public, anon, service_role;
grant execute on function public.customer_stock_alerts() to authenticated;

-- When an item's free stock comes back at a location: mark the alerts and send one push each.
create or replace function public.stock_alerts_back()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
  v_user uuid;
  v_name text := (select name from public.products where id = new.product_id);
begin
  if public.available(new) <= 0 or public.available(old) > 0 then
    return null;
  end if;
  if not exists (select 1 from public.stock_alerts where store_id = new.store_id and product_id = new.product_id and back_at is null) then
    return null;
  end if;
  if to_regclass('vault.decrypted_secrets') is not null and to_regnamespace('net') is not null then
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  end if;
  for v_user in
    update public.stock_alerts set back_at = now()
     where store_id = new.store_id and product_id = new.product_id and back_at is null
    returning user_id
  loop
    if v_url is not null and v_key is not null then
      perform net.http_post(
        url := v_url || '/notify-order',
        body := jsonb_build_object('type', 'BACK_IN_STOCK', 'table', 'stock_alerts',
                                   'record', jsonb_build_object('user_id', v_user, 'product_id', new.product_id, 'store_id', new.store_id, 'name', v_name)),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        timeout_milliseconds := 5000
      );
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.stock_alerts_back() from public, anon, authenticated;
create trigger stock_alerts_back after update of quantity, reserved, listed on public.inventory
  for each row execute function public.stock_alerts_back();

-- ---------------------------------------------------------------------------------------------
-- 3. Rating a delivered order
-- ---------------------------------------------------------------------------------------------
create table public.order_ratings (
  order_id uuid primary key references public.orders (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.order_ratings enable row level security;
create policy "order_ratings own or support read" on public.order_ratings for select using (user_id = auth.uid() or public.is_support());
revoke all on table public.order_ratings from public, anon, authenticated, service_role;
grant select on table public.order_ratings to authenticated;
grant all on table public.order_ratings to service_role;

-- The customer's own delivered order, within 14 days of delivery; rating again changes it.
create or replace function public.customer_rate_order(p_order_id uuid, p_rating integer, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.user_id <> v_uid then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_order.status <> 'delivered' or v_order.delivered_at is null then
    raise exception 'ORDER_NOT_DELIVERED' using errcode = 'P0001';
  end if;
  if v_order.delivered_at < now() - interval '14 days' then
    raise exception 'RATING_CLOSED' using errcode = 'P0001';
  end if;
  insert into public.order_ratings (order_id, user_id, rating, note) values (p_order_id, v_uid, p_rating, nullif(left(trim(coalesce(p_note, '')), 500), ''))
  on conflict (order_id) do update set rating = excluded.rating, note = excluded.note, updated_at = now();
end;
$$;
revoke execute on function public.customer_rate_order(uuid, integer, text) from public, anon, service_role;
grant execute on function public.customer_rate_order(uuid, integer, text) to authenticated;

create or replace function public.customer_order_rating(p_order_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select r.rating from public.order_ratings r where r.order_id = p_order_id and r.user_id = auth.uid();
$$;
revoke execute on function public.customer_order_rating(uuid) from public, anon, service_role;
grant execute on function public.customer_order_rating(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. What RATION remembers lists the stock alerts; forgetting preferences deletes them
-- ---------------------------------------------------------------------------------------------
create or replace function public.customer_memory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'preferences', (select to_jsonb(p) - 'user_id' from public.customer_preferences p where p.user_id = v_uid),
    'never_substitute', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', pr.name, 'unit_label', pr.unit_label) order by pr.name)
                                    from public.customer_product_prefs c join public.products pr on pr.id = c.product_id where c.user_id = v_uid and c.never_substitute), '[]'::jsonb),
    'pairings', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', a.name, 'unit_label', a.unit_label,
                                                              'suggest_id', c.suggest_id, 'suggest_name', b.name, 'suggest_unit_label', b.unit_label)
                                           order by a.name, b.name)
                            from public.customer_pairings c join public.products a on a.id = c.product_id join public.products b on b.id = c.suggest_id
                           where c.user_id = v_uid), '[]'::jsonb),
    'stock_alerts', public.customer_stock_alerts(),
    'history', jsonb_build_object(
      'searches', (select count(*) from public.analytics_events where user_id = v_uid and event = 'search'),
      'views', (select count(*) from public.analytics_events where user_id = v_uid and event = 'product_view'),
      'cart_changes', (select count(*) from public.analytics_events where user_id = v_uid and event in ('add_to_cart', 'remove_from_cart')),
      'recent_searches', coalesce((select jsonb_agg(q) from (select query as q from public.analytics_events
                                     where user_id = v_uid and event = 'search' and query is not null group by query order by max(created_at) desc limit 10) x), '[]'::jsonb),
      'since', (select min(created_at) from public.analytics_events where user_id = v_uid))
  );
end;
$$;

create or replace function public.customer_forget_preferences()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.customer_preferences where user_id = auth.uid();
  delete from public.customer_product_prefs where user_id = auth.uid();
  delete from public.customer_pairings where user_id = auth.uid();
  delete from public.stock_alerts where user_id = auth.uid();
end;
$$;
