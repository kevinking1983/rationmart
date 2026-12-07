-- 0195: a recall in one step, and the customers told (next-level review point 221); small refunds in minutes, built
-- and kept Off (point 216). Recall build, wave 2 of the 6 Dec 2026 pause. Nothing here is AI and nothing is automatic:
-- every action is an admin's press, logged under that admin. Built once (Console 1), so Console 2 has it as well.
--
-- Point 221: Stock > Recall. Built on Stock > Batches (admin_set_batch_status: one batch at one store; 0036) and the
-- batch trace (admin_batch_trace, batch_allocations; 0036, 0052). A batch is one supplier delivery (its Influx ID).
--  1. An admin picks the product and the delivery it came in (its Influx ID) or a range of delivery dates (India days;
--     no supplier batch code, none is typed) and sees that stock at every store: the deliveries' own batches and the
--     batches their units went on to at other stores on transfer sheets (0172), what is still in sale, what is on the
--     way on a sheet, and every order that got it (public.admin_recall_find).
--     So that a delivery can be followed to the stores its units went on to, a batch made by a transfer arriving now
--     names the delivery it came from (stock_batches.origin_batch_id, set by core.transfer_arrive). Before this, units
--     with no code and no expiry went into the receiving store's "no batch" pool; units sent on before 0195 are still
--     listed (with the sheet and the store) as "mixed with that store's other stock", for a person to check the shelf.
--  2. Block everywhere in one admin action with a reason (public.admin_recall_block): each batch still in sale goes
--     through admin_set_batch_status(…, 'block', reason) itself, as when a person blocks it on Stock > Batches, so the
--     stock lines and the batch carry the admin (status_by, actor). The recall is kept (public.recalls) with its log
--     (public.recall_events). Units that arrive later from a sheet on the way are blocked with "Block the rest"
--     (public.admin_recall_block_rest).
--  3. Every order that got it: the orders whose stock lines took units of these batches, net of what came back, with
--     the customer's name and phone (the phone only here, inside the Console's trace, as admin_batch_trace).
--  4. Send: one clear safety message per order ("Please do not use … from your order … of …; we will refund it"),
--     kept in Account > Messages (point 150, public.message_add, kind 'recall') and sent as a notification and an SMS
--     (the SMS "Recall safety notice", Console > Settings > SMS messages, once it has its DLT template ID). Each order is
--     told once; Send again tells only orders not told yet (public.admin_recall_send; public.recall_orders).
--  5. Refunds through support's normal path and limits: "Open help requests" opens one quality help request per order
--     (or uses the order's open one), with the recalled item on it; support refunds it there (support_refund, its limits
--     and approvals), as any other quality refund (public.admin_recall_tickets).
--
-- Point 216: small refunds in minutes (built, kept Off). Settings > Prices and money > Small refunds in minutes
-- (public.instant_refund_settings; settings log 'instant_refunds'), a fixed rule, not AI:
--   - On: a refund to how the customer paid of up to ₹500 (adjustable) goes at the gateway's instant speed, a bigger one
--     at standard speed; one speed for both gateways (Cashfree INSTANT / STANDARD, Razorpay optimum / normal), so moving
--     to the backup gateway changes nothing by itself. Customers' orders only (10-minute and 2-day), not B2B.
--   - The speed is chosen when the refund is queued (trigger refunds_speed on public.refunds) from its amount, so who
--     decides a refund and how much (support limits, approvals, the short-pick rule) does not change. The payments
--     worker sends it at that speed and still checks each refund with the gateway; a gateway that takes an instant
--     refund at standard speed is recorded so (public.record_refund_speed).
--   - The refund's SMS and the order page say "should reach you in minutes" only for instant ones (SMS "Refund done in
--     minutes", once it has its DLT template ID; else the usual "Refund done"; order_bill's refund lines carry speed).
--   - The instant fee (a Setting until Cashfree confirms it) is kept on each instant refund and is a cost line in
--     Reports > Margin ("Instant refund fees").
--   - Off (the start): refunds.speed stays empty and everything is as today (Cashfree STANDARD, Razorpay optimum).
--
-- New: sequence public.recall_seq; tables public.recalls, public.recall_events, public.recall_orders,
-- public.instant_refund_settings; functions core.recall_set, core.recall_orders_of, core.recall_view,
-- public.admin_recall_deliveries, public.admin_recall_find, public.admin_recall_block, public.admin_recall_block_rest,
-- public.admin_recalls, public.admin_recall, public.admin_recall_send, public.admin_recall_tickets,
-- core.instant_refund_settings, core.refund_speed_pick (trigger), public.admin_instant_refunds,
-- public.admin_set_instant_refunds, public.record_refund_speed.
-- Altered: public.stock_batches (+ origin_batch_id; the "no batch" pool index stock_batches_pool_idx re-made with
-- origin_batch_id is null); public.refunds (+ speed, instant_fee; trigger refunds_speed); public.sms_messages (the kind
-- check: + recall, refund_instant, and their two rows); public.metric_definitions (+ instant_refund_fees).
-- Replaced (latest definition in brackets): public.stock_pool (0052), core.transfer_arrive (0183), public.refunds_sms
-- (0111), public.claim_due_refunds (0065; dropped and made again with the speed), public.order_bill (0161),
-- public.report_admin_margin_report_core (0161), core.setup_switches (0191; + instant_refund_settings.is_on, keeping 0194's two_day_rules row).
-- As in 0062: nothing here is callable without a login; record_refund_speed only by the server (service role).

-- ---------------------------------------------------------------------------------------------
-- 1. A batch made by a transfer names the delivery it came from
-- ---------------------------------------------------------------------------------------------
alter table public.stock_batches add column origin_batch_id uuid references public.stock_batches (id) on delete set null;
create index stock_batches_origin_idx on public.stock_batches (origin_batch_id) where origin_batch_id is not null;
comment on column public.stock_batches.origin_batch_id is
  'recall build (0195): the delivery batch (its Influx ID) these units came from, for a batch made by a transfer arriving; a recall follows it to every store.';

-- The "no batch" pool: one per item, apart from the deliveries' batches and the ones that came from them.
drop index public.stock_batches_pool_idx;
create unique index stock_batches_pool_idx on public.stock_batches (store_id, product_id)
  where batch_code is null and expiry_date is null and status = 'active' and source_movement_id is null and origin_batch_id is null;

-- As 0052, the pool not being a batch that came from a delivery.
create or replace function public.stock_pool(p_store_id uuid, p_product_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  select id into v_id from public.stock_batches
   where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active'
     and source_movement_id is null and origin_batch_id is null;
  if v_id is null then
    insert into public.stock_batches (store_id, product_id) values (p_store_id, p_product_id)
    on conflict do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.stock_batches
       where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active'
         and source_movement_id is null and origin_batch_id is null;
    end if;
  end if;
  return v_id;
end;
$$;

-- As 0183; units arriving that left a delivery's batch (or one that came from a delivery) make a batch here that
-- names that delivery (origin_batch_id), with or without a code or an expiry, so a recall finds them.
create or replace function core.transfer_arrive(p_line_id uuid, p_store_id uuid, p_quantity integer, p_how text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  l public.stock_transfer_lines%rowtype;
  v_number text;
  m public.stock_movements%rowtype;
  v_left integer;
  v_take integer;
  v_new uuid;
  v_origin uuid;
  b record;
begin
  select * into l from public.stock_transfer_lines where id = p_line_id;
  select transfer_number into v_number from public.stock_transfers where id = l.transfer_id;
  if p_quantity is null or p_quantity <= 0 then
    return null;
  end if;
  perform set_config('ration.batch_skip', 'on', true);
  -- rv-ops (0183): forced, so a store already below what its orders hold can still take the units in.
  perform public.apply_stock_change(p_store_id, l.product_id, p_quantity, 'transfer_in', v_number, p_note, null, true);
  perform set_config('ration.batch_skip', '', true);
  select * into m from public.stock_movements x
   where x.store_id = p_store_id and x.kind = 'transfer_in' and x.reference = v_number and coalesce(x.size_product_id, x.product_id) = l.product_id
   order by x.created_at desc, x.id desc limit 1;
  v_left := m.quantity;
  for b in
    select * from public.stock_transfer_batches where line_id = p_line_id and quantity_left > 0
     order by expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    -- recall build (0195): the delivery the units left from (null: the "no batch" pool or a batch by hand).
    select coalesce(sb.origin_batch_id,
                    case when exists (select 1 from public.stock_movements sm where sm.id = sb.source_movement_id and sm.kind in ('intake', 'opening'))
                         then sb.id end) into v_origin
      from public.stock_batches sb where sb.id = b.from_batch_id;
    if p_how = 'back' and b.from_batch_id is not null and exists (select 1 from public.stock_batches where id = b.from_batch_id) then
      perform public.batch_move(b.from_batch_id, m.id, v_take);
    elsif b.batch_code is not null or b.expiry_date is not null or v_origin is not null then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at, origin_batch_id)
      values (p_store_id, m.product_id, b.batch_code, b.expiry_date, b.reference, b.unit_cost, v_take, coalesce(b.received_at, m.created_at), v_origin)
      returning id into v_new;
      perform public.batch_move(v_new, m.id, v_take);
    else
      perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_take);
    end if;
    update public.stock_transfer_batches set quantity_left = quantity_left - v_take where id = b.id;
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_left);
  end if;
  return m.id;
end;
$$;
revoke execute on function core.transfer_arrive(uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Recalls and their log
-- ---------------------------------------------------------------------------------------------
create sequence public.recall_seq;

create table public.recalls (
  id uuid primary key default gen_random_uuid(),
  -- Letters and digits only, as every RATION number since 0111: RC, YYMM, 4 digits (RC26120001).
  recall_number text not null unique default ('RC' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || lpad(nextval('public.recall_seq')::text, 4, '0')),
  product_id uuid not null references public.products (id),
  -- What was picked: one delivery (its Influx ID), or the deliveries received in a range of India days.
  influx_id text check (influx_id is null or influx_id ~ '^[A-Z0-9]{4,30}$'),
  delivered_from date,
  delivered_to date,
  reason text not null check (char_length(reason) between 3 and 300),
  units_blocked integer not null default 0 check (units_blocked >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint recalls_pick_check check ((influx_id is not null and delivered_from is null and delivered_to is null)
                                       or (influx_id is null and delivered_from is not null and delivered_to is not null and delivered_from <= delivered_to))
);
create index recalls_created_idx on public.recalls (created_at desc);
alter table public.recalls enable row level security;  -- read and written through the functions below
revoke all on table public.recalls from public, anon, authenticated, service_role;
comment on table public.recalls is 'recall build (0195, point 221): Stock > Recall, a product''s delivery (Influx ID) or deliveries (India days) blocked everywhere by an admin.';

-- Every step, under the admin who took it.
create table public.recall_events (
  id bigint generated always as identity primary key,
  recall_id uuid not null references public.recalls (id) on delete cascade,
  kind text not null check (kind in ('blocked', 'blocked_rest', 'sent', 'tickets')),
  actor_id uuid references public.profiles (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index recall_events_recall_idx on public.recall_events (recall_id, created_at);
alter table public.recall_events enable row level security;
revoke all on table public.recall_events from public, anon, authenticated, service_role;

-- Each order of a recall that was told (its message) or given a help request (its ticket). No foreign key to the
-- order: kept if Console 2 voids an order (as pick_failures).
create table public.recall_orders (
  recall_id uuid not null references public.recalls (id) on delete cascade,
  order_id uuid not null,
  user_id uuid references public.profiles (id) on delete set null,
  message_id uuid,              -- notify_sends.id (Account > Messages; removed after the days kept)
  told_by uuid references public.profiles (id) on delete set null,
  told_at timestamptz,
  ticket_id uuid references public.support_tickets (id) on delete set null,
  ticket_by uuid references public.profiles (id) on delete set null,
  ticket_at timestamptz,
  primary key (recall_id, order_id)
);
alter table public.recall_orders enable row level security;
revoke all on table public.recall_orders from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. What a recall reaches
-- ---------------------------------------------------------------------------------------------
-- The batches of a pick: the deliveries' own (intake lines; by Influx ID also an opening line) and every batch that
-- came from them on a transfer (origin_batch_id), with the delivery each belongs to (root_id).
create or replace function core.recall_set(p_product_id uuid, p_influx_id text, p_from date, p_to date)
returns table (batch_id uuid, root_id uuid)
language sql stable security definer set search_path = public as $$
  with roots as (
    select b.id from public.stock_batches b join public.stock_movements m on m.id = b.source_movement_id
     where b.product_id = p_product_id and m.kind in ('intake', 'opening')
       and case when p_influx_id is not null then core.plain_number(m.influx_id) = p_influx_id
                else m.kind = 'intake' and m.created_at >= core.ist_day_start(p_from) and m.created_at < core.ist_day_start(p_to + 1) end
  )
  select r.id, r.id from roots r
  union all
  select b.id, b.origin_batch_id from public.stock_batches b where b.origin_batch_id in (select id from roots);
$$;

-- The orders that got units of these batches, net of what came back (a return, a failed delivery, an item missing
-- from the bag), as admin_batch_trace counts them; not cancelled. item: the line's name as the customer saw it (a
-- loose size's own name).
create or replace function core.recall_orders_of(p_batches uuid[], p_product_id uuid)
returns table (order_id uuid, order_number text, user_id uuid, store_id uuid, status text, channel text, placed_at timestamptz,
               delivered_at timestamptz, units integer, item text, order_item_ids uuid[])
language sql stable security definer set search_path = public as $$
  with x as (
    select m.reference, m.store_id, -sum(a.quantity)::int as units, array_agg(distinct coalesce(m.size_product_id, m.product_id)) as products
      from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
     where a.batch_id = any (p_batches) and m.kind in ('sale', 'return', 'failed_return', 'missing_return') and m.reference is not null
     group by m.reference, m.store_id
    having -sum(a.quantity) > 0
  )
  select o.id, o.order_number, o.user_id, o.store_id, o.status::text, o.channel, o.created_at, o.delivered_at, x.units,
         coalesce((select i.name from public.order_items i where i.order_id = o.id and i.product_id = any (x.products) order by i.quantity desc, i.id limit 1),
                  (select p.name from public.products p where p.id = p_product_id)),
         coalesce((select array_agg(i.id order by i.id) from public.order_items i where i.order_id = o.id and i.product_id = any (x.products) and i.quantity > 0), '{}')
    from x join public.orders o on o.order_number = x.reference and o.store_id = x.store_id
   where o.status::text <> 'cancelled';
$$;

-- Everything Stock > Recall shows for a pick (and a recall's page): the deliveries, the batches at every store, the
-- units on the way, units sent on before 0195 (mixed with that store's stock), the orders with the customer's name and
-- phone (the Console's trace), and the totals. p_recall: the recall's own orders (told, help request).
create or replace function core.recall_view(p_product_id uuid, p_influx_id text, p_from date, p_to date, p_recall uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_roots uuid[];
begin
  select coalesce(array_agg(s.batch_id), '{}'), coalesce(array_agg(distinct s.root_id), '{}') into v_ids, v_roots
    from core.recall_set(p_product_id, p_influx_id, p_from, p_to) s;
  return jsonb_build_object(
    'product', (select jsonb_build_object('id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code)
                  from public.products p where p.id = p_product_id),
    'influx_id', p_influx_id, 'from', p_from, 'to', p_to,
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object(
        'batch_id', b.id, 'influx_id', m.influx_id, 'store_id', s.id, 'store', s.name, 'store_code', s.code, 'received_at', m.created_at,
        'reference', m.reference, 'quantity', m.quantity,
        'supplier', (select su.name from public.suppliers su where su.id = core.batch_supplier(b.id))) order by m.created_at, s.code)
        from public.stock_batches b join public.stock_movements m on m.id = b.source_movement_id join public.stores s on s.id = b.store_id
       where b.id = any (v_roots)), '[]'::jsonb),
    'batches', coalesce((select jsonb_agg(jsonb_build_object(
        'batch_id', b.id, 'store_id', s.id, 'store', s.name, 'store_code', s.code, 'store_kind', s.kind,
        'influx_id', (select m.influx_id from public.stock_batches r join public.stock_movements m on m.id = r.source_movement_id
                       where r.id = coalesce(b.origin_batch_id, b.id)),
        'sent_on', b.origin_batch_id is not null, 'received_at', b.received_at, 'quantity_received', b.quantity_received,
        'quantity_left', b.quantity_left, 'held', b.held, 'status', b.status, 'status_reason', b.status_reason, 'status_at', b.status_at,
        'status_by_name', (select coalesce(nullif(btrim(pr.full_name), ''), 'An admin') from public.profiles pr where pr.id = b.status_by))
        order by b.origin_batch_id is not null, s.kind desc, s.code, b.received_at)
        from public.stock_batches b join public.stores s on s.id = b.store_id where b.id = any (v_ids)), '[]'::jsonb),
    'on_the_way', coalesce((select jsonb_agg(jsonb_build_object(
        'transfer_id', t.id, 'transfer_number', t.transfer_number, 'from', sf.name, 'to', st.name, 'units', tb.quantity_left, 'sent_at', t.sent_at)
        order by t.sent_at)
        from public.stock_transfer_batches tb join public.stock_transfer_lines l on l.id = tb.line_id join public.stock_transfers t on t.id = l.transfer_id
        join public.stores sf on sf.id = t.from_store_id join public.stores st on st.id = t.to_store_id
       where tb.from_batch_id = any (v_ids) and tb.quantity_left > 0 and l.quantity_received is null), '[]'::jsonb),
    -- Arrived before 0195 without a code or an expiry: in that store's "no batch" pool, mixed with its other stock.
    'mixed', coalesce((select jsonb_agg(jsonb_build_object(
        'transfer_id', t.id, 'transfer_number', t.transfer_number, 'to_store_id', st.id, 'to', st.name, 'units', tb.quantity - tb.quantity_left,
        'arrived_at', l.received_at) order by l.received_at)
        from public.stock_transfer_batches tb join public.stock_transfer_lines l on l.id = tb.line_id join public.stock_transfers t on t.id = l.transfer_id
        join public.stores st on st.id = t.to_store_id
       where tb.from_batch_id = any (v_ids) and tb.quantity > tb.quantity_left and tb.batch_code is null and tb.expiry_date is null
         and not exists (select 1 from public.stock_batches fb join public.stock_batches x on x.origin_batch_id = coalesce(fb.origin_batch_id, fb.id)
                          where fb.id = tb.from_batch_id and x.store_id = t.to_store_id)), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', o.order_id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel, 'placed_at', o.placed_at,
        'delivered_at', o.delivered_at, 'units', o.units, 'item', o.item, 'store', s.name, 'store_code', s.code,
        'customer', pr.full_name, 'phone', pr.phone,
        'told_at', ro.told_at, 'message_status', ns.status, 'sms', ns.sms,
        'ticket_id', ro.ticket_id, 'ticket_number', tk.ticket_number, 'ticket_status', tk.status,
        'refunded', (select coalesce(sum(sr.amount), 0) from public.support_refunds sr where sr.order_id = o.order_id and sr.ticket_id = ro.ticket_id))
        order by o.placed_at desc)
        from core.recall_orders_of(v_ids, p_product_id) o
        join public.stores s on s.id = o.store_id
        left join public.profiles pr on pr.id = o.user_id
        left join public.recall_orders ro on ro.recall_id = p_recall and ro.order_id = o.order_id
        left join public.notify_sends ns on ns.id = ro.message_id
        left join public.support_tickets tk on tk.id = ro.ticket_id), '[]'::jsonb),
    'totals', jsonb_build_object(
      'deliveries', cardinality(v_roots),
      'stores', (select count(distinct b.store_id) from public.stock_batches b where b.id = any (v_ids)),
      'in_sale', (select coalesce(sum(b.quantity_left), 0) from public.stock_batches b where b.id = any (v_ids) and b.status = 'active'),
      'held', (select coalesce(sum(b.held), 0) from public.stock_batches b where b.id = any (v_ids) and b.status = 'blocked'),
      'orders', (select count(*) from core.recall_orders_of(v_ids, p_product_id)),
      'customers', (select count(distinct o.user_id) from core.recall_orders_of(v_ids, p_product_id) o))
  );
end;
$$;

-- What an admin typed, made plain: the item (a loose size: its basin, where the stock is kept), and either one Influx ID
-- (letters and digits) or a range of India days (at most 92). BAD_PICK otherwise.
create or replace function core.recall_pick(p_product_id uuid, p_influx_id text, p_from date, p_to date,
                                            out product_id uuid, out influx_id text, out from_day date, out to_day date)
language plpgsql stable security definer set search_path = public as $$
begin
  product_id := coalesce((select s.basin_product_id from public.loose_size_of(p_product_id) s), p_product_id);
  if product_id is null or not exists (select 1 from public.products p where p.id = product_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  influx_id := nullif(core.plain_number(p_influx_id), '');
  if influx_id is not null then
    if influx_id !~ '^[A-Z0-9]{4,30}$' or p_from is not null or p_to is not null then
      raise exception 'BAD_PICK' using errcode = 'P0001';
    end if;
  elsif p_from is null or p_to is null or p_from > p_to or p_to - p_from > 92 then
    raise exception 'BAD_PICK' using errcode = 'P0001';
  end if;
  from_day := case when influx_id is null then p_from end;
  to_day := case when influx_id is null then p_to end;
end;
$$;

-- A product's deliveries to pick from (the last 120 days, newest first): each Influx ID, where and when, the bill.
create or replace function public.admin_recall_deliveries(p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_product uuid;
begin
  perform core.require_admin();
  v_product := coalesce((select s.basin_product_id from public.loose_size_of(p_product_id) s), p_product_id);
  return coalesce((select jsonb_agg(jsonb_build_object('influx_id', m.influx_id, 'store', s.name, 'store_code', s.code, 'received_at', m.created_at,
                                                       'reference', m.reference, 'quantity', m.quantity) order by m.created_at desc)
                     from (select * from public.stock_movements m
                            where m.product_id = v_product and m.kind = 'intake' and m.influx_id is not null
                              and m.created_at >= now() - interval '120 days'
                            order by m.created_at desc limit 200) m
                     join public.stores s on s.id = m.store_id), '[]'::jsonb);
end;
$$;

-- Step 1: what a pick reaches, before anything is done.
create or replace function public.admin_recall_find(p_product_id uuid, p_influx_id text default null, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  k record;
begin
  perform core.require_admin();
  select * into k from core.recall_pick(p_product_id, p_influx_id, p_from, p_to);
  return core.recall_view(k.product_id, k.influx_id, k.from_day, k.to_day);
end;
$$;

-- Blocks every batch of the recall still in sale, through admin_set_batch_status (the function a person uses on
-- Stock > Batches), under the admin. Returns the batches and units blocked.
create or replace function core.recall_block_batches(p_recall public.recalls)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b record;
  v_n integer := 0;
  v_units integer := 0;
  v_stores uuid[] := '{}';
begin
  for b in
    select x.id, x.store_id, x.quantity_left from public.stock_batches x
     where x.id in (select s.batch_id from core.recall_set(p_recall.product_id, p_recall.influx_id, p_recall.delivered_from, p_recall.delivered_to) s)
       and x.status = 'active'
     order by x.store_id, x.received_at, x.id
  loop
    perform public.admin_set_batch_status(b.id, 'block', 'Recall ' || p_recall.recall_number || ': ' || p_recall.reason);
    v_n := v_n + 1;
    v_units := v_units + b.quantity_left;
    if b.quantity_left > 0 and not b.store_id = any (v_stores) then
      v_stores := v_stores || b.store_id;
    end if;
  end loop;
  update public.recalls set units_blocked = units_blocked + v_units where id = p_recall.id;
  return jsonb_build_object('batches', v_n, 'units', v_units, 'stores', cardinality(v_stores));
end;
$$;

-- Step 2: block it everywhere in one action, with a reason. Returns the new recall's id. NOTHING_FOUND when the pick
-- reaches no delivery.
create or replace function public.admin_recall_block(p_product_id uuid, p_influx_id text, p_from date, p_to date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  k record;
  r public.recalls%rowtype;
  v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  v_done jsonb;
begin
  perform core.require_admin();
  if char_length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into k from core.recall_pick(p_product_id, p_influx_id, p_from, p_to);
  if not exists (select 1 from core.recall_set(k.product_id, k.influx_id, k.from_day, k.to_day)) then
    raise exception 'NOTHING_FOUND' using errcode = 'P0001';
  end if;
  insert into public.recalls (product_id, influx_id, delivered_from, delivered_to, reason, created_by)
  values (k.product_id, k.influx_id, k.from_day, k.to_day, v_reason, auth.uid())
  returning * into r;
  v_done := core.recall_block_batches(r);
  insert into public.recall_events (recall_id, kind, actor_id, details) values (r.id, 'blocked', auth.uid(), v_done);
  return r.id;
end;
$$;

-- Units that came in since (a sheet that was on the way): block them too. NOTHING_TO_BLOCK when none is in sale.
create or replace function public.admin_recall_block_rest(p_recall_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.recalls%rowtype;
  v_done jsonb;
begin
  perform core.require_admin();
  select * into r from public.recalls where id = p_recall_id for update;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_done := core.recall_block_batches(r);
  if (v_done->>'batches')::int = 0 then
    raise exception 'NOTHING_TO_BLOCK' using errcode = 'P0001';
  end if;
  insert into public.recall_events (recall_id, kind, actor_id, details) values (r.id, 'blocked_rest', auth.uid(), v_done);
  return public.admin_recall(r.id);
end;
$$;

-- The recalls, newest first.
create or replace function public.admin_recalls(p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'recall_number', r.recall_number, 'product', p.name, 'unit_label', p.unit_label, 'influx_id', r.influx_id,
      'from', r.delivered_from, 'to', r.delivered_to, 'reason', r.reason, 'units_blocked', r.units_blocked, 'created_at', r.created_at,
      'created_by_name', (select coalesce(nullif(btrim(pr.full_name), ''), 'An admin') from public.profiles pr where pr.id = r.created_by),
      'told', (select count(*) from public.recall_orders o where o.recall_id = r.id and o.told_at is not null),
      'tickets', (select count(*) from public.recall_orders o where o.recall_id = r.id and o.ticket_id is not null))
      order by r.created_at desc)
    from (select * from public.recalls order by created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200))) r
    join public.products p on p.id = r.product_id), '[]'::jsonb);
end;
$$;

-- The safety message for one order: [title, body, the SMS's item (at most 30 characters, DLT's limit)].
create or replace function core.recall_message(p_item text, p_order_number text, p_placed timestamptz)
returns text[] language sql stable set search_path = pg_catalog as $$
  select array[
    'Safety notice: please do not use this item',
    format('Please do not use %s from your order #%s of %s. We will refund it. Sorry for the trouble.',
           btrim(p_item), p_order_number, to_char(p_placed at time zone 'Asia/Kolkata', 'FMDD Mon')),
    btrim(left(regexp_replace(btrim(p_item), '[^ -~]', '', 'g'), 30))];
$$;

-- A recall's page: the recall, what it reaches now (as admin_recall_find, with each order's message and help
-- request), the message as it will read, and its log.
create or replace function public.admin_recall(p_recall_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.recalls%rowtype;
  v jsonb;
  o jsonb;
begin
  perform core.require_admin();
  select * into r from public.recalls where id = p_recall_id;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v := core.recall_view(r.product_id, r.influx_id, r.delivered_from, r.delivered_to, r.id);
  o := v->'orders'->0;
  return v || jsonb_build_object(
    'recall', to_jsonb(r) || jsonb_build_object(
      'created_by_name', (select coalesce(nullif(btrim(pr.full_name), ''), 'An admin') from public.profiles pr where pr.id = r.created_by)),
    'message', case when o is not null then jsonb_build_object(
      'title', (core.recall_message(o->>'item', o->>'order_number', (o->>'placed_at')::timestamptz))[1],
      'body', (core.recall_message(o->>'item', o->>'order_number', (o->>'placed_at')::timestamptz))[2],
      'to_tell', (select count(*) from jsonb_array_elements(v->'orders') x where x->>'told_at' is null),
      'sms_ready', (select m.dlt_template_id is not null from public.sms_messages m where m.kind = 'recall')) end,
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'details', e.details,
        'by', (select coalesce(nullif(btrim(pr.full_name), ''), 'An admin') from public.profiles pr where pr.id = e.actor_id)) order by e.created_at, e.id)
        from public.recall_events e where e.recall_id = r.id), '[]'::jsonb));
end;
$$;

-- Step 4: Send. One safety message to each order of the recall not told yet: kept in Account > Messages (kind recall,
-- opens the order) and handed to notify-order for the notification and the SMS, which reports both back
-- (notify_sends_delivered). NOTHING_TO_SEND when every order was told.
create or replace function public.admin_recall_send(p_recall_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.recalls%rowtype;
  o record;
  v_msg text[];
  v_id uuid;
  v_sends jsonb := '[]'::jsonb;
  v_n integer := 0;
begin
  perform core.require_admin();
  select * into r from public.recalls where id = p_recall_id for update;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  for o in
    select x.* from core.recall_orders_of(
             (select coalesce(array_agg(s.batch_id), '{}') from core.recall_set(r.product_id, r.influx_id, r.delivered_from, r.delivered_to) s),
             r.product_id) x
     where x.user_id is not null
       and not exists (select 1 from public.recall_orders ro where ro.recall_id = r.id and ro.order_id = x.order_id and ro.told_at is not null)
     order by x.placed_at
  loop
    v_msg := core.recall_message(o.item, o.order_number, o.placed_at);
    v_id := public.message_add(o.user_id, 'recall', v_msg[1], v_msg[2], o.order_id, null, false, o.store_id);
    insert into public.recall_orders (recall_id, order_id, user_id, message_id, told_by, told_at)
    values (r.id, o.order_id, o.user_id, v_id, auth.uid(), now())
    on conflict (recall_id, order_id) do update set user_id = excluded.user_id, message_id = excluded.message_id, told_by = excluded.told_by, told_at = excluded.told_at;
    v_sends := v_sends || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'user_id', o.user_id, 'kind', 'recall', 'title', v_msg[1], 'body', v_msg[2], 'order_id', o.order_id,
      'sms', jsonb_build_object('kind', 'recall', 'values', jsonb_build_array(v_msg[3], o.order_number))));
    v_n := v_n + 1;
    -- notify-order takes them 20 at a time (each a push and an SMS).
    if jsonb_array_length(v_sends) >= 20 then
      perform core.notify_post(jsonb_build_object('type', 'MESSAGE', 'sends', v_sends));
      v_sends := '[]'::jsonb;
    end if;
  end loop;
  if v_n = 0 then
    raise exception 'NOTHING_TO_SEND' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_sends) > 0 then
    perform core.notify_post(jsonb_build_object('type', 'MESSAGE', 'sends', v_sends));
  end if;
  insert into public.recall_events (recall_id, kind, actor_id, details) values (r.id, 'sent', auth.uid(), jsonb_build_object('orders', v_n));
  return jsonb_build_object('sent', v_n);
end;
$$;

-- Step 5: a quality help request per order of the recall that has none from it yet (or the order's open quality
-- request), with the recalled item on it, so support refunds it there through support_refund, its limits and
-- approvals. The customer sees one line; agents see the recall. NOTHING_TO_OPEN when every order has one.
create or replace function public.admin_recall_tickets(p_recall_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.recalls%rowtype;
  o record;
  v_ticket uuid;
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_pick text;
  v_new boolean;
  v_opened integer := 0;
  v_used integer := 0;
begin
  perform core.require_admin();
  select * into r from public.recalls where id = p_recall_id for update;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_pick := coalesce('delivery ' || r.influx_id, 'deliveries of ' || to_char(r.delivered_from, 'FMDD Mon') || ' to ' || to_char(r.delivered_to, 'FMDD Mon YYYY'));
  for o in
    select x.* from core.recall_orders_of(
             (select coalesce(array_agg(s.batch_id), '{}') from core.recall_set(r.product_id, r.influx_id, r.delivered_from, r.delivered_to) s),
             r.product_id) x
     where x.user_id is not null
       and not exists (select 1 from public.recall_orders ro where ro.recall_id = r.id and ro.order_id = x.order_id and ro.ticket_id is not null)
     order by x.placed_at
  loop
    select * into v_order from public.orders where id = o.order_id;
    select t.id into v_ticket from public.support_tickets t
     where t.order_id = o.order_id and t.category = 'quality' and t.status not in ('resolved', 'closed')
     order by t.created_at desc limit 1;
    if v_ticket is null then
      insert into public.support_tickets (ticket_number, user_id, order_id, category, priority, source, first_response_due, created_by)
      values (core.next_document_number(coalesce(v_order.brand_id, public.default_brand_id()), 'ticket'), o.user_id, o.order_id, 'quality', 'high', 'app',
              now() + make_interval(mins => coalesce(v_settings.first_response_minutes, 30)), auth.uid())
      returning id into v_ticket;
      v_opened := v_opened + 1;
      v_new := true;
    else
      v_used := v_used + 1;
      v_new := false;
    end if;
    insert into public.support_ticket_items (ticket_id, order_item_id, quantity)
    select v_ticket, i.id, i.quantity from public.order_items i
     where i.id = any (o.order_item_ids)
       and not exists (select 1 from public.support_ticket_items x where x.ticket_id = v_ticket and x.order_item_id = i.id);
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
    values (v_ticket, auth.uid(), 'system', format('%s from this order was recalled for your safety. Please do not use it. We will refund it here.', o.item), false),
           (v_ticket, auth.uid(), 'system', format('Recall %s: %s unit(s) of %s from %s. Reason: %s. Refund it with the usual refund (its limits and approvals apply).',
                                                   r.recall_number, o.units, o.item, v_pick, r.reason), true);
    perform public.support_log(v_ticket, case when v_new then 'opened' else 'recall' end,
                               jsonb_build_object('source', 'recall', 'category', 'quality', 'recall', r.recall_number));
    insert into public.recall_orders (recall_id, order_id, user_id, ticket_id, ticket_by, ticket_at)
    values (r.id, o.order_id, o.user_id, v_ticket, auth.uid(), now())
    on conflict (recall_id, order_id) do update set ticket_id = excluded.ticket_id, ticket_by = excluded.ticket_by, ticket_at = excluded.ticket_at;
  end loop;
  if v_opened + v_used = 0 then
    raise exception 'NOTHING_TO_OPEN' using errcode = 'P0001';
  end if;
  insert into public.recall_events (recall_id, kind, actor_id, details)
  values (r.id, 'tickets', auth.uid(), jsonb_build_object('opened', v_opened, 'existing', v_used));
  return jsonb_build_object('opened', v_opened, 'existing', v_used);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The two SMS texts (the owner submits them to DLT; each is sent only once it has its template ID)
-- ---------------------------------------------------------------------------------------------
alter table public.sms_messages drop constraint sms_messages_kind_check;
alter table public.sms_messages add constraint sms_messages_kind_check
  check (kind in ('login_otp', 'order_placed', 'out_for_delivery', 'delivered', 'refund_done', 'waitlist_open', 'business_open',
                  'recall', 'refund_instant'));
insert into public.sms_messages (kind, position, name, body, variables) values
  ('recall', 8, 'Recall safety notice',
   'RationMart safety notice: please do not use {#var#} from your order {#var#}. We will refund it. Details are in the RationMart app.',
   array['The item (up to 30 characters)', 'The order number']),
  ('refund_instant', 9, 'Refund done in minutes (small refunds in minutes)',
   'RationMart: the refund of Rs {#var#} for your order {#var#} is done. It should reach you in minutes.',
   array['The amount in rupees', 'The order number'])
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 5. Point 216: small refunds in minutes (built, kept Off)
-- ---------------------------------------------------------------------------------------------
create table public.instant_refund_settings (
  id boolean primary key default true check (id),
  -- Off: nothing changes for anyone (the owner, 6 Dec 2026: "build this, but keep it off").
  is_on boolean not null default false,
  -- Refunds up to this (paise) go at the instant speed; bigger ones at standard speed. ₹500 to start.
  max_paise bigint not null default 50000 check (max_paise between 100 and 500000),
  -- The gateway's fee for one instant refund (paise), a cost line in Reports > Margin. 0 until Cashfree confirms it.
  fee_paise bigint not null default 0 check (fee_paise between 0 and 10000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.instant_refund_settings (id) values (true);
alter table public.instant_refund_settings enable row level security;  -- read through the functions below
revoke all on table public.instant_refund_settings from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.instant_refund_settings
  for each row execute function core.log_setting_change('instant_refunds');
comment on table public.instant_refund_settings is 'Small refunds in minutes (0195, point 216): the switch (Off), up to how much, and the instant fee (Console > Settings).';

-- Each refund's speed, chosen when it is queued: instant or standard while the rule is On; empty while Off (each
-- gateway as before). instant_fee: the fee set when it was queued (a later change of the setting does not rewrite it).
alter table public.refunds
  add column speed text check (speed in ('instant', 'standard')),
  add column instant_fee bigint check (instant_fee >= 0);
comment on column public.refunds.speed is 'recall build (0195, point 216): instant or standard when Small refunds in minutes was On as it was queued; null: Off (Cashfree STANDARD, Razorpay optimum, as before).';

create or replace function core.instant_refund_settings()
returns public.instant_refund_settings language sql stable security definer set search_path = public as $$
  select s from public.instant_refund_settings s where s.id;
$$;

-- The speed of a refund being queued, from its amount (a fixed rule, not AI). Customers' orders only, not B2B.
create or replace function core.refund_speed_pick()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.instant_refund_settings%rowtype := core.instant_refund_settings();
begin
  if new.speed is null and coalesce(v.is_on, false)
     and exists (select 1 from public.payments p join public.orders o on o.id = p.order_id
                  where p.id = new.payment_id and o.channel is distinct from 'b2b') then
    new.speed := case when new.amount <= v.max_paise then 'instant' else 'standard' end;
  end if;
  if new.speed = 'instant' then
    new.instant_fee := coalesce(new.instant_fee, v.fee_paise, 0);
  else
    new.instant_fee := null;
  end if;
  return new;
end;
$$;
create trigger refunds_speed before insert on public.refunds
  for each row execute function core.refund_speed_pick();

-- Settings > Prices and money > Small refunds in minutes: the rule, whether its SMS can go, the last 30 days.
create or replace function public.admin_instant_refunds()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(s) - 'id' - 'updated_by'
            || jsonb_build_object(
                 'updated_by_name', (select coalesce(nullif(btrim(p.full_name), ''), 'An admin') from public.profiles p where p.id = s.updated_by),
                 'sms_ready', (select m.dlt_template_id is not null from public.sms_messages m where m.kind = 'refund_instant'),
                 'last_30_days', (select jsonb_build_object('instant', count(*) filter (where r.speed = 'instant'),
                                                            'standard', count(*) filter (where r.speed = 'standard'),
                                                            'fees', coalesce(sum(r.instant_fee) filter (where r.speed = 'instant' and r.status = 'processed'), 0))
                                    from public.refunds r where r.created_at >= now() - interval '30 days'))
            from public.instant_refund_settings s where s.id);
end;
$$;

-- Only the values sent change; a value outside its range is refused (BAD_SETTINGS). Logged (settings log).
create or replace function public.admin_set_instant_refunds(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.instant_refund_settings%rowtype := core.instant_refund_settings();
begin
  perform core.require_admin();
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' or v.id is null then
    raise exception 'BAD_SETTINGS' using errcode = 'P0001';
  end if;
  begin
    v.is_on := coalesce((p_settings->>'is_on')::boolean, v.is_on);
    v.max_paise := coalesce((p_settings->>'max_paise')::bigint, v.max_paise);
    v.fee_paise := coalesce((p_settings->>'fee_paise')::bigint, v.fee_paise);
    update public.instant_refund_settings set is_on = v.is_on, max_paise = v.max_paise, fee_paise = v.fee_paise, updated_at = now(), updated_by = auth.uid()
     where id and (is_on, max_paise, fee_paise) is distinct from (v.is_on, v.max_paise, v.fee_paise);
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_SETTINGS' using errcode = 'P0001';
  end;
  return public.admin_instant_refunds();
end;
$$;

-- The payments worker: the gateway took an instant refund at standard speed (the payment method has no instant
-- refunds): the refund is standard (no fee; the order page and the SMS say so). Returns whether it changed.
create or replace function public.record_refund_speed(p_refund_id uuid, p_speed text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if p_speed is distinct from 'standard' then
    return false;
  end if;
  update public.refunds set speed = 'standard', instant_fee = null, updated_at = now() where id = p_refund_id and speed = 'instant';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- As 0065, with each refund's speed (null: the rule Off, each gateway as before).
drop function public.claim_due_refunds(integer);
create function public.claim_due_refunds(p_limit integer default 10)
returns table (refund_id uuid, payment_id uuid, provider text, provider_order_id text, provider_payment_id text, amount bigint, order_id uuid, attempts integer, speed text)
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
    returning r.id, r.payment_id, r.amount, r.attempts, r.speed
  )
  select c.id, c.payment_id, p.provider, p.provider_order_id, p.provider_payment_id, c.amount, p.order_id, c.attempts, c.speed
    from claimed c join public.payments p on p.id = c.payment_id;
end;
$$;

-- As 0111; an instant refund's SMS says it should reach the customer in minutes, once that text has its DLT template
-- ID (until then the usual "Refund done" goes).
create or replace function public.refunds_sms()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  if new.status = 'processed' and old.status is distinct from 'processed' then
    select x.id, x.user_id, x.order_number into o from public.payments p join public.orders x on x.id = p.order_id where p.id = new.payment_id;
    if found then
      perform core.notify_post(jsonb_build_object(
        'type', 'SMS',
        'kind', case when new.speed = 'instant' and (select m.dlt_template_id from public.sms_messages m where m.kind = 'refund_instant') is not null
                     then 'refund_instant' else 'refund_done' end,
        'user_id', o.user_id, 'order_id', o.id,
        'values', jsonb_build_array(core.sms_rupees(new.amount), o.order_number)));
    end if;
  end if;
  return null;
end;
$$;


-- ---------------------------------------------------------------------------------------------
-- 6. Replaced: the order page's refund lines, Reports > Margin, the ready features
-- ---------------------------------------------------------------------------------------------
-- As 0161, each refund line with its speed (instant: "should reach you in minutes" on the order page).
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
  v_small bigint;
  v_bagpart bigint;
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
           order by core.gstin_state_rank(coalesce(r.state_code, left(r.number, 2)), o.address_snapshot->>'state', e.state_code), r.valid_from desc
           limit 1) as gstin,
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
  -- 0141: the fees other than delivery in their parts: the small cart fee, carry bags and (an
  -- order from before, or a hand edit) the rest as the handling fee. All keep kind 'handling', so
  -- app versions from before still add them up; part and label name them.
  v_small := least(greatest(o.small_order_fee, 0), greatest(o.handling_fee, 0));
  v_bagpart := least(greatest(o.bag_fee, 0), greatest(o.handling_fee, 0) - v_small);
  select coalesce(jsonb_agg(jsonb_build_object('kind', f.kind, 'part', f.part, 'label', f.label, 'amount', f.amount,
                                               'gst_rate', case when f.kind <> 'other' then 18 end,
                                               'taxable_value', case when f.kind <> 'other' then round(f.amount * 100.0 / 118)::bigint end,
                                               'tax', case when f.kind <> 'other' then f.amount - round(f.amount * 100.0 / 118)::bigint end)
                            order by f.ord), '[]'::jsonb)
    into v_fees
    from (values (1, 'delivery', null::text, 'Delivery fee', o.delivery_fee),
                 (2, 'handling', 'small_cart', 'Small cart fee', v_small),
                 (3, 'handling', 'bags', 'Carry bags', v_bagpart),
                 (4, 'handling', null, 'Handling fee', o.handling_fee - v_small - v_bagpart),
                 (5, 'other', null, 'Other charges', v_other)) f(ord, kind, part, label, amount)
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
    -- 0161: a failed refund stays, marked failed and not counted; one paid by transfer shows as done.
    select case when f.status = 'processed' then coalesce(f.processed_at, f.created_at)
                when f.status = 'paid_outside' then coalesce(f.resolved_at, f.created_at) else f.created_at end as at, 'refund' as kind,
           'Refund: ' || case when ad.note is not null then regexp_replace(ad.note, '^₹[0-9.,]+ refunded: ', '')
                              when t.ticket_number is not null then 'help request #' || t.ticket_number
                              when f.reason ~ '^Support ' then 'help request #' || substr(f.reason, 9)
                              else coalesce(nullif(trim(f.reason), ''), 'refund') end as label,
           f.amount + case when f.status = 'failed' then 0 else wp.amount end as amount,
           case when f.status = 'paid_outside' then 'manual' else 'original' end as dest, p.method::text as method,
           case when f.status in ('processed', 'paid_outside') then 'done' when f.status = 'failed' then 'failed' else 'on_the_way' end as state,
           f.status <> 'failed' as counts, -1 as sign, case when f.status = 'failed' then 0 else wp.amount end as wallet_part,
           -- recall build (0195, point 216): instant or standard (null: as before, the rule Off).
           f.speed
      from public.refunds f
      join public.payments p on p.id = f.payment_id
      cross join lateral (select coalesce(sum(w.amount), 0)::bigint as amount from public.wallet_transactions w
                           where w.split_refund_id = f.id and w.order_id = o.id and w.kind = 'refund' and w.amount > 0) wp
      left join public.order_adjustments ad on ad.refund_id = f.id
      left join public.support_refunds sr on sr.refund_id = f.id
      left join public.support_tickets t on t.id = sr.ticket_id
     where p.order_id = o.id
    union all
    -- Back to the RATION wallet (the wallet line's note says why), unless it is in a refund above.
    select w.created_at, 'refund',
           'Refund: ' || case when w.note ~ '^₹[0-9.,]+ refunded: ' then regexp_replace(w.note, '^₹[0-9.,]+ refunded: ', '')
                              when w.note ~ '^Support ' then 'help request #' || substr(w.note, 9)
                              else coalesce(nullif(trim(w.note), ''), 'refund') end,
           w.amount, 'wallet', null, 'done', true, -1, 0, null::text
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.kind = 'refund' and w.amount > 0
       and not exists (select 1 from public.refunds f2 join public.payments p2 on p2.id = f2.payment_id
                        where f2.id = w.split_refund_id and p2.order_id = o.id and f2.status <> 'failed')
    union all
    -- Taken from the wallet for this order besides paying for it (a failed delivery's penalty).
    select w.created_at, 'charge', coalesce(nullif(trim(w.note), ''), 'Charge'), -w.amount, 'wallet', null, 'done', true, 1, 0, null::text
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.amount < 0 and w.kind not in ('order_debit', 'dues')
    union all
    -- Help-request refunds paid outside the app, and refund coupons.
    select sr.created_at, case when sr.destination = 'coupon' then 'coupon' else 'refund' end,
           case when sr.destination = 'coupon' then 'Refund coupon ' || coalesce(c.code, '') || ': help request #' || t.ticket_number
                else 'Refund: help request #' || t.ticket_number || ', paid outside the app' end,
           sr.amount, sr.destination, null, 'done', sr.destination = 'manual', -1, 0, null::text
      from public.support_refunds sr
      join public.support_tickets t on t.id = sr.ticket_id
      left join public.coupons c on c.id = sr.coupon_id
     where sr.order_id = o.id and sr.destination in ('manual', 'coupon')
    union all
    -- A failed delivery's charge (0073): kept from the refund (already in it), paid since, still
    -- due, or waived.
    select d.created_at, 'charge', 'Failed delivery charge, kept from the refund', d.from_refund, null, null, 'done', false, 1, 0, null::text
      from public.customer_dues d where d.order_id = o.id and d.from_refund > 0
    union all
    select coalesce(d.settled_at, d.created_at), case d.status when 'paid' then 'charge' when 'open' then 'owed' else 'waived' end,
           case d.status when 'paid' then 'Failed delivery charge paid' when 'open' then 'Failed delivery charge still due' else 'Failed delivery charge waived' end,
           d.owed, null, null, 'done', d.status = 'paid', 1, 0, null::text
      from public.customer_dues d where d.order_id = o.id and d.owed > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'label', a.label, 'amount', a.amount, 'to', a.dest, 'method', a.method,
                                               'state', a.state, 'counts', a.counts, 'sign', a.sign, 'at', a.at, 'wallet_part', a.wallet_part,
                                               'speed', a.speed)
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

-- As 0161, with the instant refunds' fees (point 216) per location: instant_refunds, instant_refund_fees.
create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return (
    with o as (
      select o.* from public.orders o
       where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), lines as (
      select o.store_id, i.product_id, i.quantity, i.line_total, c.unit_cost
        from o join public.order_items i on i.order_id = o.id
        left join public.order_item_costs c on c.order_item_id = i.id
       where i.quantity > 0
    ), refunds as (
      select o.store_id,
             coalesce(sr.amount, 0) + coalesce(rf.amount, 0) as amount
        from o
        left join (select order_id, sum(amount) as amount from public.support_refunds where order_id is not null group by 1) sr on sr.order_id = o.id
        left join (select p.order_id, sum(r.amount) as amount from public.refunds r join public.payments p on p.id = r.payment_id
                    where r.status = 'processed' and not exists (select 1 from public.support_refunds x where x.refund_id = r.id)
                      and not exists (select 1 from public.order_adjustments a where a.refund_id = r.id) group by 1) rf on rf.order_id = o.id
    ), writeoffs as (
      -- Not about orders: none with p_only.
      select m.store_id, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, sum(-m.quantity)::int as units
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind = 'damage' and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
         and p_only is null
       group by m.store_id
    ), failed as (
      select f.store_id, count(*) as orders, sum(f.order_total) as value
        from public.failed_deliveries f
       where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)
         and public.report_order_passes(f.order_id, p_exclude, p_only)
       group by f.store_id
    ), instant as (
      -- recall build (0195, point 216): the gateway's fee kept on each instant refund done in the period, by the order's store.
      select o2.store_id, count(*) as refunds, coalesce(sum(r.instant_fee), 0) as fees
        from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o2 on o2.id = p.order_id
       where r.speed = 'instant' and r.status = 'processed'
         and coalesce(r.processed_at, r.created_at) >= v_from and coalesce(r.processed_at, r.created_at) < v_to
         and (p_store_id is null or o2.store_id = p_store_id)
         and public.report_order_passes(o2.id, p_exclude, p_only)
       group by o2.store_id
    ), oa as (
      select store_id, count(*) as orders, sum(delivery_fee + handling_fee) as fees, sum(tip) as tips, sum(discount) as discounts from o group by store_id
    ), la as (
      select store_id, sum(line_total) as item_sales, sum(line_total) filter (where unit_cost is not null) as costed_sales,
             sum(unit_cost * quantity) filter (where unit_cost is not null) as cogs
        from lines group by store_id
    ), ra as (
      select store_id, sum(amount) as amount from refunds group by store_id
    ), tp as (
      -- 0141: true profit per order (core.order_true_profit).
      select p.* from core.order_true_profit((select coalesce(array_agg(o.id), '{}') from o)) p
    ), tpa as (
      select store_id, sum(profit)::bigint as profit, count(*) filter (where not cost_known)::integer as cost_unknown from tp group by store_id
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             coalesce(oa.orders, 0) as orders, coalesce(la.item_sales, 0) as item_sales, coalesce(la.costed_sales, 0) as costed_sales,
             coalesce(la.cogs, 0) as cogs, coalesce(oa.fees, 0) as fees, coalesce(oa.tips, 0) as tips, coalesce(oa.discounts, 0) as discounts,
             coalesce(ra.amount, 0) as refunds, coalesce(w.value, 0) as write_offs, coalesce(fd.orders, 0) as failed_orders, coalesce(fd.value, 0) as served_no_income,
             coalesce(tpa.profit, 0) as true_profit, coalesce(tpa.cost_unknown, 0) as profit_cost_unknown,
             coalesce(ir.refunds, 0) as instant_refunds, coalesce(ir.fees, 0) as instant_refund_fees
        from public.stores s
        left join oa on oa.store_id = s.id
        left join la on la.store_id = s.id
        left join ra on ra.store_id = s.id
        left join writeoffs w on w.store_id = s.id
        left join failed fd on fd.store_id = s.id
        left join tpa on tpa.store_id = s.id
        left join instant ir on ir.store_id = s.id
       where (p_store_id is null or s.id = p_store_id)
    ), items as (
      select l.product_id, sum(l.quantity)::int as units, sum(l.line_total) as sales, sum(l.unit_cost * l.quantity) as cost,
             sum(l.line_total) - sum(l.unit_cost * l.quantity) as margin
        from lines l where l.unit_cost is not null group by l.product_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object(
          'store_id', ps.store_id, 'name', ps.name, 'code', ps.code, 'kind', ps.kind, 'orders', ps.orders,
          'item_sales', ps.item_sales, 'cogs', ps.cogs, 'gross_margin', ps.costed_sales - ps.cogs,
          'margin_pct', case when ps.costed_sales > 0 then round((ps.costed_sales - ps.cogs) * 100.0 / ps.costed_sales, 1) end,
          'cost_coverage_pct', case when ps.item_sales > 0 then round(ps.costed_sales * 100.0 / ps.item_sales, 1) end,
          'fees', ps.fees, 'tips', ps.tips, 'discounts', ps.discounts, 'refunds', ps.refunds, 'write_offs', ps.write_offs,
          'failed_orders', ps.failed_orders, 'served_no_income', ps.served_no_income,
          'true_profit', ps.true_profit, 'profit_cost_unknown', ps.profit_cost_unknown,
          'instant_refunds', ps.instant_refunds, 'instant_refund_fees', ps.instant_refund_fees,
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0 or ps.failed_orders > 0 or ps.instant_refunds > 0), '[]'::jsonb),
      -- 0141: one row per delivered order, lowest true profit first (at most 2000; orders_count says how many).
      'orders_count', (select count(*) from tp),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'order_id', t.order_id, 'order_number', t.order_number, 'store_id', t.store_id, 'store_code', st.code, 'channel', t.channel,
          'delivered_at', t.delivered_at, 'items', t.items, 'fees', t.fees, 'bag_charge', t.bag_charge, 'discount', t.discount,
          'item_cost', t.item_cost, 'cost_known', t.cost_known, 'delivery_cost', t.delivery_cost, 'shared_trip', t.shared_trip,
          'bag_cost', t.bag_cost, 'gst', t.sale_gst - t.cost_gst, 'profit', t.profit) order by t.profit, t.delivered_at)
          from (select * from tp order by profit, delivered_at limit 2000) t join public.stores st on st.id = t.store_id), '[]'::jsonb),
      'top_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                 'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin desc)
                               from (select * from items order by margin desc limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb),
      'bottom_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                    'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin)
                                  from (select * from items order by margin limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb)
    )
  );
end;
$$;

-- As 0191, with instant_refund_settings.is_on added as a ready feature (marked).
create or replace function core.setup_switches()
returns table (key text, table_name text, column_name text, feature boolean, label text, does text, href text)
language sql immutable as $$
  select x.table_name || '.' || x.column_name, x.table_name, x.column_name, x.feature, x.label, x.does, x.href
    from (values
      -- Ready features: listed on the card while Off.
      ('b2b_auto_price_settings', 'enabled', true, 'Automatic B2B prices',
       'Sets the wholesale shops'' loose staples and vegetables from the government''s mandi and retail prices every hour; a move over 30 % waits for you.',
       '/settings#b2b-auto-prices'),
      ('busy_rules', 'is_on', true, 'When riders are busy',
       'Stretches the 10-minute promise, or pauses new 10-minute orders, when a store has too many open orders per rider online.',
       '/riders/rules'),
      -- sources build (0190, point 152): built and kept Off; turning it on is the owner's To-do (review, S).
      ('welcome_rules', 'per_home_on', true, 'One welcome offer per home',
       'Refuses the welcome coupon and the referral reward to a second account at the same home (the same map spot and flat), with a list of refusals an admin may allow.',
       '/settings#welcome-per-home'),
      -- recall build (0195, point 216): built and kept Off; turning it on is the owner's To-do (review, S).
      ('instant_refund_settings', 'is_on', true, 'Small refunds in minutes',
       'Sends refunds up to the amount set (Rs 500 to start) at the gateway''s instant speed, so they reach the customer in minutes; the gateway''s fee is a cost line in Reports > Margin.',
       '/settings#instant-refunds'),
      ('notify_settings', 'is_on', true, 'Reminders to customers',
       'Sends each customer a reminder when an item they buy often is due again (the reminders'' sender).',
       '/notifications'),
      ('reviewer_login_settings', 'is_on', true, 'Reviewer logins and the demo store',
       'Lets the app stores'' reviewers log in with a fixed code and order from the demo store.',
       '/settings#reviewer-logins'),
      ('wallet_settings', 'is_on', true, 'Wallet',
       'Customers see and spend their RATION wallet; refunds can go to it.',
       '/settings#wallet'),
      ('app_download_settings', 'is_on', true, 'Get the app on the website',
       'Shows a "Get the app" button and a weekly popup on the website, with the link to the customer app.',
       '/settings#app-download'),
      ('ordering_settings', 'customer_ordering_open', true, 'Customers can order',
       'Opens ordering to customers in the app and on the website (the owner''s switch).',
       '/settings#owner'),
      ('payment_settings', 'online_on', true, 'Pay online',
       'Customers pay online (UPI, cards, net banking) at checkout.',
       '/settings#payment-options'),
      ('payment_settings', 'cod_on', true, 'Pay on delivery',
       'Customers pay the rider in cash or UPI at the door.',
       '/settings#payment-options'),
      ('standing_settings', 'is_on', true, 'Standing orders made ahead',
       'Makes businesses'' standing orders ahead of their day, so stock and riders are planned.',
       '/settings#standing-orders'),
      ('stock_level_settings', 'alerts_on', true, 'Low-stock alerts',
       'Alerts the store and admins when an item falls to its stock level.',
       '/settings#low-stock-levels'),
      ('delivery_rules', 'group_on', true, 'Grouping orders on one trip',
       'Lets a rider take nearby 10-minute orders together on one trip.',
       '/riders/rules'),
      -- twoday build (0194, point 217): built and kept Off; turning it on is the owner's To-do (review, S).
      ('two_day_rules', 'slot_change_on', true, '2-day: change the slot once, and deliver again',
       'Lets a 2-day customer move their order to another free slot once, until the cut-off, and, when nobody was home, choose another slot for the redelivery fee instead of the failed-delivery charge.',
       '/riders/rules#two-day-customers'),
      -- Not features: choices within a feature, or a mode that is Off on purpose.
      ('ai_features', 'keep_for_training', false, 'Keep AI requests for training', 'A per-feature privacy choice of the owner (DPDP), not a feature.', null),
      ('combo_names', 'active', false, 'A combo''s name in use', 'One row''s choice on Home rows.', null),
      ('door_rules', 'code_b2b', false, 'Delivery code for B2B orders', 'A rule within At the door.', null),
      ('home_row_settings', 'because_on', false, 'Home row: because you bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'big_packs_on', false, 'Home row: big packs', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'brands_on', false, 'Home row: brands', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'combos_on', false, 'Home row: combos', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'deals_on', false, 'Home row: deals', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'different_on', false, 'Home row: something different', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'fresh_on', false, 'Home row: fresh', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'new_on', false, 'Home row: new', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'recent_on', false, 'Home row: recently bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'regional_on', false, 'Home row: regional', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'top_up_on', false, 'Home row: top up', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'trending_on', false, 'Home row: trending', 'A choice of what the home screen shows.', null),
      ('morning_settings', 'end_message_on', false, 'Morning deliveries: the end message', 'A choice within morning deliveries.', null),
      ('notify_settings', 'group_items', false, 'Reminders: group items', 'A rule within the reminders.', null),
      ('notify_settings', 'no_same_hook', false, 'Reminders: no same hook twice', 'A rule within the reminders.', null),
      ('notify_settings', 'pack_adjust', false, 'Reminders: adjust for pack size', 'A rule within the reminders.', null),
      ('notify_settings', 'skip_offers_off', false, 'Reminders: skip customers with offers off', 'A rule within the reminders.', null),
      ('notify_settings', 'store_hours_only', false, 'Reminders: store hours only', 'A rule within the reminders.', null),
      ('opening_soon_settings', 'is_on', false, 'Opening soon', 'The before-opening mode: Off once the first store opens, on purpose.', null),
      ('payment_settings', 'card_on', false, 'Pay online: cards', 'A method within Pay online.', null),
      ('payment_settings', 'netbanking_on', false, 'Pay online: net banking', 'A method within Pay online.', null),
      ('payment_settings', 'upi_on', false, 'Pay online: UPI', 'A method within Pay online.', null),
      ('pricing_settings', 'staples_never_surged', false, 'Staples never surged', 'A rule within the price guard.', null),
      ('server_settings', 'laptop_ai_rule', false, 'The laptop rule for AI buttons', 'A rule within the cloud server.', null),
      ('support_settings', 'approve_full_order', false, 'Approval for a whole order''s refund', 'A rule within support limits.', null),
      -- search build (0191): Customer words now write the settings log, so their one true/false column is listed here.
      ('search_words', 'show_as_name', false, 'A customer word shown as the name', 'One word''s choice in Customer words.', null)
    ) as x (table_name, column_name, feature, label, does, href);
$$;

-- Reports > Margin: how the new cost line is worked out ("How these figures are worked out").
insert into public.metric_definitions (key, name, definition) values
  ('instant_refund_fees', 'Instant refund fees', 'Small refunds in minutes (Settings): the gateway''s fee for each refund sent at the instant speed and confirmed in the period (by the gateway''s confirmation), at the fee set when the refund was queued. A cost, counted by the order''s location.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (as in 0062: nothing without a login; the helpers for the database only)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.recall_set(uuid, text, date, date), core.recall_orders_of(uuid[], uuid),
  core.recall_view(uuid, text, date, date, uuid), core.recall_pick(uuid, text, date, date), core.recall_block_batches(public.recalls),
  core.recall_message(text, text, timestamptz), core.instant_refund_settings(), core.refund_speed_pick()
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_recall_deliveries(uuid), public.admin_recall_find(uuid, text, date, date),
  public.admin_recall_block(uuid, text, date, date, text), public.admin_recall_block_rest(uuid), public.admin_recalls(integer),
  public.admin_recall(uuid), public.admin_recall_send(uuid), public.admin_recall_tickets(uuid),
  public.admin_instant_refunds(), public.admin_set_instant_refunds(jsonb)
  from public, anon, service_role;
grant execute on function public.admin_recall_deliveries(uuid), public.admin_recall_find(uuid, text, date, date),
  public.admin_recall_block(uuid, text, date, date, text), public.admin_recall_block_rest(uuid), public.admin_recalls(integer),
  public.admin_recall(uuid), public.admin_recall_send(uuid), public.admin_recall_tickets(uuid),
  public.admin_instant_refunds(), public.admin_set_instant_refunds(jsonb)
  to authenticated;
revoke execute on function public.record_refund_speed(uuid, text), public.claim_due_refunds(integer) from public, anon, authenticated;
grant execute on function public.record_refund_speed(uuid, text), public.claim_due_refunds(integer) to service_role;
-- stock_pool, refunds_sms, order_bill, report_admin_margin_report_core and core.setup_switches keep their grants
-- (replaced in place); core.transfer_arrive is revoked again above.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.admin_recall_find(uuid, text, date, date), public.admin_recall_block(uuid, text, date, date, text),
             public.admin_recall_block_rest(uuid), public.admin_recall_send(uuid), public.admin_recall_tickets(uuid), public.admin_recall(uuid),
             public.admin_recalls(integer), public.admin_recall_deliveries(uuid), public.admin_set_instant_refunds(jsonb),
             public.admin_instant_refunds(), public.record_refund_speed(uuid, text), public.claim_due_refunds(integer) from ai_service';
  end if;
end $$;
