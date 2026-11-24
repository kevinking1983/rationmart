-- 0089: the RATION wallet plus UPI, card, netbanking or cash (audit 149/150, decided 23 Nov 2026).
--
-- * Checkout: the wallet pays what it can and the rest is paid by the chosen method: online
--   (Cashfree, Razorpay as the backup) or cash on delivery. place_order takes p_use_wallet: the
--   wallet part is taken at once (a 'wallet' payment, captured, and an 'order_debit' line); the
--   rest is the order's open payment (online: 'created' until paid; cash: the rider collects it).
--   A wallet that covers the whole total makes it a plain wallet order, as before. The Console's
--   payment options (0087) still decide which methods the rest may use (checked by place-order).
-- * The open payment is always what is left to pay: a trigger keeps a 'created' payment (cash on
--   delivery, an online payment not made yet) at the total less what was paid up front, however
--   the total changes (short picks, replacements, edits). So the rider collects only the rest, the
--   gateway's order is opened for only the rest, and rider cash, rider_cash_today, the summary and
--   the door code's cash threshold (0073) all use it.
-- * Online payment not completed (failed, cancelled at checkout, never paid): the order closes
--   through cancel_order as before, which gives the wallet part back at once; the customer may now
--   close such an order although its wallet part is captured. Nothing of the wallet is lost.
-- * Money back on a split order goes to the wallet and the online payment in proportion to how it
--   was paid (core.refund_split): short picks and cheaper replacements (refund_order_difference,
--   0070), a help request refunded "to the original payment" (pay_support_refund, 0070). The
--   customer's choice of wallet refunds (customer_preferences.refund_to) still sends the online
--   share to the wallet. Cancellation gives every part back in full, less what already went back.
-- * payments.back_to_wallet: the part of a payment already given back through the RATION wallet
--   (a wallet part's refunds; an online part refunded to the wallet). It keeps later refunds and a
--   cancellation from giving the same money back twice (0070 counted wallet refunds per order and
--   a cancellation after a short pick refunded the full payment again).
-- * orders.wallet_paid: what the RATION wallet pays of the order now (less what went back), kept by
--   a trigger; the apps show "₹X from your wallet" and what is still to pay from it.
-- * The bill (0077/0083 order_bill) and the CA's books (0075) already list every payment row, so a
--   split shows there as two payments; supabase/tests/wallet-split.sql checks they agree.
--
-- Replaced: place_order (0051; new parameter p_use_wallet, so dropped and created again),
-- cancel_order (0086), refund_order_difference and pay_support_refund (0070),
-- core.door_code_required (0073), rider_cash_today (0058), rider_summary (0085).
-- Altered: payments (back_to_wallet), orders (wallet_paid). New triggers on payments:
-- payments_open_part (before insert or update of amount, status) and payments_wallet_paid (after).
-- Fixed rules, nothing here is AI.

-- ---------------------------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------------------------
alter table public.payments add column back_to_wallet bigint not null default 0 check (back_to_wallet >= 0);
comment on column public.payments.back_to_wallet is
  'Paise of this payment already given back through the RATION wallet (0089): refunds of a wallet part, or of an online part refunded to the wallet.';
alter table public.orders add column wallet_paid bigint not null default 0 check (wallet_paid >= 0);
comment on column public.orders.wallet_paid is
  'Paise the RATION wallet pays of this order now, less what went back to the wallet (0089; kept by payments_wallet_paid).';

-- ---------------------------------------------------------------------------------------------
-- 2. What each payment still stands for
-- ---------------------------------------------------------------------------------------------
-- A paid part of an order that money can still go back to: a wallet part (less what went back),
-- or an online payment the gateway took (less its refunds and what went back to the wallet).
create or replace function core.payment_left(p public.payments)
returns bigint language sql stable security definer set search_path = public as $$
  select case when p.status not in ('captured', 'partially_refunded') then 0
              when p.provider = 'wallet' then greatest(p.amount - p.back_to_wallet, 0)
              when public.is_gateway(p.provider) and p.provider_payment_id is not null
                then greatest(public.refundable_amount(p.id) - p.back_to_wallet, 0)
              else 0 end::bigint;
$$;

-- Paid up front and still standing: every part above.
create or replace function core.order_prepaid(p_order_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(core.payment_left(p)), 0)::bigint from public.payments p where p.order_id = p_order_id;
$$;

-- The wallet's part only.
create or replace function core.order_wallet_left(p_order_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(core.payment_left(p)), 0)::bigint from public.payments p where p.order_id = p_order_id and p.provider = 'wallet';
$$;
revoke execute on function core.payment_left(public.payments), core.order_prepaid(uuid), core.order_wallet_left(uuid) from public;

-- What is still to pay on an order (online, or at the door): the total less what was paid up
-- front. pay-order opens the gateway's order for this amount.
create or replace function public.order_amount_due(p_order_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select greatest(o.total - core.order_prepaid(o.id), 0)::bigint from public.orders o where o.id = p_order_id;
$$;
revoke execute on function public.order_amount_due(uuid) from public, anon, authenticated;
grant execute on function public.order_amount_due(uuid) to service_role;

-- How a refund of p_amount is shared between the paid parts of an order: in proportion to what
-- each part paid (the wallet's share rounded down, the online payment takes the paisa left), each
-- share no more than its part has left; what one part cannot take goes to the others.
create or replace function core.refund_split(p_order_id uuid, p_amount bigint)
returns table (payment_id uuid, provider text, share bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_prov text[];
  v_amt bigint[];
  v_left bigint[];
  v_share bigint[] := '{}';
  v_n integer;
  v_base bigint;
  v_given bigint := 0;
  v_over bigint := 0;
  v_take bigint;
  i integer;
begin
  if p_amount is null or p_amount <= 0 then
    return;
  end if;
  select array_agg(x.id order by x.wallet desc, x.created_at, x.id), array_agg(x.provider order by x.wallet desc, x.created_at, x.id),
         array_agg(x.amount order by x.wallet desc, x.created_at, x.id), array_agg(x.left_ order by x.wallet desc, x.created_at, x.id)
    into v_ids, v_prov, v_amt, v_left
    from (select p.id, p.provider, p.amount, p.created_at, p.provider = 'wallet' as wallet, core.payment_left(p) as left_
            from public.payments p where p.order_id = p_order_id) x
   where x.left_ > 0;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n = 0 then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
  select sum(a) into v_base from unnest(v_amt) a;
  for i in 1 .. v_n loop
    v_share[i] := case when i < v_n then floor(p_amount::numeric * v_amt[i] / greatest(v_base, 1))::bigint else p_amount - v_given end;
    v_given := v_given + v_share[i];
    if v_share[i] > v_left[i] then
      v_over := v_over + v_share[i] - v_left[i];
      v_share[i] := v_left[i];
    end if;
  end loop;
  for i in 1 .. v_n loop
    exit when v_over <= 0;
    v_take := least(v_left[i] - v_share[i], v_over);
    v_share[i] := v_share[i] + v_take;
    v_over := v_over - v_take;
  end loop;
  if v_over > 0 then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
  return query select v_ids[k], v_prov[k], v_share[k] from generate_subscripts(v_ids, 1) k where v_share[k] > 0 order by k;
end;
$$;
revoke execute on function core.refund_split(uuid, bigint) from public;

-- Money of a paid part that went back through the wallet: a wallet part is then partly or fully
-- refunded; an online part keeps its status (its gateway refunds set it, 0011).
create or replace function core.mark_back_to_wallet(p_payment_id uuid, p_amount bigint)
returns void language sql security definer set search_path = public as $$
  update public.payments
     set back_to_wallet = back_to_wallet + p_amount,
         status = case when provider <> 'wallet' then status
                       when back_to_wallet + p_amount >= amount then 'refunded'::public.payment_status
                       else 'partially_refunded'::public.payment_status end
   where id = p_payment_id;
$$;
revoke execute on function core.mark_back_to_wallet(uuid, bigint) from public;

-- ---------------------------------------------------------------------------------------------
-- 3. The open payment is what is left to pay; the order knows its wallet part
-- ---------------------------------------------------------------------------------------------
-- Every function that sets an open payment to the order's total (0030 edits, 0034, 0038, 0049,
-- 0070 order_totals_follow_lines) then sets it to the total less what was paid up front.
create or replace function public.payments_open_part()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_prepaid bigint;
  v_total bigint;
begin
  if new.status <> 'created' or new.provider = 'wallet' then
    return new;
  end if;
  select coalesce(sum(core.payment_left(p)), 0) into v_prepaid from public.payments p where p.order_id = new.order_id and p.id <> new.id;
  if v_prepaid > 0 then
    select total into v_total from public.orders where id = new.order_id;
    new.amount := greatest(0, least(new.amount, v_total - v_prepaid));
  end if;
  return new;
end;
$$;
revoke execute on function public.payments_open_part() from public, anon, authenticated, service_role;
create trigger payments_open_part before insert or update of amount, status on public.payments
  for each row execute function public.payments_open_part();

create or replace function public.payments_wallet_paid()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v bigint := core.order_wallet_left(new.order_id);
begin
  update public.orders set wallet_paid = v where id = new.order_id and wallet_paid is distinct from v;
  return null;
end;
$$;
revoke execute on function public.payments_wallet_paid() from public, anon, authenticated, service_role;
create trigger payments_wallet_paid after insert or update of amount, status, back_to_wallet on public.payments
  for each row when (new.provider = 'wallet') execute function public.payments_wallet_paid();

-- Orders from before: wallet money already given back for a short pick or a cheaper replacement
-- (0070 order_adjustments) belongs to the order's wallet part, else to its online payment.
update public.payments p set back_to_wallet = least(p.amount, a.s)
  from (select order_id, sum(amount) as s from public.order_adjustments where destination = 'wallet' group by order_id) a
 where p.order_id = a.order_id
   and p.id = (select q.id from public.payments q
                where q.order_id = a.order_id and q.status in ('captured', 'partially_refunded')
                  and (q.provider = 'wallet' or (public.is_gateway(q.provider) and q.provider_payment_id is not null))
                order by (q.provider = 'wallet') desc, q.created_at limit 1);
update public.orders o set wallet_paid = x.v
  from (select order_id, core.order_wallet_left(order_id) as v from public.payments where provider = 'wallet' group by order_id) x
 where o.id = x.order_id and x.v > 0;

-- ---------------------------------------------------------------------------------------------
-- 4. Placing an order (as 0051), with the wallet paying what it can
-- ---------------------------------------------------------------------------------------------
drop function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz);
create function public.place_order(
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
  p_use_wallet boolean default false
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
  if (select id from public.find_serving_location(v_store.kind, v_address.lat, v_address.lng)) is distinct from p_store_id then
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
    handling_fee, tip, total, coupon_code, promised_at, customer_note, slot_start, slot_end
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when v_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    v_method, v_subtotal, v_discount, v_delivery, v_handling + v_small_order, v_tip, v_total,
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
    'handling_fee', v_handling + v_small_order,
    'tip', v_tip,
    'payment_method', v_method,
    'wallet_paid', case when v_method = 'ration_wallet' then v_total else v_wallet end,
    'to_pay', case when v_method = 'ration_wallet' then 0 else v_total - v_wallet end
  );
end;
$$;
revoke execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. Cancellation (as 0086): the wallet part back at once, the online part through the refund
--    queue, each less what already went back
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
  v_refund_wallet bigint := 0;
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

  update public.inventory i
     set reserved = greatest(0, i.reserved - oi.quantity)
    from public.order_items oi
   where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;

  update public.coupons c set used_count = greatest(0, c.used_count - 1)
   where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
  delete from public.coupon_redemptions where order_id = p_order_id;

  for v_payment in select * from public.payments where order_id = p_order_id and status in ('captured', 'partially_refunded') order by created_at for update loop
    v_amount := core.payment_left(v_payment);
    if v_payment.provider = 'wallet' then
      if v_amount > 0 then
        update public.profiles set wallet_balance = wallet_balance + v_amount where id = v_order.user_id;
        insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
        values (v_order.user_id, v_amount, 'refund', p_order_id, case when v_order.status = 'pending_payment' then 'Payment not completed' else 'Order cancelled' end);
        v_refund_wallet := v_refund_wallet + v_amount;
      end if;
      update public.payments set status = 'refunded', back_to_wallet = amount where id = v_payment.id;
    elsif public.is_gateway(v_payment.provider) and v_payment.provider_payment_id is not null then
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

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online, 'refund_wallet', v_refund_wallet);
end;
$$;
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. Money back after the total went down (as 0070), shared in proportion
-- ---------------------------------------------------------------------------------------------
-- What was paid up front beyond the new total goes back at once: shared between the wallet part
-- and the online payment in proportion (core.refund_split); the online share goes to the wallet
-- instead when the customer chose wallet refunds. Cash still to collect comes down first (the
-- open payment follows the total), so nothing goes back while cash covers the difference.
-- Answers the amount refunded (0: nothing due).
create or replace function public.refund_order_difference(p_order_id uuid, p_kind text, p_item text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_due bigint;
  v_pref text;
  v_what text;
  r record;
  v_refund uuid;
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

  for r in select * from core.refund_split(p_order_id, v_due) loop
    if r.provider = 'wallet' or v_pref = 'wallet' then
      perform core.mark_back_to_wallet(r.payment_id, r.share);
      v_to_wallet := v_to_wallet + r.share;
    else
      v_note := format('₹%s refunded: %s', public.rupees_text(r.share), v_what);
      v_refund := public.queue_refund(r.payment_id, r.share, v_note);
      insert into public.order_adjustments (order_id, kind, item_name, amount, destination, refund_id, note, created_by)
      values (p_order_id, p_kind, p_item, r.share, 'original', v_refund, v_note, auth.uid());
      v_to_original := v_to_original + r.share;
    end if;
  end loop;
  if v_to_wallet > 0 then
    v_note := format('₹%s refunded: %s', public.rupees_text(v_to_wallet), v_what);
    update public.profiles set wallet_balance = wallet_balance + v_to_wallet where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_order.user_id, v_to_wallet, 'refund', p_order_id, v_note);
    insert into public.order_adjustments (order_id, kind, item_name, amount, destination, refund_id, note, created_by)
    values (p_order_id, p_kind, p_item, v_to_wallet, 'wallet', null, v_note, auth.uid());
  end if;

  perform public.append_order_event(p_order_id, v_order.status,
    format('₹%s refunded: %s', public.rupees_text(v_due), v_what)
    || case when v_to_wallet > 0 and v_to_original > 0
              then format(' (₹%s to your RATION wallet, ₹%s to your original payment)', public.rupees_text(v_to_wallet), public.rupees_text(v_to_original))
            when v_to_wallet > 0 then ' (to your RATION wallet)'
            else ' (to your original payment)' end,
    auth.uid());
  return v_due;
end;
$$;
revoke execute on function public.refund_order_difference(uuid, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 7. A help request's refund (as 0070): "to the original payment" of a split order goes back
--    to the wallet and the online payment in proportion
-- ---------------------------------------------------------------------------------------------
create or replace function public.pay_support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb, p_reference text, p_approved_by uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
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
  elsif p_destination = 'original' then
    select * into v_payment from public.payments
     where order_id = v_ticket.order_id and public.is_gateway(provider) and status in ('captured', 'partially_refunded')
     order by created_at limit 1;
    if not found then
      raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';  -- paid on delivery or by wallet: use wallet, coupon or manual
    end if;
    if core.order_wallet_left(v_ticket.order_id) > 0 then
      -- Paid partly from the wallet: each part gets its share back (the online share is the refund
      -- this request records; the wallet's share is on the order's wallet line).
      for v_part in select * from core.refund_split(v_ticket.order_id, p_amount) loop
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
        insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
        values (v_ticket.user_id, v_to_wallet, 'refund', v_ticket.order_id, 'Support ' || v_ticket.ticket_number);
      end if;
      v_id := null;
    else
      v_refund := public.queue_refund(v_payment.id, p_amount, 'Support ' || v_ticket.ticket_number);
    end if;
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

  insert into public.support_refunds (ticket_id, order_id, amount, destination, items, refund_id, coupon_id, reference, approved_by, created_by)
  values (p_ticket_id, v_ticket.order_id, p_amount, p_destination, coalesce(p_items, '[]'), v_refund, v_coupon, nullif(trim(p_reference), ''), p_approved_by, auth.uid())
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'refunded', jsonb_build_object('amount', p_amount, 'destination', p_destination, 'refund_id', v_refund,
                                                                          'coupon_id', v_coupon, 'approved_by', p_approved_by)
                                                       || case when v_to_wallet > 0 then jsonb_build_object('to_wallet', v_to_wallet, 'to_original', p_amount - v_to_wallet)
                                                               else '{}'::jsonb end);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. At the door: only the rest is collected
-- ---------------------------------------------------------------------------------------------
-- The delivery code (0073): cash orders over the cash threshold count the cash to collect (the
-- total less the wallet's part, as the open payment), every order over the higher threshold counts
-- its total, every B2B order.
create or replace function core.door_code_required(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select (r.code_b2b and o.channel = 'b2b') or o.total > r.code_any_above
         or (o.payment_method = 'cod' and greatest(o.total - o.wallet_paid, 0) > r.code_cash_above)
    from public.door_rules r where r.id;
$$;
revoke execute on function core.door_code_required(public.orders) from public;

-- Today's cash (as 0058): open orders still to collect count only those with cash left to collect.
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
  return jsonb_build_object(
    'day', v_day,
    'collected_cash', v_cash, 'cash_orders', v_cash_n,
    'collected_upi', v_upi, 'upi_orders', v_upi_n,
    'to_collect', (select coalesce(sum(public.order_cash_to_collect(o.id)), 0) from public.orders o
                    where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod'),
    'to_collect_orders', (select count(*) from public.orders o
                           where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod'
                             and public.order_cash_to_collect(o.id) > 0),
    'handed_over', v_handed,
    'cash_in_hand', greatest(0, v_cash - v_handed));
end;
$$;
revoke execute on function public.rider_cash_today() from public, anon, service_role;
grant execute on function public.rider_cash_today() to authenticated;

-- The rider's summary (as 0085): pay-on-delivery collected today is what was collected at the
-- door (cash or UPI), not the order totals (a wallet part was paid before).
create or replace function public.rider_summary()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.current_role() in ('rider', 'admin') then jsonb_build_object(
    'delivered_today', (select count(*) from public.orders where rider_id = auth.uid() and delivered_at >= core.ist_day_start()),
    'tips_today', (select coalesce(sum(tip), 0) from public.orders where rider_id = auth.uid() and delivered_at >= core.ist_day_start()),
    'cod_collected_today', (select coalesce(sum(p.amount), 0) from public.orders o join public.payments p on p.order_id = o.id and p.provider = 'cod' and p.status <> 'failed'
                             where o.rider_id = auth.uid() and o.payment_method = 'cod' and o.delivered_at >= core.ist_day_start()),
    'delivered_total', (select count(*) from public.orders where rider_id = auth.uid() and status = 'delivered'),
    'is_online', coalesce((select is_online from public.rider_locations where rider_id = auth.uid()), false),
    -- Orders that keep the rider online and logged in.
    'holding', core.rider_holding(auth.uid()),
    -- Only the rider's own average, never single ratings.
    'rating_avg', (select round(avg(stars), 2) from public.delivery_ratings where rider_id = auth.uid()),
    'rating_count', (select count(*) from public.delivery_ratings where rider_id = auth.uid()),
    'notice_version', (select version from public.rider_notice_acks where rider_id = auth.uid() order by accepted_at desc limit 1)
  ) else null end;
$$;
