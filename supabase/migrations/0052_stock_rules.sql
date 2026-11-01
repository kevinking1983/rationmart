-- 0052: stock rules (owner's decisions, Nov 2026). The same in production and the test system.
--
-- * Influx IDs: every supplier delivery (intake line) and every opening-stock line gets an ID,
--   IN-<store code>-<YYMM>-<number> (per store and month of the line, from core.influx_series;
--   four digits, more once a month passes 9999). Each such line now gets its own batch
--   (stock_batches.source_movement_id), so a sale line names, through its batch allocation, the
--   deliveries it was taken from. Existing lines get IDs in date order; batches that already came
--   from a single delivery are linked to it (units in an item's "no batch" pool stay without one).
-- * New kinds of stock line: failed_return (in, back after a failed delivery), delivery_lost (out,
--   lost in delivery), missing_return (in, missing from a delivered order: it never left the
--   store), all three naming the order; stock_lost (out) and stock_found (in), naming the ticket.
--   Lines made from a ticket also carry stock_movements.ticket_id.
-- * Support tickets no longer change orders: support_propose_order_edit, support_withdraw_order_edit
--   and admin_decide_order_edit go; changes still waiting are withdrawn. Old rows stay readable.
-- * Three requests from a ticket, decided by an admin in Approvals (support_approvals.kind; an
--   admin's own request is made at once, as with refunds):
--     failed_delivery  an order not yet delivered: cancelled and recorded in failed_deliveries,
--                      prepaid money back (cancel_order: wallet at once, online through the
--                      refund queue), and the stock register follows the goods (back in stock or
--                      lost);
--     missing_items    a delivered order: the items' value refunded (the refund rules and limits)
--                      and missing_return lines; the order itself is not changed;
--     stock_left       the stock left of an item, recorded as stock_lost or stock_found.
--   support_stock_change no longer sets stock to a count (use the stock-left request).
-- * Reports: failed deliveries (report_failed_deliveries_core with order lists, as 0049), a line on
--   the dashboard and "served, no income" in profit by location; the stock registers (inward,
--   outward, net) with cores that take p_exclude_orders and p_adjust. All read-only.
-- * core.stock_line_set_quantity and core.stock_line_insert_at: the database owner changes a past
--   stock line's quantity, or inserts a line in the past; the running balance after it, its
--   batches and the stock held follow (for the plug-in parts).
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------
-- Kinds, links and Influx IDs on stock lines
-- ---------------------------------------------------------------------------
alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check (kind in (
  'opening', 'intake', 'outtake', 'sale', 'return', 'damage', 'transfer_in', 'transfer_out', 'count', 'adjustment',
  'failed_return', 'delivery_lost', 'missing_return', 'stock_lost', 'stock_found'));
-- The new kinds always go one way.
alter table public.stock_movements add constraint stock_movements_direction_check check (
  (kind not in ('failed_return', 'missing_return', 'stock_found') or quantity > 0)
  and (kind not in ('delivery_lost', 'stock_lost') or quantity < 0));

alter table public.stock_movements
  add column influx_id text,
  add column ticket_id uuid;  -- the support ticket the line came from; no foreign key, like the other records
create unique index stock_movements_influx_idx on public.stock_movements (influx_id) where influx_id is not null;
create index stock_movements_ticket_idx on public.stock_movements (ticket_id) where ticket_id is not null;
create index stock_movements_reference_idx on public.stock_movements (reference) where reference is not null;

-- Influx numbers: per store and month (India time), like core.document_series per brand and year.
create table core.influx_series (
  store_id uuid not null references public.stores (id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}$'),  -- YYMM
  next_value integer not null default 1 check (next_value > 0),
  primary key (store_id, period)
);
alter table core.influx_series enable row level security;  -- no policies
revoke all on table core.influx_series from public, anon, authenticated, service_role;

-- The next Influx ID at a store for a line made at p_at. An ID already taken (a line brought in
-- with its own) is skipped.
create or replace function core.next_influx_id(p_store_id uuid, p_at timestamptz default now())
returns text language plpgsql security definer set search_path = core, public as $$
declare
  v_code text := (select code from public.stores where id = p_store_id);
  v_period text := to_char(p_at at time zone 'Asia/Kolkata', 'YYMM');
  v_n integer;
  v_id text;
begin
  if v_code is null then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into core.influx_series (store_id, period) values (p_store_id, v_period) on conflict do nothing;
  loop
    update core.influx_series set next_value = next_value + 1
     where store_id = p_store_id and period = v_period
    returning next_value - 1 into v_n;
    v_id := 'IN-' || v_code || '-' || v_period || '-' || case when v_n < 10000 then lpad(v_n::text, 4, '0') else v_n::text end;
    exit when not exists (select 1 from public.stock_movements where influx_id = v_id);
  end loop;
  return v_id;
end;
$$;
revoke execute on function core.next_influx_id(uuid, timestamptz) from public, anon, authenticated, service_role;

-- Every intake and opening line gets its ID as it is written (a line that brings one keeps it).
create or replace function public.stock_movements_influx()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('intake', 'opening') and new.influx_id is null then
    new.influx_id := core.next_influx_id(new.store_id, new.created_at);
  elsif new.kind not in ('intake', 'opening') then
    new.influx_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.stock_movements_influx() from public, anon, authenticated, service_role;
create trigger stock_movements_influx before insert on public.stock_movements
  for each row execute function public.stock_movements_influx();

-- Lines without an ID get one, in date order (the migration's backfill; also for a restore).
create or replace function core.backfill_influx_ids()
returns integer language plpgsql security definer set search_path = core, public as $$
declare
  r record;
  v_n integer := 0;
begin
  for r in select id, store_id, created_at from public.stock_movements
            where kind in ('intake', 'opening') and influx_id is null order by created_at, id
  loop
    update public.stock_movements set influx_id = core.next_influx_id(r.store_id, r.created_at) where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function core.backfill_influx_ids() from public, anon, authenticated, service_role;
select core.backfill_influx_ids();
alter table public.stock_movements add constraint stock_movements_influx_check
  check ((influx_id is not null) = (kind in ('intake', 'opening')));

-- The line a stock change comes from, set by the functions that write it (ration.stock_ticket);
-- core.stock_line_set_quantity changes stock without a new line (ration.stock_restate).
create or replace function public.inventory_log_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_delta integer := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
begin
  if v_delta = 0 or current_setting('ration.stock_restate', true) = 'on' then
    return null;
  end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, note, actor_id, ticket_id)
  values (new.store_id, new.product_id,
          coalesce(nullif(current_setting('ration.stock_kind', true), ''), case when tg_op = 'INSERT' then 'opening' else 'adjustment' end),
          v_delta, new.quantity,
          nullif(current_setting('ration.stock_cost', true), '')::bigint,
          nullif(current_setting('ration.stock_ref', true), ''),
          nullif(current_setting('ration.stock_note', true), ''),
          auth.uid(),
          nullif(current_setting('ration.stock_ticket', true), '')::uuid);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Batches: each delivery and opening line has its own
-- ---------------------------------------------------------------------------
alter table public.stock_batches add column source_movement_id uuid;
alter table public.stock_batches add constraint stock_batches_source_movement_id_fkey
  foreign key (source_movement_id) references public.stock_movements (id) on delete set null;
create unique index stock_batches_source_idx on public.stock_batches (source_movement_id) where source_movement_id is not null;
-- Which line moved which batch (the Console embeds it). Allocations whose line is gone (simulated
-- orders voided before 0049) point at nothing and go; the batches' totals do not change.
delete from public.batch_allocations a where not exists (select 1 from public.stock_movements m where m.id = a.movement_id);
alter table public.batch_allocations add constraint batch_allocations_movement_id_fkey
  foreign key (movement_id) references public.stock_movements (id) on delete cascade;

-- The "no batch" pool: one per item, apart from the deliveries' own batches.
drop index public.stock_batches_pool_idx;
create unique index stock_batches_pool_idx on public.stock_batches (store_id, product_id)
  where batch_code is null and expiry_date is null and status = 'active' and source_movement_id is null;

create or replace function public.stock_pool(p_store_id uuid, p_product_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  select id into v_id from public.stock_batches
   where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active' and source_movement_id is null;
  if v_id is null then
    insert into public.stock_batches (store_id, product_id) values (p_store_id, p_product_id)
    on conflict do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.stock_batches
       where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active' and source_movement_id is null;
    end if;
  end if;
  return v_id;
end;
$$;

-- Batches that came from one delivery are linked to its line.
update public.stock_batches b set source_movement_id = m.id
  from public.stock_movements m
 where m.kind in ('intake', 'opening') and b.source_movement_id is null
   and (b.batch_code is not null or b.expiry_date is not null)
   and b.store_id = m.store_id and b.product_id = m.product_id and b.quantity_received = m.quantity
   and (select count(*) from public.batch_allocations a where a.movement_id = m.id) = 1
   and exists (select 1 from public.batch_allocations a where a.movement_id = m.id and a.batch_id = b.id)
   and not exists (select 1 from public.stock_batches x where x.source_movement_id = m.id);

-- In: a delivery or opening line starts its own batch (with the batch code and expiry when given);
-- goods coming back from an order (a return, a failed delivery, a missing item) go back to the
-- batches that order took them from; anything else joins the item's pool. Out: as 0049.
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  v_days integer;
  b record;
  a record;
begin
  -- core.stock_line_insert_at allocates the line itself.
  if current_setting('ration.batch_skip', true) = 'on' then
    return null;
  end if;
  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind in ('intake', 'opening') then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at, source_movement_id)
      values (new.store_id, new.product_id,
              case when v_code is not null then v_code when v_expiry is not null then 'Received ' || to_char(new.created_at, 'YYYY-MM-DD') end,
              v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at, new.id)
      returning id into v_batch;
      perform public.batch_move(v_batch, new.id, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind in ('return', 'failed_return', 'missing_return') and new.reference is not null then
      for a in
        select x.batch_id, -sum(x.quantity)::int as taken
          from public.batch_allocations x join public.stock_movements m on m.id = x.movement_id
         where m.reference = new.reference and m.store_id = new.store_id and m.product_id = new.product_id and m.id <> new.id
         group by x.batch_id having -sum(x.quantity) > 0
         order by max(x.created_at) desc
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.taken);
        perform public.batch_move(a.batch_id, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    if v_left > 0 then
      perform public.batch_move(coalesce(v_batch, public.stock_pool(new.store_id, new.product_id)), new.id, v_left);
    end if;
    return null;
  end if;

  -- Out: the named batch first, then active batches, first to expire first (no expiry last, then
  -- oldest delivery first). Order lines put batches that would break the freshness promise last.
  if new.kind = 'sale' and (select kind from public.stores where id = new.store_id) in ('dark_store', 'godown') then
    v_days := public.product_freshness_days(new.product_id);
  end if;
  v_left := -new.quantity;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < current_date + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < current_date + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;

-- Tracing a batch (recalls): the deliveries' IDs, and orders net of what came back.
create or replace function public.admin_batch_trace(p_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'batch', (select to_jsonb(b) || jsonb_build_object('product', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code, 'store', s.name,
                                                       'influx_id', (select m.influx_id from public.stock_movements m where m.id = b.source_movement_id))
                from public.stock_batches b join public.products p on p.id = b.product_id join public.stores s on s.id = b.store_id where b.id = p_batch_id),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'delivered_at', o.delivered_at,
                                                            'customer', pr.full_name, 'phone', pr.phone, 'quantity', x.qty) order by o.created_at desc)
                          from (select m.reference, -sum(a.quantity)::int as qty
                                  from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
                                 where a.batch_id = p_batch_id and m.kind in ('sale', 'return', 'failed_return', 'missing_return')
                                 group by m.reference having -sum(a.quantity) > 0) x
                          join public.orders o on o.order_number = x.reference
                          left join public.profiles pr on pr.id = o.user_id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('at', m.created_at, 'kind', m.kind, 'quantity', a.quantity, 'reference', m.reference, 'note', m.note,
                                                           'influx_id', m.influx_id) order by m.created_at desc)
                         from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
                        where a.batch_id = p_batch_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Purchase orders: each delivery's Influx ID on its receipt
-- ---------------------------------------------------------------------------
-- As 0037; each received line's stock line (movement_id) is kept on the receipt's line, and the
-- answer names the Influx IDs.
create or replace function public.admin_receive_purchase_order(p_id uuid, p_lines jsonb, p_bill_reference text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.purchase_orders%rowtype;
  l record;
  v_line public.purchase_order_lines%rowtype;
  v_price bigint;
  v_last bigint;
  v_alerts jsonb := '[]'::jsonb;
  v_claimed integer := 0;
  v_ref text;
  v_lines jsonb := '[]'::jsonb;
  v_movement uuid;
  v_influx jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.purchase_orders where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status not in ('sent', 'partly_received') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  v_ref := v.po_number || coalesce(' · bill ' || nullif(trim(p_bill_reference), ''), '');
  for l in
    select e as raw, (e->>'line_id')::uuid as line_id, coalesce((e->>'received')::int, 0) as received, coalesce((e->>'rejected')::int, 0) as rejected,
           nullif(e->>'unit_price', '')::bigint as unit_price, nullif(trim(e->>'batch_code'), '') as batch_code, nullif(e->>'expiry', '')::date as expiry
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
  loop
    select * into v_line from public.purchase_order_lines where id = l.line_id and purchase_order_id = p_id for update;
    if not found or l.received < 0 or l.rejected < 0 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    v_movement := null;
    if l.received = 0 and l.rejected = 0 then
      v_lines := v_lines || l.raw;
      continue;
    end if;
    v_price := coalesce(l.unit_price, v_line.unit_price);
    if l.received > 0 then
      perform set_config('ration.batch_code', coalesce(l.batch_code, ''), true);
      perform set_config('ration.batch_expiry', coalesce(l.expiry::text, ''), true);
      perform public.apply_stock_change(v.store_id, v_line.product_id, l.received, 'intake', v_ref, 'Purchase order received', v_price, true);
      perform set_config('ration.batch_code', '', true);
      perform set_config('ration.batch_expiry', '', true);
      select id into v_movement from public.stock_movements
       where store_id = v.store_id and product_id = v_line.product_id and kind = 'intake' and reference = v_ref
       order by created_at desc limit 1;
      v_influx := v_influx || jsonb_build_object('product_id', v_line.product_id, 'influx_id', (select influx_id from public.stock_movements where id = v_movement));
    end if;
    v_lines := v_lines || (l.raw || jsonb_strip_nulls(jsonb_build_object('movement_id', v_movement)));
    update public.purchase_order_lines
       set quantity_received = quantity_received + l.received, quantity_rejected = quantity_rejected + l.rejected, unit_price = coalesce(v_price, unit_price)
     where id = v_line.id;
    -- The supplier's price: remember it, and flag a move of more than 5 %.
    if v_price is not null then
      select last_price into v_last from public.supplier_products where supplier_id = v.supplier_id and product_id = v_line.product_id;
      insert into public.supplier_products (supplier_id, product_id, last_price, price_updated_at)
      values (v.supplier_id, v_line.product_id, v_price, now())
      on conflict (supplier_id, product_id) do update set last_price = excluded.last_price, price_updated_at = excluded.price_updated_at;
      if v_last is distinct from v_price then
        insert into public.supplier_price_history (supplier_id, product_id, unit_price, previous_price, purchase_order_id)
        values (v.supplier_id, v_line.product_id, v_price, v_last, p_id);
        if v_last is not null and abs(v_price - v_last) * 100 > v_last * 5 then
          v_alerts := v_alerts || jsonb_build_object('product_id', v_line.product_id, 'from', v_last, 'to', v_price);
        end if;
      end if;
    end if;
    if l.rejected > 0 then
      insert into public.supplier_claims (supplier_id, store_id, purchase_order_id, product_id, reason, quantity, amount, notes, created_by)
      values (v.supplier_id, v.store_id, p_id, v_line.product_id, 'rejected_delivery', l.rejected, coalesce(v_price, 0) * l.rejected,
              'Rejected at delivery of ' || v.po_number, auth.uid());
      v_claimed := v_claimed + 1;
    end if;
  end loop;

  insert into public.purchase_receipts (purchase_order_id, received_by, bill_reference, days_late, lines, note)
  values (p_id, auth.uid(), nullif(trim(p_bill_reference), ''), case when v.expected_at is not null then current_date - v.expected_at end,
          v_lines, nullif(trim(p_note), ''));
  update public.purchase_orders
     set status = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                       then 'received' else 'partly_received' end,
         closed_at = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                          then now() end
   where id = p_id;
  return jsonb_build_object('status', (select status from public.purchase_orders where id = p_id), 'price_alerts', v_alerts, 'claims', v_claimed, 'influx', v_influx);
end;
$$;

-- A purchase order's deliveries: each receipt with its lines and their Influx IDs. Receipts from
-- before 0052 find their lines by the order's reference and the item.
create or replace function public.admin_purchase_receipts(p_po_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'received_at', r.received_at, 'bill_reference', r.bill_reference, 'days_late', r.days_late, 'note', r.note,
             'received_by', (select full_name from public.profiles where id = r.received_by),
             'lines', coalesce((
               select jsonb_agg(jsonb_build_object('line_id', pl.id, 'product_id', pl.product_id, 'name', p.name, 'unit_label', p.unit_label,
                                                   'received', coalesce((e->>'received')::int, 0), 'rejected', coalesce((e->>'rejected')::int, 0),
                                                   'unit_price', nullif(e->>'unit_price', '')::bigint, 'batch_code', nullif(e->>'batch_code', ''),
                                                   'expiry', nullif(e->>'expiry', ''), 'influx_id', m.influx_id) order by p.name)
                 from jsonb_array_elements(r.lines) e
                 join public.purchase_order_lines pl on pl.id = (e->>'line_id')::uuid
                 join public.products p on p.id = pl.product_id
                 left join lateral (
                   select x.influx_id from public.stock_movements x
                    where (e ? 'movement_id' and x.id = (e->>'movement_id')::uuid)
                       or (not (e ? 'movement_id') and coalesce((e->>'received')::int, 0) > 0
                           and x.kind = 'intake' and x.store_id = po.store_id and x.product_id = pl.product_id
                           and split_part(x.reference, ' · ', 1) = po.po_number and x.quantity = (e->>'received')::int
                           and x.created_at between r.received_at - interval '1 minute' and r.received_at + interval '1 minute')
                    order by x.created_at limit 1) m on true
                where coalesce((e->>'received')::int, 0) > 0 or coalesce((e->>'rejected')::int, 0) > 0), '[]'::jsonb))
           order by r.received_at)
      from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id
     where r.purchase_order_id = p_po_id), '[]'::jsonb);
end;
$$;
revoke execute on function public.admin_purchase_receipts(uuid) from public, anon, service_role;
grant execute on function public.admin_purchase_receipts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Support tickets no longer change orders
-- ---------------------------------------------------------------------------
-- Changes still waiting are withdrawn; old changes (support_order_edits, order_customer_copies)
-- stay as they are, for reading.
update public.support_order_edits
   set status = 'withdrawn', decided_at = now(), decided_note = 'Order changes from tickets were removed (0052)'
 where status = 'pending';
drop function public.support_propose_order_edit(uuid, jsonb, text);
drop function public.support_withdraw_order_edit(uuid);
drop function public.admin_decide_order_edit(uuid, boolean, text);

-- ---------------------------------------------------------------------------
-- Requests from a ticket, decided by an admin
-- ---------------------------------------------------------------------------
-- support_approvals now holds four kinds: refund (as before), failed_delivery, missing_items and
-- stock_left. details: what the request is about, and once made, the stock lines it wrote
-- (movement_ids).
alter table public.support_approvals
  add column kind text not null default 'refund' check (kind in ('refund', 'failed_delivery', 'missing_items', 'stock_left')),
  add column details jsonb not null default '{}';
alter table public.support_approvals drop constraint support_approvals_amount_check;
alter table public.support_approvals add constraint support_approvals_amount_check check (amount >= 0 and (kind <> 'refund' or amount > 0));
alter table public.support_approvals alter column destination drop not null;
alter table public.support_approvals add constraint support_approvals_destination_needed check (kind not in ('refund', 'missing_items') or destination is not null);
create index support_approvals_ticket_idx on public.support_approvals (ticket_id, created_at);

-- Back to "open" once nothing on the ticket waits for an admin.
create or replace function public.support_ticket_reopen_if_free(p_ticket_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.support_tickets set status = 'open'
   where id = p_ticket_id and status = 'waiting_approval'
     and not exists (select 1 from public.support_approvals where ticket_id = p_ticket_id and status = 'pending');
$$;

-- A failed delivery, as approved: the order is cancelled and stays visible as a failed delivery.
create table public.failed_deliveries (
  order_id uuid primary key references public.orders (id) on delete cascade,
  ticket_id uuid references public.support_tickets (id),
  approval_id uuid references public.support_approvals (id),
  store_id uuid not null references public.stores (id),
  rider_id uuid references public.profiles (id),
  reason text not null check (reason in ('customer_not_responding', 'problem_on_the_way')),
  goods text not null check (goods in ('back_in_stock', 'lost')),
  note text,
  order_total bigint not null,      -- paise: served, no income
  refund_online bigint not null default 0,
  refund_wallet bigint not null default 0,
  requested_by uuid references public.profiles (id),
  approved_by uuid references public.profiles (id),
  failed_at timestamptz not null default now()
);
create index failed_deliveries_at_idx on public.failed_deliveries (failed_at desc);
create index failed_deliveries_store_idx on public.failed_deliveries (store_id, failed_at desc);
alter table public.failed_deliveries enable row level security;
create policy "failed_deliveries read" on public.failed_deliveries for select
  using (public.is_support() or public.is_location_staff(store_id));
revoke all on table public.failed_deliveries from public, anon, authenticated, service_role;
grant select on table public.failed_deliveries to authenticated, service_role;

create or replace function public.failed_delivery_reason_label(p_reason text)
returns text language sql immutable as $$
  select case p_reason when 'customer_not_responding' then 'Customer not responding' when 'problem_on_the_way' then 'Problem on the way' else p_reason end;
$$;
revoke execute on function public.failed_delivery_reason_label(text) from public, anon, authenticated, service_role;

-- What an order has taken out of stock so far, per item: its sale lines net of what came back
-- (returns, failed deliveries, missing items). Lines lost in delivery are not counted.
create or replace function public.order_stock_out(p_order_id uuid)
returns table (product_id uuid, quantity integer) language sql stable security definer set search_path = public as $$
  select m.product_id, -sum(m.quantity)::int
    from public.orders o join public.stock_movements m on m.reference = o.order_number and m.store_id = o.store_id
   where o.id = p_order_id and m.kind in ('sale', 'return', 'failed_return', 'missing_return')
   group by m.product_id;
$$;
revoke execute on function public.order_stock_out(uuid) from public, anon, authenticated, service_role;

-- Writes one stock line from a ticket and answers its id.
create or replace function public.ticket_stock_line(p_ticket_id uuid, p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  perform set_config('ration.stock_ticket', p_ticket_id::text, true);
  perform public.apply_stock_change(p_store_id, p_product_id, p_delta, p_kind, p_ref, p_note, null, true);
  perform set_config('ration.stock_ticket', '', true);
  return (select id from public.stock_movements where store_id = p_store_id and product_id = p_product_id and kind = p_kind
           order by created_at desc limit 1);
end;
$$;
revoke execute on function public.ticket_stock_line(uuid, uuid, uuid, integer, text, text, text) from public, anon, authenticated, service_role;

-- Failed delivery: the order is cancelled (reservation released; wallet money back at once, online
-- payments through the refund queue), recorded in failed_deliveries, and the stock register
-- follows the goods. Goods that had already left stock (a sale line): back in stock writes a
-- failed_return line, lost turns the sale line into delivery_lost. Goods only held for the order:
-- back in stock needs no line (the hold ends), lost writes a delivery_lost line.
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
  v_rows jsonb;
  r record;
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

  -- What has left stock already, before the cancellation releases the hold.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sold', x.sold, 'ordered', x.ordered) order by x.product_id), '[]'::jsonb)
    into v_rows
    from (select i.product_id, coalesce(max(s.quantity), 0) as sold, sum(i.quantity)::int as ordered
            from public.order_items i left join public.order_stock_out(v_order.id) s on s.product_id = i.product_id
           where i.order_id = v_order.id group by i.product_id) x;

  select coalesce(sum(amount), 0) into v_wallet from public.payments
   where order_id = v_order.id and provider = 'wallet' and status in ('captured', 'partially_refunded');
  v_res := public.cancel_order(v_order.id, auth.uid(), 'Delivery failed: ' || public.failed_delivery_reason_label(v_reason), false);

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
         where reference = v_order.order_number and store_id = v_order.store_id and product_id = r.product_id and kind = 'sale';
        select v_ids || coalesce(jsonb_agg(to_jsonb(id::text)), '[]'::jsonb) into v_ids from public.stock_movements
         where reference = v_order.order_number and store_id = v_order.store_id and product_id = r.product_id and kind = 'delivery_lost';
      end if;
      if r.ordered > r.sold then
        -- Only held for the order: the goods leave stock now, as lost.
        select quantity into v_have from public.inventory where store_id = v_order.store_id and product_id = r.product_id;
        if least(r.ordered - r.sold, coalesce(v_have, 0)) > 0 then
          v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, -least(r.ordered - r.sold, v_have), 'delivery_lost', v_order.order_number, 'Lost · ' || v_note);
          v_ids := v_ids || to_jsonb(v_id::text);
        end if;
      end if;
    end if;
  end loop;

  insert into public.failed_deliveries (order_id, ticket_id, approval_id, store_id, rider_id, reason, goods, note, order_total,
                                        refund_online, refund_wallet, requested_by, approved_by)
  values (v_order.id, v_ticket.id, v_ap.id, v_order.store_id, v_order.rider_id, v_reason, v_goods, nullif(trim(v_ap.note), ''), v_order.total,
          coalesce((v_res->>'refund_online')::bigint, 0), v_wallet, v_ap.requested_by, auth.uid());
  perform public.support_log(v_ticket.id, 'failed_delivery', jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
    'reason', v_reason, 'goods', v_goods, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0), 'refund_wallet', v_wallet, 'lines', jsonb_array_length(v_ids)));
  return jsonb_build_object('order_id', v_order.id, 'movement_ids', v_ids, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0), 'refund_wallet', v_wallet);
end;
$$;
revoke execute on function public.apply_failed_delivery(uuid) from public, anon, authenticated, service_role;

-- Missing items: the refund (its own rules and limits: never more than the order, never the same
-- item twice), then missing_return lines for what the order took out of stock. The order is not
-- changed.
create or replace function public.apply_missing_items(p_approval_id uuid, p_amount bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_refund uuid;
  v_ids jsonb := '[]'::jsonb;
  v_id uuid;
  v_qty integer;
  r record;
begin
  select * into v_ap from public.support_approvals where id = p_approval_id;
  select * into v_ticket from public.support_tickets where id = v_ap.ticket_id;
  select * into v_order from public.orders where id = v_ticket.order_id;
  if v_order.status <> 'delivered' then
    raise exception 'ORDER_CHANGED' using errcode = 'P0001';
  end if;
  v_refund := public.pay_support_refund(v_ticket.id, p_amount, v_ap.destination, v_ap.items, v_ap.reference, auth.uid());
  for r in
    select i.product_id, sum((e->>'quantity')::int)::int as qty
      from jsonb_array_elements(v_ap.items) e join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = v_order.id
     group by i.product_id order by i.product_id
  loop
    -- Never more than the order took out of stock for the item.
    v_qty := least(r.qty, coalesce((select s.quantity from public.order_stock_out(v_order.id) s where s.product_id = r.product_id), 0));
    if v_qty > 0 then
      v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, v_qty, 'missing_return', v_order.order_number,
                                       'Missing from the order · ticket ' || v_ticket.ticket_number);
      v_ids := v_ids || to_jsonb(v_id::text);
    end if;
  end loop;
  return jsonb_build_object('support_refund_id', v_refund, 'movement_ids', v_ids);
end;
$$;
revoke execute on function public.apply_missing_items(uuid, bigint) from public, anon, authenticated, service_role;

-- Stock left: the difference between what support counted and what the register showed then.
create or replace function public.apply_stock_left(p_approval_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
  v_ticket public.support_tickets%rowtype;
  v_delta integer;
  v_id uuid;
begin
  select * into v_ap from public.support_approvals where id = p_approval_id;
  select * into v_ticket from public.support_tickets where id = v_ap.ticket_id;
  v_delta := (v_ap.details->>'counted')::int - (v_ap.details->>'seen')::int;
  v_id := public.ticket_stock_line(v_ticket.id, (v_ap.details->>'store_id')::uuid, (v_ap.details->>'product_id')::uuid, v_delta,
                                   case when v_delta < 0 then 'stock_lost' else 'stock_found' end, v_ticket.ticket_number,
                                   coalesce(nullif(trim(v_ap.note), ''), 'Stock left') || format(' · counted %s, register showed %s', v_ap.details->>'counted', v_ap.details->>'seen'));
  perform public.support_log(v_ticket.id, 'stock_change', jsonb_build_object('product_id', v_ap.details->>'product_id', 'product', v_ap.details->>'product',
    'kind', case when v_delta < 0 then 'stock_lost' else 'stock_found' end, 'quantity', abs(v_delta),
    'stock_after', (select quantity_after from public.stock_movements where id = v_id)));
  return jsonb_build_object('movement_ids', jsonb_build_array(v_id::text));
end;
$$;
revoke execute on function public.apply_stock_left(uuid) from public, anon, authenticated, service_role;

-- Makes an approved request (the caller has checked who may), records the decision and reopens
-- the ticket. p_amount: a refund's (or missing items') approved amount, at most what was asked.
create or replace function public.support_apply_approval(p_approval_id uuid, p_amount bigint, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
  v_amount bigint;
  v_res jsonb := '{}'::jsonb;
begin
  select * into v_ap from public.support_approvals where id = p_approval_id for update;
  v_amount := coalesce(p_amount, v_ap.amount);
  if v_ap.kind in ('refund', 'missing_items') and (v_amount <= 0 or v_amount > v_ap.amount) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.support_approvals
     set status = 'approved', decided_by = auth.uid(), decided_amount = case when kind in ('refund', 'missing_items') then v_amount end,
         decided_note = nullif(trim(p_note), ''), decided_at = now()
   where id = p_approval_id;
  if v_ap.kind = 'refund' then
    perform public.pay_support_refund(v_ap.ticket_id, v_amount, v_ap.destination, v_ap.items, v_ap.reference, auth.uid());
  elsif v_ap.kind = 'failed_delivery' then
    v_res := public.apply_failed_delivery(p_approval_id);
  elsif v_ap.kind = 'missing_items' then
    v_res := public.apply_missing_items(p_approval_id, v_amount);
  elsif v_ap.kind = 'stock_left' then
    v_res := public.apply_stock_left(p_approval_id);
  end if;
  if v_res ? 'movement_ids' then
    update public.support_approvals set details = details || jsonb_build_object('movement_ids', v_res->'movement_ids') where id = p_approval_id;
  end if;
  perform public.support_ticket_reopen_if_free(v_ap.ticket_id);
  perform public.support_log(v_ap.ticket_id, 'approval_decided', jsonb_build_object('approval_id', p_approval_id, 'kind', v_ap.kind, 'approved', true,
                                                                                     'amount', v_amount, 'note', p_note));
  if v_ap.kind <> 'refund' then
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
    values (v_ap.ticket_id, auth.uid(), 'system',
            case v_ap.kind when 'failed_delivery' then 'Failed delivery approved: the order is cancelled.'
                           when 'missing_items' then 'Missing items approved: refunded and put back in the stock register.'
                           else 'Stock left approved and recorded.' end || coalesce(' ' || nullif(trim(p_note), ''), ''), true);
  end if;
  return v_res;
end;
$$;
revoke execute on function public.support_apply_approval(uuid, bigint, text) from public, anon, authenticated, service_role;

-- Admin: approve (a refund or missing items: optionally a lower amount) or reject. Whoever asked
-- cannot decide it.
create or replace function public.support_decide_approval(p_approval_id uuid, p_approve boolean, p_amount bigint default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_ap from public.support_approvals where id = p_approval_id for update;
  if not found or v_ap.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if v_ap.requested_by = auth.uid() then
    raise exception 'SELF_APPROVAL' using errcode = 'P0001';
  end if;
  if p_approve then
    perform public.support_apply_approval(p_approval_id, p_amount, p_note);
    return;
  end if;
  update public.support_approvals
     set status = 'rejected', decided_by = auth.uid(), decided_note = nullif(trim(p_note), ''), decided_at = now()
   where id = p_approval_id;
  perform public.support_ticket_reopen_if_free(v_ap.ticket_id);
  perform public.support_log(v_ap.ticket_id, 'approval_decided', jsonb_build_object('approval_id', p_approval_id, 'kind', v_ap.kind, 'approved', false, 'note', p_note));
end;
$$;

-- Files a request; an admin's own is made at once (recorded as approved by them).
create or replace function public.support_file_request(p_ticket_id uuid, p_kind text, p_amount bigint, p_destination text, p_items jsonb,
                                                       p_reference text, p_details jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_res jsonb;
begin
  insert into public.support_approvals (ticket_id, kind, amount, destination, items, reference, rules, facts, details, note, requested_by)
  values (p_ticket_id, p_kind, p_amount, p_destination, coalesce(p_items, '[]'), nullif(trim(p_reference), ''), '{}', p_details, p_details,
          nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'approval_requested', p_details || jsonb_build_object('kind', p_kind, 'approval_id', v_id, 'amount', p_amount));
  if public.is_admin() then
    v_res := public.support_apply_approval(v_id, null, null);
    return jsonb_build_object('status', 'done', 'approval_id', v_id) || v_res;
  end if;
  update public.support_tickets set status = 'waiting_approval' where id = p_ticket_id and status not in ('resolved', 'closed');
  return jsonb_build_object('status', 'approval_required', 'approval_id', v_id);
end;
$$;
revoke execute on function public.support_file_request(uuid, text, bigint, text, jsonb, text, jsonb, text) from public, anon, authenticated, service_role;

-- The ticket a request is filed on: open, with no request of the same kind waiting.
create or replace function public.support_request_ticket(p_ticket_id uuid, p_kind text)
returns public.support_tickets language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype;
begin
  perform public.require_support();
  select * into v from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals where ticket_id = p_ticket_id and kind = p_kind and status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  return v;
end;
$$;
revoke execute on function public.support_request_ticket(uuid, text) from public, anon, authenticated, service_role;

-- Support: a delivery that failed (an order picked up or on its way). p_reason:
-- customer_not_responding | problem_on_the_way; p_goods: back_in_stock | lost.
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
  if p_reason not in ('customer_not_responding', 'problem_on_the_way') or p_goods not in ('back_in_stock', 'lost') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
              where t.order_id = v_order.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  select coalesce(sum(case when provider = 'razorpay' then public.refundable_amount(id) else amount end), 0) into v_prepaid
    from public.payments where order_id = v_order.id and provider in ('wallet', 'razorpay') and status in ('captured', 'partially_refunded');
  return public.support_file_request(p_ticket_id, 'failed_delivery', v_prepaid, null, '[]', null,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'prepaid', v_prepaid,
                       'reason', p_reason, 'goods', p_goods, 'status', v_order.status, 'rider_id', v_order.rider_id),
    p_note);
end;
$$;
revoke execute on function public.support_request_failed_delivery(uuid, text, text, text) from public, anon, service_role;
grant execute on function public.support_request_failed_delivery(uuid, text, text, text) to authenticated;

-- Support: items missing from a delivered order. p_items: [{order_item_id, quantity}]. The refund
-- is the items' value; p_destination wallet | original | manual (manual needs p_reference).
create or replace function public.support_request_missing_items(p_ticket_id uuid, p_items jsonb, p_destination text, p_note text default null, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'missing_items');
  v_order public.orders%rowtype;
  v_bad integer;
  v_over integer;
  v_amount bigint;
  v_lines jsonb;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'NOT_DELIVERED' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or p_destination not in ('wallet', 'original', 'manual') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_destination = 'manual' and nullif(trim(p_reference), '') is null then
    raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
  end if;
  if p_destination = 'original' and not exists (select 1 from public.payments where order_id = v_order.id and provider = 'razorpay' and status in ('captured', 'partially_refunded')) then
    raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  -- Items of this order, each at most what was ordered less what was refunded or asked for already.
  select count(*) filter (where i.id is null or coalesce((e->>'quantity')::int, 0) <= 0),
         count(*) filter (where i.id is not null and (e->>'quantity')::int
                            + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                         where r.order_id = v_order.id and (x->>'order_item_id')::uuid = i.id), 0)
                            + coalesce((select sum((x->>'quantity')::int) from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id,
                                               jsonb_array_elements(a.items) x
                                         where t.order_id = v_order.id and a.status = 'pending' and (x->>'order_item_id')::uuid = i.id), 0)
                            > i.quantity),
         coalesce(sum(i.unit_price * (e->>'quantity')::int), 0),
         coalesce(jsonb_agg(jsonb_build_object('order_item_id', i.id, 'product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label,
                                               'quantity', (e->>'quantity')::int, 'amount', i.unit_price * (e->>'quantity')::int) order by i.name)
                  filter (where i.id is not null), '[]'::jsonb)
    into v_bad, v_over, v_amount, v_lines
    from jsonb_array_elements(p_items) e
    left join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = v_order.id;
  if v_bad > 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_over > 0 then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  if v_amount <= 0 or coalesce((select sum(amount) from public.support_refunds where order_id = v_order.id), 0) + v_amount > v_order.total then
    raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
  end if;
  return public.support_file_request(p_ticket_id, 'missing_items', v_amount, p_destination,
    (select jsonb_agg(jsonb_build_object('order_item_id', l->>'order_item_id', 'quantity', (l->>'quantity')::int)) from jsonb_array_elements(v_lines) l),
    p_reference,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'lines', v_lines, 'destination', p_destination),
    p_note);
end;
$$;
revoke execute on function public.support_request_missing_items(uuid, jsonb, text, text, text) from public, anon, service_role;
grant execute on function public.support_request_missing_items(uuid, jsonb, text, text, text) to authenticated;

-- Support: the stock left of an item at the ticket's location (a RATION dark store or godown), as
-- counted. The assigned agent or an admin; agents say what happened.
create or replace function public.support_request_stock_left(p_ticket_id uuid, p_product_id uuid, p_quantity_left integer, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'stock_left');
  v_seen integer;
  v_product text;
begin
  if v.assignee_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_ASSIGNED' using errcode = 'P0001';
  end if;
  if v.store_id is null or (select kind from public.stores where id = v.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label into v_product from public.products where id = p_product_id;
  if v_product is null or p_quantity_left is null or p_quantity_left < 0 or (nullif(trim(p_note), '') is null and not public.is_admin()) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals where ticket_id = p_ticket_id and kind = 'stock_left' and status = 'pending'
                and details->>'product_id' = p_product_id::text) then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  v_seen := coalesce((select quantity from public.inventory where store_id = v.store_id and product_id = p_product_id), 0);
  if v_seen = p_quantity_left then
    raise exception 'COUNT_MATCHES' using errcode = 'P0001';
  end if;
  return public.support_file_request(p_ticket_id, 'stock_left', 0, null, '[]', null,
    jsonb_build_object('store_id', v.store_id, 'product_id', p_product_id, 'product', v_product, 'seen', v_seen, 'counted', p_quantity_left,
                       'change', p_quantity_left - v_seen, 'raised_by', v.user_id),
    p_note);
end;
$$;
revoke execute on function public.support_request_stock_left(uuid, uuid, integer, text) from public, anon, service_role;
grant execute on function public.support_request_stock_left(uuid, uuid, integer, text) to authenticated;

-- Stock from a ticket (0021): as before, but the stock left of an item (a count) is a request an
-- admin approves (support_request_stock_left), and every line names the ticket (ticket_id).
create or replace function public.support_stock_change(p_ticket_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null,
                                                       p_reference text default null, p_unit_cost bigint default null, p_to_store uuid default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
  v_force boolean;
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
  select name || ' ' || unit_label into v_product from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := coalesce(nullif(trim(p_note), ''), 'Changed by an admin');
  v_force := p_force or public.is_admin();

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
      p_kind, v_ref, v_note, case when p_kind = 'intake' then p_unit_cost end, v_force);
  end if;
  perform set_config('ration.stock_ticket', '', true);

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''))));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          format('Stock %s: %s × %s (%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note, v_after), true);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reports: failed deliveries, the dashboard, profit by location, the control room, stock health
-- ---------------------------------------------------------------------------
-- Failed deliveries in a period (by when they were approved), per store, rider and reason, with
-- the order lists of 0049. Lost goods are valued at the item's last cost.
create or replace function public.report_failed_deliveries_core(p_from date, p_to date, p_store_id uuid default null,
                                                                p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
begin
  return (
    with f as (
      select f.*, o.order_number, s.name as store_name, s.code as store_code, pr.full_name as rider_name, t.ticket_number,
             (select coalesce(sum(-m.quantity), 0) from public.stock_movements m where m.reference = o.order_number and m.store_id = f.store_id and m.kind = 'delivery_lost')::int as lost_units,
             (select coalesce(sum(-m.quantity * coalesce(c.last_unit_cost, 0)), 0) from public.stock_movements m
                left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
               where m.reference = o.order_number and m.store_id = f.store_id and m.kind = 'delivery_lost')::bigint as lost_value
        from public.failed_deliveries f
        join public.orders o on o.id = f.order_id
        join public.stores s on s.id = f.store_id
        left join public.profiles pr on pr.id = f.rider_id
        left join public.support_tickets t on t.id = f.ticket_id
       where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)
         and public.report_order_passes(f.order_id, p_exclude, p_only)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', jsonb_build_object('orders', (select count(*) from f), 'order_value', (select coalesce(sum(order_total), 0) from f),
                                   'refunds', (select coalesce(sum(refund_online + refund_wallet), 0) from f),
                                   'refunds_online', (select coalesce(sum(refund_online), 0) from f), 'refunds_wallet', (select coalesce(sum(refund_wallet), 0) from f),
                                   'back_in_stock', (select count(*) from f where goods = 'back_in_stock'), 'lost', (select count(*) from f where goods = 'lost'),
                                   'lost_units', (select coalesce(sum(lost_units), 0) from f), 'lost_value', (select coalesce(sum(lost_value), 0) from f)),
      'reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', x.reason, 'label', public.failed_delivery_reason_label(x.reason), 'orders', x.n, 'order_value', x.v) order by x.n desc)
                             from (select reason, count(*) as n, sum(order_total) as v from f group by reason) x), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('store_id', x.store_id, 'name', x.store_name, 'code', x.store_code, 'orders', x.n, 'order_value', x.v,
                                                              'refunds', x.r, 'lost', x.lost, 'lost_value', x.lv) order by x.n desc, x.store_name)
                            from (select store_id, store_name, store_code, count(*) as n, sum(order_total) as v, sum(refund_online + refund_wallet) as r,
                                         count(*) filter (where goods = 'lost') as lost, sum(lost_value) as lv
                                    from f group by store_id, store_name, store_code) x), '[]'::jsonb),
      'riders', coalesce((select jsonb_agg(jsonb_build_object('rider_id', x.rider_id, 'name', x.rider_name, 'orders', x.n, 'order_value', x.v, 'lost', x.lost) order by x.n desc)
                            from (select rider_id, max(rider_name) as rider_name, count(*) as n, sum(order_total) as v, count(*) filter (where goods = 'lost') as lost
                                    from f group by rider_id) x), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_number', x.order_number, 'failed_at', x.failed_at, 'store', x.store_name,
                                                              'rider', x.rider_name, 'reason', x.reason, 'goods', x.goods, 'order_total', x.order_total,
                                                              'refund', x.refund_online + x.refund_wallet, 'lost_units', x.lost_units,
                                                              'ticket_id', x.ticket_id, 'ticket_number', x.ticket_number, 'note', x.note) order by x.failed_at desc)
                            from (select * from f order by failed_at desc limit 500) x), '[]'::jsonb)
    )
  );
end;
$$;
revoke execute on function public.report_failed_deliveries_core(date, date, uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;

create or replace function public.admin_failed_deliveries(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_failed_deliveries_core(p_from, p_to, p_store_id, null, null);
end;
$$;
revoke execute on function public.admin_failed_deliveries(date, date, uuid) from public, anon, service_role;
grant execute on function public.admin_failed_deliveries(date, date, uuid) to authenticated;

insert into public.metric_definitions (key, name, definition) values
  ('served_no_income', 'Served, no income', 'Orders that failed to deliver in the period (cancelled as a failed delivery, by approval time), at their order value: the goods went out and nothing was earned. Prepaid money was given back.'),
  ('failed_deliveries', 'Failed deliveries', 'Orders not delivered because the customer did not respond or there was a problem on the way, approved by an admin from a support ticket. Goods back in stock or lost are in the stock registers.')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;

-- The dashboard (0049) with today's failed deliveries: served, no income.
create or replace function public.report_staff_dashboard_core(p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select id from public.stores
     where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)
  )
  select jsonb_build_object(
    'active_orders', (select count(*) from public.orders o where o.status in ('placed','accepted','packing','ready','picked_up','out_for_delivery') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'orders_today', (select count(*) from public.orders o where o.created_at >= date_trunc('day', now()) and o.status not in ('cancelled','pending_payment') and o.store_id in (select id from s)
                        and public.report_order_passes(o.id, p_exclude, p_only)),
    'revenue_today', (select coalesce(sum(o.total), 0) from public.orders o where o.created_at >= date_trunc('day', now()) and o.status not in ('cancelled','pending_payment','refunded') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'delivered_today', (select count(*) from public.orders o where o.delivered_at >= date_trunc('day', now()) and o.store_id in (select id from s)
                           and public.report_order_passes(o.id, p_exclude, p_only)),
    'failed_today', (select count(*) from public.failed_deliveries f where f.failed_at >= date_trunc('day', now()) and f.store_id in (select id from s)
                        and public.report_order_passes(f.order_id, p_exclude, p_only)),
    'failed_value_today', (select coalesce(sum(f.order_total), 0) from public.failed_deliveries f where f.failed_at >= date_trunc('day', now()) and f.store_id in (select id from s)
                              and public.report_order_passes(f.order_id, p_exclude, p_only)),
    -- Not about orders: none with p_only.
    'low_stock', case when p_only is null then (select count(*) from public.inventory where quantity - reserved <= 5 and store_id in (select id from s)) end,
    'customers', case when p_only is null and public.is_admin() then (select count(*) from public.profiles where role = 'customer') end
  );
$$;

-- Profit by location (0049) with failed deliveries: orders and their value, served with no income.
create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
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
             coalesce((select sum(sr.amount) from public.support_refunds sr where sr.order_id = o.id), 0)
             + coalesce((select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id
                          where p.order_id = o.id and r.status = 'processed'
                            and not exists (select 1 from public.support_refunds sr where sr.refund_id = r.id)), 0) as amount
        from o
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
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             (select count(*) from o where o.store_id = s.id) as orders,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id) as item_sales,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as costed_sales,
             (select coalesce(sum(unit_cost * quantity), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as cogs,
             (select coalesce(sum(delivery_fee + handling_fee), 0) from o where o.store_id = s.id) as fees,
             (select coalesce(sum(tip), 0) from o where o.store_id = s.id) as tips,
             (select coalesce(sum(discount), 0) from o where o.store_id = s.id) as discounts,
             (select coalesce(sum(amount), 0) from refunds r where r.store_id = s.id) as refunds,
             coalesce((select value from writeoffs w where w.store_id = s.id), 0) as write_offs,
             coalesce((select orders from failed fd where fd.store_id = s.id), 0) as failed_orders,
             coalesce((select value from failed fd where fd.store_id = s.id), 0) as served_no_income
        from public.stores s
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
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0 or ps.failed_orders > 0), '[]'::jsonb),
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

-- The control room (0049): approvals waiting are the requests of every kind.
create or replace function public.report_admin_control_room_core(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  r record;
begin
  for r in
    -- 10-minute orders late or close to their promise
    select 'late_orders' as kind, 'Orders late or about to be late' as title, count(*) as n,
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · ' || x.status || ' · ' || case when x.promised_at < now() then 'late by ' || ceil(extract(epoch from now() - x.promised_at) / 60) || ' min' else 'due in ' || ceil(extract(epoch from x.promised_at - now()) / 60) || ' min' end,
                                       'href', '/orders/' || x.id) order by x.promised_at) filter (where x.rn <= 5), '[]') as ex
      from (select o.*, row_number() over (order by o.promised_at) as rn from public.orders o
             where o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.promised_at is not null
               and o.promised_at < now() + interval '3 minutes' and o.channel = 'ten_min'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'b2b_waiting', 'B2B orders waiting for the shop', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · answer by ' || to_char(x.respond_by at time zone 'Asia/Kolkata', 'HH24:MI'), 'href', '/orders/' || x.id) order by x.respond_by) filter (where x.rn <= 5), '[]')
      from (select o.*, row_number() over (order by o.respond_by) as rn from public.orders o
             where o.status = 'awaiting_confirmation' and o.respond_by < now() + interval '30 minutes'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'no_riders', 'Open 10-minute orders but no rider online', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', s.name || ' · ' || s.open_orders || ' open order(s)', 'href', '/orders')) filter (where true), '[]')
      from (select st.name, (select count(*) from public.orders o where o.store_id = st.id and o.status in ('placed', 'accepted', 'packing', 'ready') and o.rider_id is null
                                and public.report_order_passes(o.id, p_exclude, p_only)) as open_orders
              from public.stores st where st.kind = 'dark_store' and st.is_open) s
     where s.open_orders > 0 and not exists (select 1 from public.rider_locations rl where rl.is_online and rl.updated_at > now() - interval '10 minutes')
    union all
    select 'wanted_out', 'Out of stock and customers looked for it today', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', x.name || ' · ' || x.store || ' · ' || x.views || ' view(s)', 'href', '/reports/unmet-demand') order by x.views desc) filter (where x.rn <= 5), '[]')
      from (select p.name, st.name as store, count(*) as views, row_number() over (order by count(*) desc) as rn
              from public.analytics_events e join public.products p on p.id = e.product_id join public.stores st on st.id = e.store_id
              join public.inventory i on i.store_id = e.store_id and i.product_id = e.product_id
             where e.event = 'product_view' and e.created_at > now() - interval '24 hours' and i.quantity - i.reserved <= 0
               and p_only is null  -- not about orders: none with p_only (so too expiring batches and purchase orders)
             group by p.name, st.name) x
    union all
    select 'expiring', 'Batches expiring within 2 days', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', p.name || ' · ' || b.quantity_left || ' left · ' || to_char(b.expiry_date, 'DD Mon'), 'href', '/stock/batches') order by b.expiry_date) filter (where true), '[]')
      from public.stock_batches b join public.products p on p.id = b.product_id
     where b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= current_date + 2 and p_only is null
    union all
    select 'cant_find', 'Items pickers could not find', count(distinct (f.store_id, f.product_id)),
           coalesce(jsonb_agg(distinct jsonb_build_object('label', p.name, 'href', '/stock/checks')) filter (where true), '[]')
      from public.pick_failures f join public.products p on p.id = f.product_id
     where f.resolved_at is null and public.report_order_passes(f.order_id, p_exclude, p_only)
    union all
    select 'po_overdue', 'Purchase orders overdue', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', po.po_number || ' · ' || s.name || ' · expected ' || to_char(po.expected_at, 'DD Mon'), 'href', '/buying/orders') order by po.expected_at) filter (where true), '[]')
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.status in ('sent', 'partly_received') and po.expected_at < current_date and p_only is null
    union all
    select 'approvals', 'Waiting for an admin''s approval',
           (select count(*) from public.support_approvals a
             where a.status = 'pending'
               and public.report_order_passes((select t.order_id from public.support_tickets t where t.id = a.ticket_id), p_exclude, p_only)),
           jsonb_build_array(jsonb_build_object('label', 'Refunds, failed deliveries, missing items, stock left', 'href', '/support/approvals'))
    union all
    select 'tickets_overdue', 'Support tickets past their first-response time', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', t.ticket_number, 'href', '/support/' || t.id) order by t.first_response_due) filter (where true), '[]')
      from public.support_tickets t
     where t.status = 'new' and t.first_response_at is null and t.first_response_due < now()
       and public.report_order_passes(t.order_id, p_exclude, p_only)
    union all
    select 'unpaid', 'Orders waiting for online payment over 15 minutes', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || o.order_number, 'href', '/orders/' || o.id)) filter (where true), '[]')
      from public.orders o
     where o.status = 'pending_payment' and o.created_at < now() - interval '15 minutes'
       and public.report_order_passes(o.id, p_exclude, p_only)
  loop
    if r.n > 0 then
      v := v || jsonb_build_object('kind', r.kind, 'title', r.title, 'count', r.n,
                                   'examples', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r.ex) e limit 5) z));
    end if;
  end loop;

  -- Orders sent with less freshness than promised (last 24 hours).
  select count(*) as n,
         coalesce(jsonb_agg(jsonb_build_object('label', coalesce('#' || f.reference || ' · ', '') || p.name || ' · expires ' || to_char(f.expiry_date, 'DD Mon')
                                                 || ' (promise ' || f.promised_days || ' d)',
                                               'href', coalesce('/orders/' || o.id, '/stock/batches')) order by f.created_at desc) filter (where f.rn <= 5), '[]') as ex
    into r
    from (select fb.*, row_number() over (order by fb.created_at desc) as rn from public.freshness_breaches fb
           where fb.created_at > now() - interval '24 hours'
             and public.report_order_passes((select x.id from public.orders x where x.order_number = fb.reference), p_exclude, p_only)) f
    join public.products p on p.id = f.product_id
    left join public.orders o on o.order_number = f.reference;
  if r.n > 0 then
    v := v || jsonb_build_array(jsonb_build_object('kind', 'freshness', 'title', 'Sent with less freshness than promised', 'count', r.n, 'examples', r.ex));
  end if;
  return jsonb_build_object('at', now(), 'items', v);
end;
$$;

-- Stock health (0039): goods lost in delivery and stock found missing count as waste too.
create or replace function public.admin_stock_health(p_days integer default 30, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'availability', coalesce((select jsonb_agg(jsonb_build_object('store_id', s.id, 'name', s.name, 'listed', x.listed, 'in_stock', x.in_stock,
                                                                  'pct', case when x.listed > 0 then round(x.in_stock * 100.0 / x.listed, 1) end) order by s.name)
                                from public.stores s
                                join lateral (select count(*) filter (where i.listed) as listed, count(*) filter (where i.listed and i.quantity - i.reserved > 0) as in_stock
                                                from public.inventory i where i.store_id = s.id) x on true
                               where public.tracks_stock(s.id) and (p_store_id is null or s.id = p_store_id)), '[]'::jsonb),
    'hours_out', coalesce((select jsonb_agg(jsonb_build_object('store', st.name, 'product_id', y.product_id, 'name', p.name, 'item_code', p.item_code, 'hours', y.hours, 'out_now', y.out_now) order by y.hours desc)
                             from (select o.store_id, o.product_id,
                                          round((sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 3600.0)::numeric, 1) as hours,
                                          bool_or(o.ended_at is null) as out_now
                                     from public.stock_outages o
                                     join public.inventory i on i.store_id = o.store_id and i.product_id = o.product_id
                                    where coalesce(o.ended_at, now()) > v_from and (p_store_id is null or o.store_id = p_store_id)
                                      -- items that have sold at the location, so never-stocked catalogue items do not crowd the list
                                      and exists (select 1 from public.stock_movements m where m.store_id = o.store_id and m.product_id = o.product_id and m.kind = 'sale')
                                    group by o.store_id, o.product_id order by 3 desc limit 25) y
                             join public.products p on p.id = y.product_id join public.stores st on st.id = y.store_id), '[]'::jsonb),
    'waste_by_reason', coalesce((select jsonb_agg(jsonb_build_object('reason', z.reason, 'units', z.units, 'value', z.value) order by z.value desc) from (
        select case when m.kind = 'delivery_lost' then 'Lost in delivery' when m.kind = 'stock_lost' then 'Stock lost'
                    when m.note ilike '%expir%' or m.reference ilike 'batch%' then 'Expired or blocked batch' else 'Damaged' end as reason,
               sum(-m.quantity)::int as units, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value
          from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
         where m.kind in ('damage', 'delivery_lost', 'stock_lost') and m.created_at >= v_from and (p_store_id is null or m.store_id = p_store_id)
         group by 1) z), '[]'::jsonb),
    'waste_items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'item_code', p.item_code, 'units', w.units, 'value', w.value) order by w.value desc) from (
        select m.product_id, sum(-m.quantity)::int as units, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value
          from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
         where m.kind in ('damage', 'delivery_lost', 'stock_lost') and m.created_at >= v_from and (p_store_id is null or m.store_id = p_store_id)
         group by m.product_id order by 3 desc limit 15) w join public.products p on p.id = w.product_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- The stock registers (read-only)
-- ---------------------------------------------------------------------------
-- One line of the inward or outward register. quantity is what the register shows (signed);
-- recorded_quantity what the line holds; stock_after the running balance of what is shown.
create type public.stock_register_line as (
  movement_id uuid, created_at timestamptz, store_id uuid, store_code text, store_name text,
  product_id uuid, item_code text, product_name text, unit_label text,
  kind text, quantity integer, recorded_quantity integer, stock_after integer, unit_cost bigint,
  influx_id text, reference text, note text, order_id uuid, order_number text, ticket_id uuid, ticket_number text,
  supplier text, po_number text, bill text, taken_from text[], batch_codes text[],
  recorded_by text, raised_by text, entered_by text, approved_by text
);

-- Opening + in - out = closing per item and location; held is the stock the location holds at the
-- period's end (now: inventory.quantity), shown the same way; matches is false where the register
-- does not add up to it.
create type public.stock_net_line as (
  store_id uuid, store_code text, store_name text, product_id uuid, item_code text, product_name text, unit_label text,
  opening integer, inward integer, outward integer, closing integer, held integer, matches boolean
);

-- Every line at a location (or every location), for an item (or every item), up to the end of the
-- period, with what each shows: p_exclude_orders hides every line naming those orders (their
-- sales, and anything back or lost from them); p_adjust, [{movement_id, quantity}], takes that
-- quantity off those lines (a line left at 0 is hidden). Lines before p_from come too
-- (in_period false), for the balances.
create or replace function public.report_stock_lines_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                          p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns table (line public.stock_register_line, in_period boolean, raw_quantity integer, raw_after integer)
language sql stable security definer set search_path = public as $$
  with adj as (
    select (e->>'movement_id')::uuid as movement_id, sum((e->>'quantity')::int)::int as quantity
      from jsonb_array_elements(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end) e
     group by 1
  ), hidden as (
    select o.order_number from public.orders o where o.id = any (coalesce(p_exclude_orders, '{}'))
  ), m as (
    select m.*,
           case when m.reference is not null and m.reference in (select order_number from hidden) then 0
                else m.quantity - coalesce((select a.quantity from adj a where a.movement_id = m.id), 0) end as shown
      from public.stock_movements m
     where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
       and m.created_at < (p_to + 1)::timestamptz
  ), run as (
    select m.*, sum(m.shown) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
      from m
  )
  select row(r.id, r.created_at, r.store_id, s.code, s.name, r.product_id, p.item_code, p.name, p.unit_label,
             r.kind, r.shown, r.quantity, r.after_shown::int, r.unit_cost,
             r.influx_id, r.reference, r.note, o.id, o.order_number, coalesce(r.ticket_id, tr.id), coalesce(t.ticket_number, tr.ticket_number),
             sup.name, po.po_number, substring(r.reference from ' · bill (.*)$'), src.influx, src.codes,
             actor.full_name, raiser.full_name, asker.full_name, approver.full_name)::public.stock_register_line,
         r.created_at >= p_from::timestamptz, r.quantity, r.quantity_after
    from run r
    join public.stores s on s.id = r.store_id
    join public.products p on p.id = r.product_id
    left join public.orders o on o.order_number = r.reference
    left join public.support_tickets t on t.id = r.ticket_id
    left join public.support_tickets tr on r.ticket_id is null and r.reference is not null and tr.ticket_number = split_part(r.reference, ' · ', 1)
    left join public.purchase_orders po on r.kind = 'intake' and r.reference is not null and po.po_number = split_part(r.reference, ' · ', 1)
    left join public.suppliers sup on sup.id = po.supplier_id
    left join public.profiles actor on actor.id = r.actor_id
    left join lateral (
      select array_agg(distinct x.influx_id) filter (where x.influx_id is not null) as influx,
             array_agg(distinct b.batch_code) filter (where b.batch_code is not null) as codes
        from public.batch_allocations a join public.stock_batches b on b.id = a.batch_id
        left join public.stock_movements x on x.id = b.source_movement_id
       where r.quantity < 0 and a.movement_id = r.id
    ) src on true
    left join lateral (
      select ap.requested_by, ap.decided_by from public.support_approvals ap
       where r.ticket_id is not null and ap.ticket_id = r.ticket_id and ap.details->'movement_ids' ? r.id::text
       limit 1
    ) ap on true
    left join public.profiles raiser on raiser.id = case when r.kind in ('stock_lost', 'stock_found') then t.user_id end
    left join public.profiles asker on asker.id = ap.requested_by
    left join public.profiles approver on approver.id = ap.decided_by
   where r.shown <> 0;
$$;
revoke execute on function public.report_stock_lines_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;

create or replace function public.report_stock_inward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                           p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable security definer set search_path = public as $$
  select (x.line).* from public.report_stock_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
   where x.in_period and (x.line).quantity > 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;
create or replace function public.report_stock_outward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                            p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable security definer set search_path = public as $$
  select (x.line).* from public.report_stock_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
   where x.in_period and (x.line).quantity < 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;
create or replace function public.report_stock_net_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                        p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_net_line language sql stable security definer set search_path = public as $$
  with l as (
    select (x.line).store_id, (x.line).product_id, (x.line).created_at, (x.line).movement_id, (x.line).quantity as shown, x.in_period
      from public.report_stock_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
  ), raw as (
    -- Every line as recorded, for the check against the stock held.
    select m.store_id, m.product_id, sum(m.quantity)::int as total,
           (array_agg(m.quantity_after order by m.created_at desc, m.id desc))[1] as last_after
      from public.stock_movements m
     where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
       and m.created_at < (p_to + 1)::timestamptz
     group by m.store_id, m.product_id
  ), sums as (
    select store_id, product_id,
           coalesce(sum(shown) filter (where not in_period), 0)::int as opening,
           coalesce(sum(shown) filter (where in_period and shown > 0), 0)::int as inward,
           coalesce(-sum(shown) filter (where in_period and shown < 0), 0)::int as outward,
           coalesce(sum(shown), 0)::int as closing
      from l group by store_id, product_id
  ), keys as (
    select store_id, product_id from raw
    union
    select i.store_id, i.product_id from public.inventory i
     where i.quantity <> 0 and (p_store_id is null or i.store_id = p_store_id) and (p_product_id is null or i.product_id = p_product_id)
  ), held as (
    select k.store_id, k.product_id, coalesce(x.opening, 0) as opening, coalesce(x.inward, 0) as inward, coalesce(x.outward, 0) as outward,
           coalesce(x.closing, 0) as closing, coalesce(r.total, 0) as raw_total,
           case when (p_to + 1)::timestamptz > now() then coalesce(i.quantity, 0) else coalesce(r.last_after, 0) end as held_raw
      from keys k
      left join sums x on x.store_id = k.store_id and x.product_id = k.product_id
      left join raw r on r.store_id = k.store_id and r.product_id = k.product_id
      left join public.inventory i on i.store_id = k.store_id and i.product_id = k.product_id
  )
  select h.store_id, s.code, s.name, h.product_id, p.item_code, p.name, p.unit_label,
         h.opening, h.inward, h.outward, h.closing,
         (h.held_raw + h.closing - h.raw_total)::int,  -- what is held, less what the lists hide
         h.raw_total = h.held_raw
    from held h join public.stores s on s.id = h.store_id join public.products p on p.id = h.product_id
   where h.opening <> 0 or h.inward <> 0 or h.outward <> 0 or h.closing <> 0 or h.held_raw <> 0 or h.raw_total <> h.held_raw
   order by s.name, p.name;
$$;
revoke execute on function public.report_stock_inward_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_outward_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_net_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;

-- Who may read a location's registers: as the stock_movements rows (support and admins anywhere,
-- a shop's own people at their shop). Without a location: support and admins only.
create or replace function public.stock_register_check(p_from date, p_to date, p_store_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_support() or (p_store_id is not null and public.current_role() = 'partner' and public.is_store_member(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.stock_register_check(date, date, uuid) from public, anon, authenticated, service_role;

create or replace function public.stock_inward_register(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns setof public.stock_register_line language plpgsql stable security definer set search_path = public as $$
begin
  perform public.stock_register_check(p_from, p_to, p_store_id);
  return query select * from public.report_stock_inward_core(p_from, p_to, p_store_id, p_product_id, null, null);
end;
$$;
create or replace function public.stock_outward_register(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns setof public.stock_register_line language plpgsql stable security definer set search_path = public as $$
begin
  perform public.stock_register_check(p_from, p_to, p_store_id);
  return query select * from public.report_stock_outward_core(p_from, p_to, p_store_id, p_product_id, null, null);
end;
$$;
create or replace function public.stock_net_register(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns setof public.stock_net_line language plpgsql stable security definer set search_path = public as $$
begin
  perform public.stock_register_check(p_from, p_to, p_store_id);
  return query select * from public.report_stock_net_core(p_from, p_to, p_store_id, p_product_id, null, null);
end;
$$;
revoke execute on function public.stock_inward_register(date, date, uuid, uuid) from public, anon, service_role;
revoke execute on function public.stock_outward_register(date, date, uuid, uuid) from public, anon, service_role;
revoke execute on function public.stock_net_register(date, date, uuid, uuid) from public, anon, service_role;
grant execute on function public.stock_inward_register(date, date, uuid, uuid) to authenticated;
grant execute on function public.stock_outward_register(date, date, uuid, uuid) to authenticated;
grant execute on function public.stock_net_register(date, date, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Changing a past stock line (the database owner only)
-- ---------------------------------------------------------------------------
-- Sets a stock line's quantity (same direction; 0 removes the line). Everything that follows it
-- follows: quantity_after of the line and every later line for the item at the location, the
-- stock held (inventory.quantity, without a new line), and its batches: an intake or opening
-- line's own batch grows or shrinks (received and left); a line going in more puts the units in
-- its batch (or the pool), going in less takes them back (refused when they have gone out since:
-- BATCH_USED); a line going out less gives units back to the batches it took them from (last
-- first), going out more takes them from its batches, then first to expire (BATCH_SHORT when
-- there are none). Refuses a change that would take the running balance below 0
-- (STOCK_WOULD_GO_NEGATIVE). Purchase orders, bills, orders and reservations are not touched.
create or replace function core.stock_line_set_quantity(p_movement_id uuid, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = core, public as $$
declare
  m public.stock_movements%rowtype;
  v_inv integer;
  v_delta integer;
  v_left integer;
  v_take integer;
  v_batch uuid;
  a record;
  b record;
begin
  select * into m from public.stock_movements where id = p_movement_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform 1 from public.inventory where store_id = m.store_id and product_id = m.product_id for update;
  select * into m from public.stock_movements where id = p_movement_id for update;
  if p_quantity is null or (p_quantity <> 0 and sign(p_quantity) <> sign(m.quantity)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';  -- a line keeps its direction
  end if;
  v_delta := p_quantity - m.quantity;
  if v_delta = 0 then
    return jsonb_build_object('movement_id', m.id, 'quantity', m.quantity, 'changed', 0);
  end if;

  -- The running balance from this line on.
  update public.stock_movements set quantity_after = quantity_after + v_delta
   where store_id = m.store_id and product_id = m.product_id and (id = m.id or created_at > m.created_at);
  if exists (select 1 from public.stock_movements where store_id = m.store_id and product_id = m.product_id
                and (id = m.id or created_at > m.created_at) and quantity_after < 0) then
    raise exception 'STOCK_WOULD_GO_NEGATIVE' using errcode = 'P0001';
  end if;

  -- The stock held, without writing a line for it.
  perform set_config('ration.stock_restate', 'on', true);
  update public.inventory set quantity = quantity + v_delta, updated_at = now()
   where store_id = m.store_id and product_id = m.product_id
  returning quantity into v_inv;
  perform set_config('ration.stock_restate', '', true);
  if v_inv is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Its batches.
  if m.quantity > 0 and v_delta > 0 then
    select x.batch_id into v_batch from public.batch_allocations x join public.stock_batches sb on sb.id = x.batch_id
     where x.movement_id = m.id and sb.status = 'active' order by (sb.source_movement_id = m.id) desc, x.id limit 1;
    v_batch := coalesce(v_batch, public.stock_pool(m.store_id, m.product_id));
    update public.stock_batches set quantity_left = quantity_left + v_delta,
           quantity_received = quantity_received + case when source_movement_id = m.id then v_delta else 0 end
     where id = v_batch;
    update public.batch_allocations set quantity = quantity + v_delta
     where id = (select id from public.batch_allocations where movement_id = m.id and batch_id = v_batch order by id limit 1);
    if not found then
      insert into public.batch_allocations (movement_id, batch_id, quantity) values (m.id, v_batch, v_delta);
    end if;
  elsif m.quantity > 0 then
    v_left := -v_delta;
    for a in select x.id, x.batch_id, x.quantity, sb.quantity_left, sb.source_movement_id
               from public.batch_allocations x join public.stock_batches sb on sb.id = x.batch_id
              where x.movement_id = m.id and x.quantity > 0 order by x.id desc for update of sb
    loop
      exit when v_left <= 0;
      v_take := least(v_left, a.quantity, a.quantity_left);
      continue when v_take <= 0;
      update public.stock_batches set quantity_left = quantity_left - v_take,
             quantity_received = quantity_received - case when source_movement_id = m.id then v_take else 0 end
       where id = a.batch_id;
      if a.quantity = v_take then
        delete from public.batch_allocations where id = a.id;
      else
        update public.batch_allocations set quantity = quantity - v_take where id = a.id;
      end if;
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception 'BATCH_USED' using errcode = 'P0001';  -- those units have gone out since
    end if;
  elsif v_delta > 0 then
    -- Out less: units back to the batches it took them from, last first.
    v_left := v_delta;
    for a in select x.id, x.batch_id, x.quantity from public.batch_allocations x
              where x.movement_id = m.id and x.quantity < 0 order by x.id desc
    loop
      exit when v_left <= 0;
      v_take := least(v_left, -a.quantity);
      update public.stock_batches set quantity_left = quantity_left + v_take where id = a.batch_id;
      if -a.quantity = v_take then
        delete from public.batch_allocations where id = a.id;
      else
        update public.batch_allocations set quantity = quantity + v_take where id = a.id;
      end if;
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      perform public.batch_move(public.stock_pool(m.store_id, m.product_id), m.id, v_left);
    end if;
  else
    -- Out more: from the batches it already took from, then first to expire.
    v_left := -v_delta;
    for b in select sb.id, sb.quantity_left from public.stock_batches sb
              where sb.store_id = m.store_id and sb.product_id = m.product_id and sb.quantity_left > 0 and sb.status = 'active'
              order by exists (select 1 from public.batch_allocations x where x.movement_id = m.id and x.batch_id = sb.id) desc,
                       sb.expiry_date nulls last, sb.received_at, sb.id
              for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, b.quantity_left);
      perform public.batch_move(b.id, m.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception 'BATCH_SHORT' using errcode = 'P0001';
    end if;
  end if;

  if p_quantity = 0 then
    delete from public.batch_allocations where movement_id = m.id and quantity = 0;
    delete from public.stock_batches sb where sb.source_movement_id = m.id and sb.quantity_received = 0 and sb.quantity_left = 0
       and not exists (select 1 from public.batch_allocations x where x.batch_id = sb.id);
    delete from public.freshness_breaches where movement_id = m.id;
    delete from public.stock_movements where id = m.id;
  else
    update public.stock_movements set quantity = p_quantity where id = m.id;
  end if;
  return jsonb_build_object('movement_id', m.id, 'kind', m.kind, 'quantity_before', m.quantity, 'quantity', p_quantity, 'changed', v_delta,
                            'stock_now', v_inv,
                            'later_lines', (select count(*) from public.stock_movements where store_id = m.store_id and product_id = m.product_id and created_at > m.created_at));
end;
$$;
revoke execute on function core.stock_line_set_quantity(uuid, integer) from public, anon, authenticated, service_role;

-- Inserts a stock line in the past (at p_at, not in the future) and carries it through: its
-- running balance from the lines before it, quantity_after of every later line for the item at the
-- location, the stock held (inventory.quantity, without a new line) and the batches. An intake or
-- opening line starts its own batch (received at p_at, with p_batch_code / p_expiry) and gets its
-- Influx ID for p_at's month (core.next_influx_id; p_influx_id keeps one brought along); returns of
-- every kind go back to the batches their order took from; other lines in go to the item's pool.
-- p_batches, [{batch_id, quantity}] (quantities above 0), names the batches instead; an outgoing
-- line without it takes first to expire from the batches that were there at p_at (then any other).
-- Refuses as core.stock_line_set_quantity: STOCK_WOULD_GO_NEGATIVE, BATCH_SHORT, BAD_REQUEST.
-- Orders, holds, purchase orders and bills are left to the caller. Answers the line's id and ID.
create or replace function core.stock_line_insert_at(
  p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_at timestamptz,
  p_reference text default null, p_note text default null, p_actor uuid default null, p_unit_cost bigint default null,
  p_batches jsonb default null, p_batch_code text default null, p_expiry date default null,
  p_ticket_id uuid default null, p_influx_id text default null
) returns jsonb language plpgsql security definer set search_path = core, public as $$
declare
  v_before integer;
  v_id uuid;
  v_inv integer;
  v_left integer;
  v_take integer;
  e record;
  b record;
begin
  if p_quantity is null or p_quantity = 0 or p_at is null or p_at > now() or p_kind is null
     or (p_batches is not null and jsonb_typeof(p_batches) <> 'array') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform set_config('ration.stock_restate', 'on', true);
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, p_product_id, 0) on conflict do nothing;
  perform set_config('ration.stock_restate', '', true);
  perform 1 from public.inventory where store_id = p_store_id and product_id = p_product_id for update;

  -- The balance just before it, and the line itself.
  select quantity_after into v_before from public.stock_movements
   where store_id = p_store_id and product_id = p_product_id and created_at <= p_at
   order by created_at desc, id desc limit 1;
  if coalesce(v_before, 0) + p_quantity < 0 then
    raise exception 'STOCK_WOULD_GO_NEGATIVE' using errcode = 'P0001';
  end if;
  perform set_config('ration.batch_code', coalesce(nullif(trim(p_batch_code), ''), ''), true);
  perform set_config('ration.batch_expiry', coalesce(p_expiry::text, ''), true);
  perform set_config('ration.batch_skip', case when p_quantity < 0 or p_batches is not null then 'on' else '' end, true);
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, note, actor_id, ticket_id, influx_id, created_at)
  values (p_store_id, p_product_id, p_kind, p_quantity, coalesce(v_before, 0) + p_quantity, p_unit_cost, nullif(p_reference, ''), nullif(p_note, ''),
          p_actor, p_ticket_id, p_influx_id, p_at)
  returning id into v_id;
  perform set_config('ration.batch_skip', '', true);
  perform set_config('ration.batch_code', '', true);
  perform set_config('ration.batch_expiry', '', true);

  -- Every later line, and the stock held.
  update public.stock_movements set quantity_after = quantity_after + p_quantity
   where store_id = p_store_id and product_id = p_product_id and created_at > p_at and id <> v_id;
  if exists (select 1 from public.stock_movements where store_id = p_store_id and product_id = p_product_id and created_at > p_at and quantity_after < 0) then
    raise exception 'STOCK_WOULD_GO_NEGATIVE' using errcode = 'P0001';
  end if;
  perform set_config('ration.stock_restate', 'on', true);
  update public.inventory set quantity = quantity + p_quantity, updated_at = now()
   where store_id = p_store_id and product_id = p_product_id and quantity + p_quantity >= 0
  returning quantity into v_inv;
  perform set_config('ration.stock_restate', '', true);
  if v_inv is null then
    raise exception 'STOCK_WOULD_GO_NEGATIVE' using errcode = 'P0001';
  end if;

  -- Its batches, when the trigger did not place it.
  if p_batches is not null then
    v_left := abs(p_quantity);
    for e in select (x->>'batch_id')::uuid as batch_id, (x->>'quantity')::int as quantity from jsonb_array_elements(p_batches) x loop
      if e.quantity is null or e.quantity <= 0 or e.quantity > v_left
         or not exists (select 1 from public.stock_batches where id = e.batch_id and store_id = p_store_id and product_id = p_product_id
                          and (p_quantity > 0 or quantity_left >= e.quantity)) then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      perform public.batch_move(e.batch_id, v_id, sign(p_quantity)::int * e.quantity);
      v_left := v_left - e.quantity;
    end loop;
    if v_left <> 0 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';  -- the batches must add up to the line
    end if;
  elsif p_quantity < 0 then
    v_left := -p_quantity;
    for b in select id, quantity_left from public.stock_batches
              where store_id = p_store_id and product_id = p_product_id and quantity_left > 0 and status = 'active'
              order by (received_at <= p_at) desc, expiry_date nulls last, received_at, id
              for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, b.quantity_left);
      perform public.batch_move(b.id, v_id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception 'BATCH_SHORT' using errcode = 'P0001';
    end if;
  end if;
  return jsonb_build_object('movement_id', v_id, 'influx_id', (select influx_id from public.stock_movements where id = v_id),
                            'quantity_after', coalesce(v_before, 0) + p_quantity, 'stock_now', v_inv,
                            'later_lines', (select count(*) from public.stock_movements where store_id = p_store_id and product_id = p_product_id and created_at > p_at));
end;
$$;
revoke execute on function core.stock_line_insert_at(uuid, uuid, text, integer, timestamptz, text, text, uuid, bigint, jsonb, text, date, uuid, text)
  from public, anon, authenticated, service_role;
