-- 0114: refunds go back to how the customer paid, and a Wallet switch that starts Off (decided
-- 26 Nov 2026). RBI's payment rules, as Cashfree applies them, send a refund back to its source unless
-- the customer specifically agrees to another way. Fixed rules the team controls; nothing here is AI.
--
-- 1. Console > Settings > Wallet: On / Off (wallet_settings.is_on), logged like every setting (0101,
--    admin_settings_log 'wallet'), and Off to start with, so the payment gateway's reviewers never
--    see a wallet. While Off:
--    * every refund goes back to how the customer paid: their "use my wallet by default" choice is
--      kept but not used (core.refund_to), a help request cannot ask for the wallet, staff cannot
--      refund to the wallet (pay_support_refund, support_approvals) or credit it (admin_credit_wallet);
--      goodwill goes as a coupon. An order paid in cash is refunded by the manual bank/UPI transfer
--      with a reference, never to a wallet;
--    * nothing can be paid from the wallet (checkout's "Use wallet", a wallet order, dues from the
--      wallet) and no wallet money is given (referral rewards): a guard on wallet_transactions;
--    * the website and both apps hide everything about the wallet; they read public.wallet_is_on()
--      (no login needed: the legal pages show their wallet part only while it is On).
--    The one exception is money that came from the wallet: the wallet part of an order paid while
--    it was On still goes back to the wallet on a cancellation or refund (it cannot go out to UPI:
--    RBI's closed-wallet rule).
-- 2. "Use my wallet by default" (customer_preferences.refund_to = 'wallet') now carries the time it
--    was chosen (refund_to_set_at, set by a trigger whenever the choice changes); it can be chosen
--    only while the wallet is On. Only then do automatic refunds (an item missing at packing, a
--    cheaper replacement, a cancelled order, a failed delivery) go to the wallet.
-- 3. A help request with no answer goes back to how the customer paid ('original'; it was the
--    wallet, 0017). The apps always ask "to your UPI/card or to your wallet?" while the wallet is On,
--    and the answer is kept with its time (support_tickets.refund_preference_at).
--
-- Replaced (latest definitions in brackets): cancel_order (0093), refund_order_difference (0093),
-- pay_support_refund (0093), open_ticket (0017), create_support_ticket (0070; p_refund_preference
-- now defaults to null), support_log_ticket (0111; the same), admin_credit_wallet (0087),
-- reward_referral_on_delivery (0004).
-- Tables altered: customer_preferences (refund_to_set_at), support_tickets (refund_preference
-- defaults to 'original'; refund_preference_at).
-- New: wallet_settings, core.wallet_on, wallet_is_on, admin_wallet_settings,
-- admin_update_wallet_settings, core.refund_to; triggers customer_preferences_refund_choice,
-- wallet_transactions_wallet_off, support_approvals_wallet_off, and log_setting_change on
-- wallet_settings.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. The switch
-- ---------------------------------------------------------------------------------------------
create table public.wallet_settings (
  id boolean primary key default true check (id),
  is_on boolean not null default false,       -- Off until the payment gateway has approved the account
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.wallet_settings (id) values (true) on conflict do nothing;
alter table public.wallet_settings enable row level security;
create policy "wallet_settings admin read" on public.wallet_settings for select using (public.is_admin());
revoke all on table public.wallet_settings from public, anon, authenticated;
grant select on table public.wallet_settings to service_role;
create trigger log_setting_change after update on public.wallet_settings
  for each row execute function core.log_setting_change('wallet');

-- Whether the wallet is On (false when the row is missing: the safe side).
create or replace function core.wallet_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_on from public.wallet_settings where id), false);
$$;
revoke execute on function core.wallet_on() from public;

-- For everyone, no login needed: the website, both apps and the legal pages show the wallet only
-- while this is true.
create or replace function public.wallet_is_on()
returns boolean language sql stable security definer set search_path = public as $$
  select core.wallet_on();
$$;
revoke execute on function public.wallet_is_on() from public;
grant execute on function public.wallet_is_on() to anon, authenticated, service_role;

-- Admins: the switch, who changed it last and when (the log is read with admin_settings_changes).
create or replace function public.admin_wallet_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('is_on', s.is_on, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    'customers_with_balance', (select count(*) from public.profiles where wallet_balance > 0),
                                    'balances', coalesce((select sum(wallet_balance) from public.profiles where wallet_balance > 0), 0),
                                    'wallet_by_default', (select count(*) from public.customer_preferences where refund_to = 'wallet'))
            from public.wallet_settings s where s.id);
end;
$$;
revoke execute on function public.admin_wallet_settings() from public, anon;
grant execute on function public.admin_wallet_settings() to authenticated, service_role;

-- Admins: On or Off, logged under the admin (the log_setting_change trigger).
create or replace function public.admin_update_wallet_settings(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.wallet_settings set is_on = p_on, updated_by = auth.uid(), updated_at = now() where id and is_on is distinct from p_on;
  return public.admin_wallet_settings();
end;
$$;
revoke execute on function public.admin_update_wallet_settings(boolean) from public, anon;
grant execute on function public.admin_update_wallet_settings(boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Where automatic refunds go
-- ---------------------------------------------------------------------------------------------
alter table public.customer_preferences add column refund_to_set_at timestamptz;
comment on column public.customer_preferences.refund_to_set_at is
  'When the customer last chose where refunds go (0114): "use my wallet by default", or back to how they paid. Null: never chosen (back to how they paid).';

-- The customer's choice, with its time; "use my wallet by default" only while the wallet is On.
-- A trigger, because the apps save their choices straight into the table (its row rule: their own).
create or replace function public.customer_preferences_refund_choice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.refund_to is distinct from old.refund_to then
    if new.refund_to = 'wallet' and not core.wallet_on() then
      raise exception 'WALLET_OFF' using errcode = 'P0001';
    end if;
    -- A new row with the default (back to how they paid) is not a choice.
    new.refund_to_set_at := case when tg_op = 'INSERT' and new.refund_to = 'original' then null else now() end;
  else
    new.refund_to_set_at := old.refund_to_set_at;   -- only the database sets it
  end if;
  return new;
end;
$$;
revoke execute on function public.customer_preferences_refund_choice() from public, anon, authenticated, service_role;
create trigger customer_preferences_refund_choice before insert or update on public.customer_preferences
  for each row execute function public.customer_preferences_refund_choice();

-- Where money back without a ticket goes for a customer: 'wallet' only when they chose it and the
-- wallet is On; else 'original' (back to how they paid).
create or replace function core.refund_to(p_user_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when core.wallet_on()
                   and (select refund_to from public.customer_preferences where user_id = p_user_id) = 'wallet' then 'wallet'
              else 'original' end;
$$;
revoke execute on function core.refund_to(uuid) from public;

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
  v_pref := core.refund_to(v_order.user_id);  -- 0114: the wallet only by the customer's recorded choice, and only while it is On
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


-- ---------------------------------------------------------------------------------------------
-- 3. Help requests: back to how the customer paid unless they answer otherwise
-- ---------------------------------------------------------------------------------------------
alter table public.support_tickets alter column refund_preference set default 'original';
alter table public.support_tickets add column refund_preference_at timestamptz;
comment on column public.support_tickets.refund_preference_at is
  'When the customer answered where the refund goes (0114); null: not asked (back to how they paid).';

create or replace function public.open_ticket(
  p_user_id uuid, p_order_id uuid, p_category text, p_body text, p_items jsonb, p_attachments text[],
  p_refund_preference text, p_source text, p_created_by uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_book public.support_playbooks%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_brand uuid;
  v_id uuid;
  v_item record;
begin
  select * into v_book from public.support_playbooks where category = p_category;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_order_id is not null then
    select * into v_order from public.orders where id = p_order_id;
    if not found or v_order.user_id <> p_user_id then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  elsif v_book.item_issue then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  v_brand := coalesce(v_order.brand_id, public.default_brand_id());
  -- 0114: no answer means back to how the customer paid (was the wallet); the wallet only while
  -- the Wallet switch is On. An answer is kept with its time (refund_preference_at).
  if p_refund_preference = 'wallet' and not core.wallet_on() then
    raise exception 'WALLET_OFF' using errcode = 'P0001';
  end if;

  insert into public.support_tickets (ticket_number, user_id, order_id, category, source, refund_preference, refund_preference_at, first_response_due, created_by)
  values (core.next_document_number(v_brand, 'ticket'), p_user_id, p_order_id, p_category, p_source,
          coalesce(p_refund_preference, 'original'), case when p_refund_preference is not null then now() end,
          now() + make_interval(mins => v_settings.first_response_minutes), p_created_by)
  returning id into v_id;

  for v_item in select (e->>'order_item_id')::uuid as order_item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_items, '[]')) e loop
    if not exists (select 1 from public.order_items i where i.id = v_item.order_item_id and i.order_id = p_order_id and v_item.quantity between 1 and i.quantity) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (v_id, v_item.order_item_id, v_item.quantity);
  end loop;

  insert into public.support_messages (ticket_id, author_id, author_kind, body, attachments)
  values (v_id, p_user_id, 'customer', p_body, coalesce(p_attachments, '{}'));
  perform public.support_log(v_id, 'opened', jsonb_build_object('source', p_source, 'category', p_category));
  return v_id;
end;
$$;


create or replace function public.create_support_ticket(p_order_id uuid, p_category text, p_body text, p_items jsonb default '[]', p_attachments text[] default '{}', p_refund_preference text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book public.support_playbooks%rowtype;
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_fresh boolean;
  v_hours integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into v_book from public.support_playbooks where category = p_category;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_refund_preference is not null and p_refund_preference not in ('wallet', 'original', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_attachments, '{}')) a where a not like auth.uid()::text || '/%') or cardinality(coalesce(p_attachments, '{}')) > 5 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_book.item_issue then
    select * into v_order from public.orders where id = p_order_id and user_id = auth.uid();
    if not found then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(p_items, '[]')) = 0 then
      raise exception 'ITEMS_REQUIRED' using errcode = 'P0001';
    end if;
    select coalesce(bool_or(public.product_is_fresh(i.product_id)), false) into v_fresh
      from jsonb_array_elements(p_items) e join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = p_order_id;
    v_hours := case when v_fresh then v_settings.fresh_complaint_window_hours else v_settings.complaint_window_hours end;
    if v_order.status <> 'delivered' or v_order.delivered_at < now() - make_interval(hours => v_hours) then
      raise exception 'COMPLAINT_WINDOW_CLOSED:%', v_hours using errcode = 'P0001';
    end if;
    if cardinality(coalesce(p_attachments, '{}')) = 0 then
      raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
    end if;
  elsif v_book.photo_required and cardinality(coalesce(p_attachments, '{}')) = 0 then
    raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
  end if;
  -- One open ticket per order and issue; a second message goes to the existing ticket.
  if p_order_id is not null and exists (select 1 from public.support_tickets where order_id = p_order_id and category = p_category and user_id = auth.uid() and status not in ('resolved', 'closed')) then
    raise exception 'TICKET_ALREADY_OPEN' using errcode = 'P0001';
  end if;
  return public.open_ticket(auth.uid(), p_order_id, p_category, trim(p_body), p_items, p_attachments, p_refund_preference, 'app', auth.uid());
end;
$$;


create or replace function public.support_log_ticket(p_phone text, p_order_number text, p_category text, p_body text, p_source text, p_refund_preference text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user uuid;
  v_order uuid;
begin
  perform public.require_support();
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select id into v_user from public.profiles where phone = v_digits;
  if v_user is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if nullif(trim(p_order_number), '') is not null then
    select id into v_order from public.orders where order_number = core.plain_number(p_order_number) and user_id = v_user;
    if v_order is null then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return public.open_ticket(v_user, v_order, p_category, trim(p_body), '[]', '{}', p_refund_preference, p_source, auth.uid());
end;
$$;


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
  -- While the Wallet switch is Off (0114) nothing goes to the wallet from a help request: back to
  -- how the customer paid, a coupon, or a manual bank/UPI transfer with a reference (cash orders).
  if p_destination = 'wallet' and not core.wallet_on() then
    raise exception 'WALLET_OFF' using errcode = 'P0001';
  end if;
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


-- A request for an admin's approval cannot ask for the wallet while it is Off (support_refund,
-- support_request_missing_items, support_file_request all write here), so the agent hears at once.
create or replace function public.support_approvals_wallet_off()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.destination = 'wallet' and not core.wallet_on() then
    raise exception 'WALLET_OFF' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.support_approvals_wallet_off() from public, anon, authenticated, service_role;
create trigger support_approvals_wallet_off before insert on public.support_approvals
  for each row execute function public.support_approvals_wallet_off();

-- ---------------------------------------------------------------------------------------------
-- 4. No wallet money in or out while it is Off
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_credit_wallet(p_user_id uuid, p_amount bigint, p_reason text, p_confirmed boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_set public.wallet_credit_settings%rowtype;
  v_balance bigint;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- While the Wallet switch is Off (0114) there is no wallet to credit: goodwill goes as a coupon
  -- through the customer's help request.
  if not core.wallet_on() then
    raise exception 'WALLET_OFF' using errcode = 'P0001';
  end if;
  select * into v_set from public.wallet_credit_settings where id;
  if p_amount is null or p_amount <= 0 or length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_amount > v_set.max_credit then
    raise exception 'CREDIT_TOO_BIG:%', v_set.max_credit using errcode = 'P0001';
  end if;
  if p_amount > v_set.confirm_above and not coalesce(p_confirmed, false) then
    raise exception 'CONFIRM_NEEDED:%', v_set.confirm_above using errcode = 'P0001';
  end if;
  if (select role from public.profiles where id = p_user_id) is distinct from 'customer' then
    raise exception 'NOT_A_CUSTOMER' using errcode = 'P0001';
  end if;
  update public.profiles set wallet_balance = wallet_balance + p_amount where id = p_user_id returning wallet_balance into v_balance;
  insert into public.wallet_transactions (user_id, amount, kind, note, created_by)
  values (p_user_id, p_amount, 'admin_credit', left(trim(p_reason), 300), auth.uid());
  return v_balance;
end;
$$;


create or replace function public.reward_referral_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
  v_reward bigint := 5000;
begin
  if new.status <> 'delivered' or old.status = 'delivered' then return new; end if;
  -- The reward is wallet money: none while the Wallet switch is Off (0114).
  if not core.wallet_on() then return new; end if;
  select referred_by into v_referrer from public.profiles where id = new.user_id;
  if v_referrer is null then return new; end if;
  -- only the first delivered order counts
  if exists (select 1 from public.orders where user_id = new.user_id and status = 'delivered' and id <> new.id) then return new; end if;
  if exists (select 1 from public.wallet_transactions where kind = 'referral' and order_id = new.id) then return new; end if;

  update public.profiles set wallet_balance = wallet_balance + v_reward where id in (new.user_id, v_referrer);
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values
    (new.user_id, v_reward, 'referral', new.id, 'Welcome reward for using a referral code'),
    (v_referrer, v_reward, 'referral', new.id, 'Reward for referring a friend');
  return new;
end;
$$;


-- Paying from the wallet (an order, its wallet part, dues), an admin's credit, a reward: none while
-- the wallet is Off, whichever function writes it (place_order, pay_dues_from_wallet, and any
-- later one). Money going back to the wallet it came from ('refund'), a failed delivery's penalty
-- on it and balance corrections ('adjustment') stay possible.
create or replace function public.wallet_transactions_wallet_off()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('order_debit', 'dues', 'admin_credit', 'referral', 'cashback') and not core.wallet_on() then
    raise exception 'WALLET_OFF' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.wallet_transactions_wallet_off() from public, anon, authenticated, service_role;
create trigger wallet_transactions_wallet_off before insert on public.wallet_transactions
  for each row execute function public.wallet_transactions_wallet_off();
