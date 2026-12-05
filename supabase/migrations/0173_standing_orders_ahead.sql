-- 0173: build "standing" (pause of 5 Dec 2026; docs/TODO.md "Point 130: standing orders seen ahead by staff and the
-- shop", next-level review point 130). Fixed rules the owner sets in Settings; nothing here is AI.
--
-- 1. Seen ahead: the Console's "Standing orders" page (every standing order, by shop, day and status) and its
--    "Coming days" view 8 weeks ahead, for admins; the partner page shows the same for that shop's own standing
--    orders (standing_orders_board). Amounts not yet billed are estimates at today's prices, labelled so.
-- 2. Billing just before dispatch: a standing order's bill is made when it leaves (the step to picked up, out for
--    delivery, or delivered when those are skipped: advance_order, the one way every order moves on), at the price
--    live in the app at that moment (core.standing_bill). Until then it carries the cut-off's prices as an estimate
--    (orders.standing_estimate). The delivery day's first job no longer re-prices it. Normal orders stay billed
--    when ordered. A prepaid standing order is made to pay at the door and, when its bill is made, can be paid
--    online in the app (a payment opened for the bill; confirm_payment and pay-order take it while the order is on
--    its way), or at the door. No warning when the bill is above the estimate (owner).
-- 3. The 7 pm message and the coming days show an estimate (the message's words: notify-order).
-- 4. A Settings switch turns standing orders off (standing_settings, Settings > Orders and delivery > Standing
--    orders, log label standing_orders): no new standing orders, no evening messages, no orders made; the
--    businesses get a message. On again resumes them (and they get a message); a date whose cut-off passed while
--    off is kept as not coming (skipped), so nothing is made without the evening message.
--
-- New: standing_settings, core.standing_on, core.standing_next_date, core.standing_live_price, core.standing_bill,
-- core.standing_resume_dates, core.standing_switch_notify, public.admin_standing_settings,
-- public.admin_set_standing_on, public.standing_orders_board.
-- Altered: orders (standing_estimate, standing_billed_at, standing_prepaid), standing_order_days (billed_at,
-- billed_amount).
-- Replaced (latest definitions in brackets): public.advance_order (0013), public.confirm_payment (0160),
-- core.standing_messages (0151), core.standing_make (0162), core.standing_day_start (0162), core.standing_json
-- (0151), public.b2b_standing_save (0151), public.b2b_standing_mine (0151).

-- ---------------------------------------------------------------------------------------------
-- 1. The switch (Console > Settings > Orders and delivery > Standing orders)
-- ---------------------------------------------------------------------------------------------
create table public.standing_settings (
  id boolean primary key default true check (id),
  -- Off: no new standing orders, no evening messages, no orders made; on again resumes them.
  is_on boolean not null default true,
  -- When it was last turned on or off.
  changed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.standing_settings (id) values (true) on conflict do nothing;
alter table public.standing_settings enable row level security;  -- no policies: the functions below
revoke all on table public.standing_settings from public, anon, authenticated;
grant select on table public.standing_settings to service_role;
create trigger log_setting_change after update on public.standing_settings
  for each row execute function core.log_setting_change('standing_orders');
comment on table public.standing_settings is 'Standing orders on or off (0173, Settings > Standing orders). A fixed rule the owner sets, not AI.';

-- On unless an admin turned standing orders off (a missing row counts as on).
create or replace function core.standing_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.is_on from public.standing_settings s where s.id), true);
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. What an order keeps: the estimate, the bill and how a standing order pays
-- ---------------------------------------------------------------------------------------------
alter table public.orders
  -- The total when the order was made at the cut-off: an estimate at that evening's prices (0173).
  add column standing_estimate bigint,
  -- When its bill was made, just before it left, at the prices then (0173). Null: still an estimate.
  add column standing_billed_at timestamptz,
  -- A prepaid standing order: paid online when its bill is made, or at the door (0173).
  add column standing_prepaid boolean;
comment on column public.orders.standing_estimate is 'Standing orders (0173): the total when made at the cut-off, an estimate; the bill is made just before dispatch at the prices then.';
comment on column public.orders.standing_billed_at is 'Standing orders (0173): when the bill was made, just before the order left (picked up / out for delivery), at the prices live then.';
comment on column public.orders.standing_prepaid is 'Standing orders (0173): prepaid; the business pays online when the bill is made, or at the door.';

alter table public.standing_order_days
  add column billed_at timestamptz,
  add column billed_amount bigint;
comment on column public.standing_order_days.billed_amount is 'Standing orders (0173): the bill made just before dispatch (quoted_amount is the evening''s estimate).';

-- The price live in the app now at a shop (the shop's own price, else the catalogue's), as the checkout reads it
-- (add_order_lines). The B2B prices may update by themselves (another build); this only reads the price now.
create or replace function core.standing_live_price(p_store_id uuid, p_product_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(i.price_override, p.price)
    from public.products p left join public.inventory i on i.store_id = p_store_id and i.product_id = p.id
   where p.id = p_product_id;
$$;

-- The first date a standing order comes from p_from on (skipped dates and orders already made left out), or null.
create or replace function core.standing_next_date(s public.standing_orders, p_from date)
returns date language sql stable security definer set search_path = public as $$
  select g::date from generate_series(p_from, p_from + 62, interval '1 day') g
   where core.standing_comes(s, g::date)
     and not exists (select 1 from public.standing_order_days d where d.standing_order_id = s.id and d.on_date = g::date and (d.skipped or d.order_id is not null))
   order by g limit 1;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The bill, just before dispatch
-- ---------------------------------------------------------------------------------------------
-- A standing order's bill (once), as it leaves: each line at the price live now (lines the shop changed keep the
-- shop's), with its taxable value and tax (the tax invoice and the sales register read them, rv-b2b 0157); an
-- order already paid online keeps what was paid (one made before 0173). A prepaid one gets an online payment
-- opened for the bill (paid in the app, or else at the door) and the business is told. No warning when the bill
-- is above the estimate (owner). Answers the bill, or null when there is nothing to bill.
create or replace function core.standing_bill(p_order_id uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_due bigint;
  v_online boolean := false;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.standing_order_id is null or o.standing_billed_at is not null then
    return null;
  end if;
  if not exists (select 1 from public.payments p where p.order_id = o.id and public.is_gateway(p.provider) and p.status in ('authorized', 'captured', 'partially_refunded')) then
    update public.order_items oi
       set unit_price = x.price, line_total = x.price * oi.quantity,
           taxable_value = round(x.price * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint,
           tax_amount = x.price * oi.quantity - round(x.price * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint
      from (select i.id, core.standing_live_price(o.store_id, i.product_id) as price from public.order_items i where i.order_id = o.id) x
     where oi.id = x.id and oi.order_id = o.id and oi.change is null and x.price is not null and oi.unit_price is distinct from x.price;
    perform public.recompute_order_totals(o.id);
  end if;
  select * into o from public.orders where id = p_order_id;
  update public.orders set standing_billed_at = now() where id = o.id;
  update public.standing_order_days set billed_at = now(), billed_amount = o.total where order_id = o.id;
  v_due := public.order_amount_due(o.id);
  -- Prepaid: the bill can be paid online now (pay-order opens the checkout), or at the door as any door payment.
  if coalesce(o.standing_prepaid, false) and o.payment_method = 'cod' and v_due > 0 then
    if not exists (select 1 from public.payments where order_id = o.id and public.is_gateway(provider) and status = 'created') then
      insert into public.payments (order_id, provider, method, amount, status) values (o.id, 'razorpay', 'upi', v_due, 'created');
    end if;
    v_online := true;
  end if;
  perform public.append_order_event(o.id, o.status, format('Bill made at the prices now: ₹%s', public.rupees_text(o.total)), null);
  if coalesce(o.standing_prepaid, false) then
    perform core.notify_post(jsonb_build_object('type', 'STANDING', 'kind', 'bill', 'record', jsonb_build_object(
      'user_id', o.user_id, 'order_id', o.id, 'order_number', o.order_number, 'amount', v_due, 'total', o.total, 'pay_online', v_online)));
  end if;
  return o.total;
end;
$$;

-- As 0013, with (standing, 0173): a standing order's bill is made just before it leaves (the first step to picked
-- up, out for delivery, or delivered when an admin skips those), and once it is delivered an online payment left
-- open for its bill closes (it was paid at the door).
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
  -- standing (0173): the bill at the prices live as it leaves.
  if v_order.standing_order_id is not null and v_order.standing_billed_at is null
     and public.order_status_step(p_status) >= public.order_status_step('picked_up') then
    perform core.standing_bill(p_order_id);
  end if;
  if p_status = 'delivered' then
    perform public.set_stock_context('sale', v_order.order_number, null);
    update public.inventory i
       set quantity = greatest(0, i.quantity - oi.quantity), reserved = greatest(0, i.reserved - oi.quantity)
      from public.order_items oi
     where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;
    perform public.set_stock_context(null);
    update public.payments set status = 'captured' where order_id = p_order_id and provider = 'cod';
    -- standing (0173): paid at the door: the online payment opened for the bill takes nothing more.
    if v_order.standing_order_id is not null then
      update public.payments set status = 'failed'
       where order_id = p_order_id and public.is_gateway(provider) and status = 'created' and provider_payment_id is null
         and exists (select 1 from public.payments c where c.order_id = p_order_id and c.provider = 'cod' and c.status = 'captured');
    end if;
    update public.orders set status = p_status, delivered_at = now() where id = p_order_id;
  else
    update public.orders set status = p_status where id = p_order_id;
  end if;
  perform public.append_order_event(p_order_id, p_status, p_note, p_actor);
end;
$$;
revoke execute on function public.advance_order(uuid, public.order_status, uuid, text) from public, anon, authenticated;

-- As 0160, with (standing, 0173): a prepaid standing order's bill paid online while the order is on its way (its
-- bill is made as it leaves) is taken, not refunded as a duplicate: nothing is left to pay at the door.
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
  v_bill boolean;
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
  -- standing (0173): a standing order's bill, made as it left, still to pay while it is on its way.
  v_bill := v_order.standing_billed_at is not null and v_order.status in ('picked_up', 'out_for_delivery') and v_due > 0;

  select * into v_payment from public.payments
   where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is null
     and status in ('created', 'authorized', 'failed')
   order by (provider_order_id is not distinct from p_provider_order_id) desc, created_at limit 1 for update;

  -- pay (M1): a payment that does not cover what is due (a late payment on an old, smaller checkout)
  -- places nothing. It is recorded on its own row, so the open checkout row stays for the next try,
  -- and goes back in full. (Without an amount, as the checkout return of Razorpay sends, the amount
  -- is the gateway order's own, which was opened for what was due.)
  if (v_order.status = 'pending_payment' or v_bill) and p_amount is not null and p_amount < v_due then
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

  -- standing (0173): the bill is paid online; nothing is collected at the door.
  if v_bill then
    delete from public.payments where order_id = p_order_id and provider = 'cod' and status = 'created';
    update public.orders set payment_method = v_payment.method where id = p_order_id;
    perform public.append_order_event(p_order_id, v_order.status, 'Bill paid online: nothing to collect at the door');
    return v_order.status;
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

-- ---------------------------------------------------------------------------------------------
-- 4. The jobs: the evening estimate, the order at the cut-off, the delivery day
-- ---------------------------------------------------------------------------------------------
-- As 0151, except that nothing is sent while standing orders are off; the amount is the estimate at this
-- evening's prices (the message says so: notify-order).
create or replace function core.standing_messages(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  st public.b2b_settings := core.b2b_settings();
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_day date := (p_now at time zone 'Asia/Kolkata')::date + 1;
  s public.standing_orders;
  v_lines jsonb;
  v_amount bigint;
  v_n integer := 0;
begin
  if v_time < st.message_at or v_time >= st.cutoff or not core.standing_on() then
    return 0;
  end if;
  for s in
    select x.* from public.standing_orders x
     where x.status = 'active' and core.standing_comes(x, v_day)
       and not exists (select 1 from public.standing_order_days d where d.standing_order_id = x.id and d.on_date = v_day
                         and (d.skipped or d.message_sent_at is not null or d.order_id is not null))
  loop
    v_lines := core.standing_lines(s, v_day);
    v_amount := core.standing_amount(s.store_id, v_lines);
    insert into public.standing_order_days (standing_order_id, on_date, quoted_amount, message_sent_at) values (s.id, v_day, v_amount, p_now)
    on conflict (standing_order_id, on_date) do update set quoted_amount = excluded.quoted_amount, message_sent_at = excluded.message_sent_at;
    perform core.notify_post(jsonb_build_object('type', 'STANDING', 'kind', 'evening', 'record', jsonb_build_object(
      'standing_order_id', s.id, 'user_id', s.user_id, 'day_name', trim(to_char(v_day, 'Day')), 'amount', v_amount,
      'store_name', (select name from public.stores where id = s.store_id), 'items', jsonb_array_length(v_lines),
      'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
      'cutoff', to_char(st.cutoff, 'HH24:MI'), 'payment', s.payment)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- As 0162, with (standing, 0173): nothing is made while standing orders are off; a standing order is made to pay
-- at the door (a prepaid one pays online when its bill is made, or at the door), so the shop packs it at once
-- (a prepaid one of a business with open dues: online, as before); and the order keeps its total as the estimate
-- and whether it is prepaid.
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
  if not core.standing_on() then
    return 0;
  end if;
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
      -- standing (0173): at the door; a prepaid one is offered online payment when its bill is made. A prepaid one of
      -- a business with open dues (paying at the door is off for it) waits for its online payment as before (b2bfix
      -- M8: online before its delivery time, at the cut-off's prices; the bill then keeps what was paid).
      v_order := core.b2b_create_order(s.user_id, s.store_id, s.address_id, v_lines,
                                       (case when s.payment = 'prepaid' and core.cod_blocked(s.user_id) then 'upi' else 'cod' end)::public.payment_method,
                                       null, null, false, v_from, v_to, s.id);
      update public.orders set standing_estimate = total, standing_prepaid = (s.payment = 'prepaid') where id = v_order;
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

-- As 0162, without the re-pricing (standing, 0173: the bill is made just before dispatch, core.standing_bill). A
-- prepaid order made before 0173 still waiting for its online payment on its delivery day is paid at the door, or
-- with open dues waits for the online payment (M8), as before.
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

-- ---------------------------------------------------------------------------------------------
-- 5. The business's side: the coming days as estimates, and no new standing order while off
-- ---------------------------------------------------------------------------------------------
-- As 0151, with (standing, 0173): whether standing orders are on; a date sent to the shop shows its bill once made
-- (billed true), else the order's estimate; every other amount is the estimate at today's prices.
create or replace function core.standing_json(s public.standing_orders)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'store_id', s.store_id, 'store_name', st.name, 'address_id', s.address_id,
    'address_line', (select concat_ws(', ', a.line1, a.line2) from public.addresses a where a.id = s.address_id),
    'frequency', s.frequency, 'days', to_jsonb(s.days), 'month_day', s.month_day, 'same_list', s.same_list,
    'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'), 'payment', s.payment,
    'starts_on', s.starts_on, 'paused_until', s.paused_until, 'status', s.status, 'created_at', s.created_at,
    'open_from', core.b2b_open_from(now()), 'standing_on', core.standing_on(),
    'lists', coalesce((select jsonb_agg(jsonb_build_object('day', i.day, 'product_id', i.product_id, 'quantity', i.quantity, 'name', p.name,
                                                         'unit_label', p.unit_label, 'image_url', p.images[1],
                                                         'price', coalesce(inv.price_override, p.price), 'listed', coalesce(inv.listed, false) and p.is_active)
                                      order by i.day, p.name)
                         from public.standing_order_items i join public.products p on p.id = i.product_id
                         left join public.inventory inv on inv.store_id = s.store_id and inv.product_id = i.product_id
                        where i.standing_order_id = s.id), '[]'::jsonb),
    'dates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', g.day, 'closes_at', core.b2b_closes_at(g.day),
               'state', case when d.order_id is not null then 'sent' when d.problem is not null then 'problem' when d.skipped then 'skipped'
                             when d.items is not null then 'changed' else 'comes' end,
               'items', jsonb_array_length(core.standing_lines(s, g.day)),
               'amount', case when o.id is not null then o.total
                              else coalesce(d.quoted_amount, core.standing_amount(s.store_id, core.standing_lines(s, g.day))) end,
               'billed', o.standing_billed_at is not null,
               'own_list', case when d.items is not null then d.items end,
               'order_id', d.order_id, 'problem', d.problem) order by g.day)
        from generate_series((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date + 56, interval '1 day') x
        cross join lateral (select x::date as day) g
        left join public.standing_order_days d on d.standing_order_id = s.id and d.on_date = g.day
        left join public.orders o on o.id = d.order_id
       where core.standing_comes(s, g.day) or d.order_id is not null), '[]'::jsonb),
    'delivered', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'delivered_at', o.delivered_at, 'total', o.total,
                                          'payment_method', o.payment_method) order by o.delivered_at desc)
        from (select * from public.orders where standing_order_id = s.id and status = 'delivered' order by delivered_at desc limit 10) o), '[]'::jsonb))
    from public.stores st where st.id = s.store_id;
$$;

-- As 0151, with (standing, 0173) STANDING_OFF: no new standing order while standing orders are off (an edit of an
-- existing one still saves; nothing is made until they are on again).
create or replace function public.b2b_standing_save(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.standing_orders;
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_freq text := coalesce(p->>'frequency', 'weekly');
  v_days smallint[];
  v_month smallint := nullif(p->>'month_day', '')::smallint;
  v_same boolean := coalesce((p->>'same_list')::boolean, true);
  v_from time;
  v_to time;
  v_pay text := coalesce(p->>'payment', 'cod');
  v_starts date := coalesce(nullif(p->>'starts_on', '')::date, core.b2b_open_from(now()));
  v_lists jsonb := coalesce(p->'lists', '{}'::jsonb);
  v_need smallint[];
  v_list jsonb;
  v_min bigint;
  d smallint;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- standing (0173): standing orders are off (Settings): no new ones.
  if p_id is null and not core.standing_on() then
    raise exception 'STANDING_OFF' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles b where b.user_id = v_uid and public.gstin_valid(b.gstin)) then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles b where b.user_id = v_uid and cardinality(b.receiving_days) > 0 and jsonb_array_length(b.receiving_times) > 0) then
    raise exception 'RECEIVING_HOURS_REQUIRED' using errcode = 'P0001';
  end if;
  if p_id is not null then
    s := core.standing_own(p_id);
    if s.status = 'stopped' then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  select * into v_store from public.stores where id = coalesce(s.store_id, nullif(p->>'store_id', '')::uuid) and kind = 'retailer';
  if not found then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = coalesce(nullif(p->>'address_id', '')::uuid, s.address_id) and user_id = v_uid;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  if v_freq not in ('weekly', 'fortnightly', 'monthly') then
    raise exception 'BAD_PATTERN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p->'days') = 'array' then
    select coalesce(array_agg(distinct (x #>> '{}')::smallint order by (x #>> '{}')::smallint), '{}') into v_days
      from jsonb_array_elements(p->'days') x where (x #>> '{}') ~ '^[1-7]$';
  end if;
  v_days := coalesce(v_days, '{}');
  if v_freq = 'monthly' then
    if v_month is null or v_month not between 1 and 28 then
      raise exception 'BAD_PATTERN' using errcode = 'P0001';
    end if;
    v_days := '{}';
    v_same := true;
  else
    v_month := null;
    if cardinality(v_days) = 0 then
      raise exception 'BAD_PATTERN' using errcode = 'P0001';
    end if;
    -- Delivered only on the days it receives.
    if not v_days <@ (select receiving_days from public.business_profiles where user_id = v_uid) then
      raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
    end if;
  end if;
  if not core.b2b_time_ok(p->>'window_from') or not core.b2b_time_ok(p->>'window_to') then
    raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
  end if;
  v_from := (p->>'window_from')::time;
  v_to := (p->>'window_to')::time;
  if not core.b2b_window_ok(v_uid, v_from, v_to) then
    raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
  end if;
  if v_pay not in ('cod', 'prepaid') then
    raise exception 'BAD_PAYMENT' using errcode = 'P0001';
  end if;
  -- A new standing order starts on a date still open to changes (an edit keeps its start).
  if p_id is null and v_starts < core.b2b_open_from(now()) then
    raise exception 'START_TOO_SOON:%', core.b2b_open_from(now()) using errcode = 'P0001';
  end if;
  -- The lists: one for every day, or one per chosen day; each at least the shop's minimum at today's prices.
  v_need := case when v_same then array[0]::smallint[] else v_days end;
  v_min := coalesce((core.fee_rules(v_store.id)->>'min_order')::bigint, 0);
  foreach d in array v_need loop
    v_list := core.standing_clean_list(v_store.id, v_lists->(d::text));
    if core.standing_amount(v_store.id, v_list) < v_min then
      raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
    end if;
  end loop;

  if p_id is null then
    insert into public.standing_orders (user_id, store_id, address_id, frequency, days, month_day, same_list, window_from, window_to, payment, starts_on)
    values (v_uid, v_store.id, v_address.id, v_freq, v_days, v_month, v_same, v_from, v_to, v_pay, v_starts)
    returning * into s;
  else
    update public.standing_orders
       set address_id = v_address.id, frequency = v_freq, days = v_days, month_day = v_month, same_list = v_same, window_from = v_from,
           window_to = v_to, payment = v_pay, updated_at = now()
     where id = s.id
    returning * into s;
    delete from public.standing_order_items where standing_order_id = s.id;
  end if;
  foreach d in array v_need loop
    insert into public.standing_order_items (standing_order_id, day, product_id, quantity)
    select s.id, d, (e->>'product_id')::uuid, (e->>'quantity')::int from jsonb_array_elements(core.standing_clean_list(v_store.id, v_lists->(d::text))) e;
  end loop;
  return core.standing_json(s);
end;
$$;

-- As 0151, with whether standing orders are on (standing, 0173: off shows a note on the page and in the apps).
create or replace function public.b2b_standing_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'cutoff', to_char((core.b2b_settings()).cutoff, 'HH24:MI'),
    'message_at', to_char((core.b2b_settings()).message_at, 'HH24:MI'),
    'open_from', core.b2b_open_from(now()),
    'standing_on', core.standing_on(),
    'standing', coalesce((select jsonb_agg(core.standing_json(s) order by s.created_at desc)
                            from public.standing_orders s where s.user_id = auth.uid() and s.status = 'active'), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The switch: off pauses every standing order, on resumes them; the businesses are told
-- ---------------------------------------------------------------------------------------------
-- Turned on again: a date from today up to the first one still open to changes would otherwise be made at the
-- next run without its evening message or a chance to skip (as 0157 keeps such dates for a change after the
-- cut-off): it is kept as not coming (skipped). Answers how many dates.
create or replace function core.standing_resume_dates(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_n integer;
begin
  insert into public.standing_order_days (standing_order_id, on_date, skipped)
  select s.id, g::date, true
    from public.standing_orders s
   cross join generate_series(v_today, core.b2b_open_from(p_now) - 1, interval '1 day') g
   where s.status = 'active' and core.standing_comes(s, g::date)
     and not exists (select 1 from public.standing_order_days d where d.standing_order_id = s.id and d.on_date = g::date
                       and (d.skipped or d.order_id is not null or d.made_at is not null))
  on conflict (standing_order_id, on_date) do update set skipped = true
   where public.standing_order_days.order_id is null and public.standing_order_days.made_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- One message to each business with a running standing order: paused (off), or back on with its next date.
create or replace function core.standing_switch_notify(p_on boolean, p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_n integer := 0;
begin
  for r in
    select s.user_id, min(core.standing_next_date(s, core.b2b_open_from(p_now))) as next_date
      from public.standing_orders s
     where s.status = 'active'
     group by s.user_id
  loop
    perform core.notify_post(jsonb_build_object('type', 'STANDING', 'kind', case when p_on then 'resumed' else 'paused' end, 'record', jsonb_build_object(
      'user_id', r.user_id, 'next_date', case when p_on then r.next_date end,
      'day_name', case when p_on and r.next_date is not null then trim(to_char(r.next_date, 'Day')) end)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function public.admin_standing_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('is_on', s.is_on, 'changed_at', s.changed_at, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    'active', (select count(*) from public.standing_orders where status = 'active'),
                                    'businesses', (select count(distinct user_id) from public.standing_orders where status = 'active'))
            from public.standing_settings s where s.id);
end;
$$;

-- Standing orders on or off (admins). Off: no new standing orders, no evening messages, no orders made (orders
-- already sent to the shops still come); on: they run again from the next date still open to changes. Each
-- business with a running standing order gets one message. BAD_REQUEST without a choice.
create or replace function public.admin_set_standing_on(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_was boolean := core.standing_on();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_on is distinct from v_was then
    insert into public.standing_settings (id) values (true) on conflict do nothing;
    update public.standing_settings set is_on = p_on, changed_at = now(), updated_at = now(), updated_by = auth.uid() where id;
    if p_on then
      perform core.standing_resume_dates(now());
    end if;
    perform core.standing_switch_notify(p_on, now());
  end if;
  return public.admin_standing_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Seen ahead: the Console's Standing orders page and the partner's (one shop)
-- ---------------------------------------------------------------------------------------------
-- Every standing order (by shop, its days, its state) and the coming days from today, p_days ahead (8 weeks: 56,
-- as the business sees them): each date that comes, is skipped, changed, sent to the shop or could not be made,
-- with its amount. A bill already made shows as the bill; everything else is an estimate (estimate true): the
-- order's total from the cut-off, or the list at today's prices. Admins: every shop, or one (p_store_id); a shop's
-- own people: their shop only. The business's name only (no phone or address). FORBIDDEN otherwise.
create or replace function public.standing_orders_board(p_store_id uuid default null, p_days integer default 56)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_until date := (now() at time zone 'Asia/Kolkata')::date + least(greatest(coalesce(p_days, 56), 1), 56);
  v_on boolean := core.standing_on();
begin
  if auth.uid() is null or not (public.is_admin() or (p_store_id is not null and public.can_work_store(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'standing_on', v_on, 'today', v_today, 'until', v_until,
    'cutoff', to_char((core.b2b_settings()).cutoff, 'HH24:MI'), 'message_at', to_char((core.b2b_settings()).message_at, 'HH24:MI'),
    'standing', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'store_id', s.store_id, 'store_name', st.name, 'business_name', b.business_name, 'business_type', b.business_type,
               'frequency', s.frequency, 'days', to_jsonb(s.days), 'month_day', s.month_day,
               'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'), 'payment', s.payment,
               'starts_on', s.starts_on, 'paused_until', s.paused_until, 'status', s.status, 'stopped_at', s.stopped_at, 'created_at', s.created_at,
               'state', case when s.status = 'stopped' then 'stopped' when not v_on then 'off'
                             when s.paused_until is not null and s.paused_until > v_today then 'paused' else 'running' end,
               'next_date', n.day,
               'next_amount', case when n.day is not null then core.standing_amount(s.store_id, core.standing_lines(s, n.day)) end,
               'items', (select count(*) from public.standing_order_items i where i.standing_order_id = s.id))
             order by st.name, b.business_name, s.created_at)
        from public.standing_orders s
        join public.stores st on st.id = s.store_id
        left join public.business_profiles b on b.user_id = s.user_id
        left join lateral (select core.standing_next_date(s, v_today) as day) n on s.status = 'active'
       where p_store_id is null or s.store_id = p_store_id), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', g.day, 'standing_order_id', s.id, 'store_id', s.store_id, 'store_name', st.name, 'business_name', b.business_name,
               'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'), 'payment', s.payment,
               'state', case when o.standing_billed_at is not null then 'billed' when d.order_id is not null then 'sent'
                             when d.problem is not null then 'problem' when d.skipped then 'skipped' when not v_on then 'off'
                             when d.items is not null then 'changed' else 'comes' end,
               'items', case when o.id is not null then (select count(*) from public.order_items i where i.order_id = o.id and i.quantity > 0)
                             else jsonb_array_length(core.standing_lines(s, g.day)) end,
               'amount', case when o.id is not null then o.total
                              when d.skipped then null
                              else core.standing_amount(s.store_id, core.standing_lines(s, g.day)) end,
               'estimate', o.standing_billed_at is null,
               'quoted_amount', d.quoted_amount,
               'order_id', o.id, 'order_number', o.order_number, 'order_status', o.status, 'problem', d.problem)
             order by g.day, s.window_from, st.name, b.business_name)
        from public.standing_orders s
        join public.stores st on st.id = s.store_id
        left join public.business_profiles b on b.user_id = s.user_id
        cross join lateral (select x::date as day from generate_series(v_today, v_until, interval '1 day') x) g
        left join public.standing_order_days d on d.standing_order_id = s.id and d.on_date = g.day
        left join public.orders o on o.id = d.order_id
       where (p_store_id is null or s.store_id = p_store_id)
         and (core.standing_comes(s, g.day) or d.order_id is not null)), '[]'::jsonb));
end;
$$;

revoke execute on function core.standing_on(), core.standing_live_price(uuid, uuid), core.standing_next_date(public.standing_orders, date),
  core.standing_bill(uuid), core.standing_resume_dates(timestamptz), core.standing_switch_notify(boolean, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.admin_standing_settings(), public.admin_set_standing_on(boolean), public.standing_orders_board(uuid, integer) from public, anon;
grant execute on function public.admin_standing_settings(), public.admin_set_standing_on(boolean), public.standing_orders_board(uuid, integer) to authenticated, service_role;
