-- 0036: store accuracy (no AI). Batches with expiry, first-to-expire out, recalls, rack positions,
-- barcodes, "can't find this item" reports and which items to count first.
--
-- * stock_batches: every unit in stock belongs to a batch. Goods received may name a batch / lot
--   and expiry; otherwise units go to the item's "no batch" pool at that location. Units leaving
--   stock (sales, outtake, damage, transfers, counts) come out of the batch that expires first
--   (no-expiry last). batch_allocations records which batch every stock line moved, so a batch can
--   be traced to the orders that received it. The sum of a location's batches equals its stock.
-- * Blocking a batch (a recall, a quality problem) takes its units out of sale with an outtake line
--   naming the batch; unblocking puts them back. A blocked or expired batch can be written off.
-- * inventory.bin: where the item sits (e.g. A3-2), shown to pickers. products.barcode: scanned at
--   goods received and in searches.
-- * pick_failures: store staff report an item they cannot find while packing an order. Reports
--   and stock movements drive a fixed scoring of which items to count first.
-- * Simulated orders never touch batches (their stock lines are balanced, 0031).

alter table public.products add column barcode text check (barcode ~ '^[0-9]{8,14}$');
create unique index products_barcode_idx on public.products (barcode) where barcode is not null;
alter table public.inventory add column bin text check (bin is null or length(bin) between 1 and 20);

-- ---------------------------------------------------------------------------
-- Batches
-- ---------------------------------------------------------------------------
create table public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  batch_code text check (batch_code is null or length(batch_code) between 1 and 40),  -- null: the "no batch" pool
  expiry_date date,
  received_at timestamptz not null default now(),
  reference text,                     -- supplier bill of the goods received
  unit_cost bigint,
  quantity_received integer not null default 0,
  quantity_left integer not null default 0 check (quantity_left >= 0),
  status text not null default 'active' check (status in ('active', 'blocked', 'written_off')),
  held integer not null default 0 check (held >= 0),   -- units taken out of sale while blocked
  status_reason text,
  status_by uuid references public.profiles (id),
  status_at timestamptz,
  created_at timestamptz not null default now()
);
create index stock_batches_pick_idx on public.stock_batches (store_id, product_id, status, expiry_date nulls last, received_at);
create index stock_batches_expiry_idx on public.stock_batches (store_id, expiry_date) where quantity_left > 0 and expiry_date is not null;
create unique index stock_batches_pool_idx on public.stock_batches (store_id, product_id) where batch_code is null and expiry_date is null and status = 'active';
alter table public.stock_batches enable row level security;
create policy "stock_batches read" on public.stock_batches for select
  using (public.is_support() or public.is_location_staff(store_id) or (public.current_role() = 'partner' and public.is_store_member(store_id)));

create table public.batch_allocations (
  id bigint generated always as identity primary key,
  movement_id uuid not null,          -- the stock line (no foreign key: history stays if a line is removed)
  batch_id uuid not null references public.stock_batches (id) on delete cascade,
  quantity integer not null check (quantity <> 0),  -- signed like the stock line: + in, - out
  created_at timestamptz not null default now()
);
create index batch_allocations_movement_idx on public.batch_allocations (movement_id);
create index batch_allocations_batch_idx on public.batch_allocations (batch_id, created_at);
alter table public.batch_allocations enable row level security;
create policy "batch_allocations read" on public.batch_allocations for select
  using (public.is_support() or exists (select 1 from public.stock_batches b where b.id = batch_id and public.is_location_staff(b.store_id)));

-- The item's "no batch" pool at a location (created when first needed).
create or replace function public.stock_pool(p_store_id uuid, p_product_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  select id into v_id from public.stock_batches
   where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active';
  if v_id is null then
    insert into public.stock_batches (store_id, product_id) values (p_store_id, p_product_id)
    on conflict do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.stock_batches
       where store_id = p_store_id and product_id = p_product_id and batch_code is null and expiry_date is null and status = 'active';
    end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.batch_move(p_batch_id uuid, p_movement_id uuid, p_quantity integer)
returns void language sql security definer set search_path = public as $$
  update public.stock_batches set quantity_left = quantity_left + p_quantity where id = p_batch_id;
  insert into public.batch_allocations (movement_id, batch_id, quantity) values (p_movement_id, p_batch_id, p_quantity);
$$;

-- Every stock line moves batches. Callers may name the batch (ration.batch_id) or describe a new
-- one for goods received (ration.batch_code, ration.batch_expiry).
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  b record;
  a record;
begin
  -- Simulated orders' lines, and the stock-in lines that balance them, leave batches alone.
  if coalesce(current_setting('ration.sim_stock', true), '') = 'on'
     or (new.reference is not null and exists (select 1 from public.simulated_orders where order_number = new.reference)) then
    return null;
  end if;

  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind = 'intake' and (v_code is not null or v_expiry is not null) then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
      values (new.store_id, new.product_id, coalesce(v_code, 'Received ' || to_char(new.created_at, 'YYYY-MM-DD')), v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at)
      returning id into v_batch;
      update public.stock_batches set quantity_left = quantity_left + new.quantity where id = v_batch;
      insert into public.batch_allocations (movement_id, batch_id, quantity) values (new.id, v_batch, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind = 'return' and new.reference is not null then
      -- Goods coming back from an order go back to the batches that order took them from.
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

  -- Out: the named batch first, then active batches, first to expire first (no expiry last).
  v_left := -new.quantity;
  for b in
    select id, quantity_left from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc, expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;
create trigger stock_movements_batches after insert on public.stock_movements
  for each row execute function public.stock_movements_batches();

-- What is in stock today becomes each item's "no batch" pool.
insert into public.stock_batches (store_id, product_id, quantity_received, quantity_left)
select store_id, product_id, quantity, quantity from public.inventory where quantity > 0;

-- Goods received with a batch / lot and expiry (admins anywhere; a shop's own people at the shop).
-- Same rules as 0028, plus the batch.
drop function public.staff_record_stock(uuid, uuid, text, integer, text, text, bigint, boolean);
create function public.staff_record_stock(
  p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null, p_reference text default null,
  p_unit_cost bigint default null, p_force boolean default false, p_batch_code text default null, p_expiry date default null
) returns integer language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_after integer;
begin
  if not (public.is_admin() or (v_kind = 'retailer' and public.is_store_member(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_kind is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select owner_store_id from public.products where id = p_product_id) is distinct from null
     and (select owner_store_id from public.products where id = p_product_id) <> p_store_id then
    raise exception 'SHOP_ITEM' using errcode = 'P0001';
  end if;
  if p_kind = 'intake' then
    perform set_config('ration.batch_code', coalesce(nullif(trim(p_batch_code), ''), ''), true);
    perform set_config('ration.batch_expiry', coalesce(p_expiry::text, ''), true);
  end if;
  v_after := public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end, true);
  perform set_config('ration.batch_code', '', true);
  perform set_config('ration.batch_expiry', '', true);
  return v_after;
end;
$$;

-- Block (recall, quality), unblock, write off. Admins.
create or replace function public.admin_set_batch_status(p_batch_id uuid, p_action text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.stock_batches%rowtype;
  v_label text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into b from public.stock_batches where id = p_batch_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_label := 'Batch ' || coalesce(b.batch_code, 'without a code') || coalesce(' (expires ' || to_char(b.expiry_date, 'DD Mon YYYY') || ')', '');
  if p_action = 'block' then
    if b.status <> 'active' then
      raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
    end if;
    if nullif(trim(p_reason), '') is null then
      raise exception 'REASON_REQUIRED' using errcode = 'P0001';
    end if;
    if b.quantity_left > 0 then
      perform set_config('ration.batch_id', b.id::text, true);
      perform public.apply_stock_change(b.store_id, b.product_id, -b.quantity_left, 'outtake', v_label, 'Blocked: ' || trim(p_reason), null, true);
      perform set_config('ration.batch_id', '', true);
    end if;
    update public.stock_batches set status = 'blocked', held = b.quantity_left, status_reason = trim(p_reason), status_by = auth.uid(), status_at = now() where id = b.id;
  elsif p_action = 'unblock' then
    if b.status <> 'blocked' then
      raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
    end if;
    if b.held > 0 then
      perform set_config('ration.batch_id', b.id::text, true);
      perform public.apply_stock_change(b.store_id, b.product_id, b.held, 'return', v_label, 'Unblocked' || coalesce(': ' || nullif(trim(p_reason), ''), ''), null, true);
      perform set_config('ration.batch_id', '', true);
    end if;
    update public.stock_batches set status = 'active', held = 0, status_reason = nullif(trim(p_reason), ''), status_by = auth.uid(), status_at = now() where id = b.id;
  elsif p_action = 'write_off' then
    if b.status = 'written_off' then
      raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
    end if;
    if b.status = 'active' and b.quantity_left > 0 then
      perform set_config('ration.batch_id', b.id::text, true);
      perform public.apply_stock_change(b.store_id, b.product_id, -b.quantity_left, 'damage', v_label, 'Written off' || coalesce(': ' || nullif(trim(p_reason), ''), ''), null, true);
      perform set_config('ration.batch_id', '', true);
    end if;
    -- A blocked batch's units already left stock when it was blocked.
    update public.stock_batches set status = 'written_off', held = 0, status_reason = nullif(trim(p_reason), ''), status_by = auth.uid(), status_at = now() where id = b.id;
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return (select to_jsonb(x) from public.stock_batches x where id = b.id);
end;
$$;

-- Where a batch went: orders that received it (with the customer, for a recall), and other lines.
create or replace function public.admin_batch_trace(p_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'batch', (select to_jsonb(b) || jsonb_build_object('product', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code, 'store', s.name)
                from public.stock_batches b join public.products p on p.id = b.product_id join public.stores s on s.id = b.store_id where b.id = p_batch_id),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'delivered_at', o.delivered_at,
                                                            'customer', pr.full_name, 'phone', pr.phone, 'quantity', x.qty) order by o.created_at desc)
                          from (select m.reference, -sum(a.quantity)::int as qty
                                  from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
                                 where a.batch_id = p_batch_id and m.kind in ('sale', 'return') group by m.reference having -sum(a.quantity) > 0) x
                          join public.orders o on o.order_number = x.reference
                          left join public.profiles pr on pr.id = o.user_id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('at', m.created_at, 'kind', m.kind, 'quantity', a.quantity, 'reference', m.reference, 'note', m.note) order by m.created_at desc)
                         from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
                        where a.batch_id = p_batch_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- "Can't find this item" and which items to count first
-- ---------------------------------------------------------------------------
create table public.pick_failures (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  order_id uuid,                      -- no foreign key: kept if the order is voided
  note text,
  reported_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id),
  resolution text
);
create index pick_failures_open_idx on public.pick_failures (store_id, created_at desc) where resolved_at is null;
alter table public.pick_failures enable row level security;
create policy "pick_failures read" on public.pick_failures for select using (public.is_support() or public.is_location_staff(store_id));

-- Store staff (or an admin) packing an order report a line they cannot find. Stock does not
-- change: someone counts the item, which corrects the register if it really is missing.
create or replace function public.report_pick_failure(p_order_item_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store uuid;
  v_product uuid;
  v_order uuid;
  v_id uuid;
begin
  select o.store_id, i.product_id, o.id into v_store, v_product, v_order
    from public.order_items i join public.orders o on o.id = i.order_id where i.id = p_order_item_id;
  if v_store is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_location_staff(v_store) or (public.current_role() = 'partner' and public.is_store_member(v_store))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.pick_failures (store_id, product_id, order_id, note, reported_by)
  values (v_store, v_product, v_order, nullif(trim(p_note), ''), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.resolve_pick_failures(p_store_id uuid, p_product_id uuid, p_resolution text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.pick_failures set resolved_at = now(), resolved_by = auth.uid(), resolution = coalesce(nullif(trim(p_resolution), ''), 'Checked')
   where store_id = p_store_id and product_id = p_product_id and resolved_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Items to count first at a location, by a fixed score (shown with its reasons): "can't find"
-- reports, recent register corrections, how fast it moves, days since the last count, expiry.
create or replace function public.stock_check_priorities(p_store_id uuid, p_limit integer default 50)
returns table (product_id uuid, item_code text, name text, unit_label text, bin text, quantity integer, score numeric,
               cant_find integer, corrections integer, moves_7d integer, days_since_count integer, expiring integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  with f as (
    select x.product_id, count(*)::int as n from public.pick_failures x
     where x.store_id = p_store_id and x.resolved_at is null group by x.product_id
  ), m as (
    select x.product_id,
           count(*) filter (where x.kind in ('count', 'adjustment') and x.created_at > now() - interval '30 days')::int as corrections,
           count(*) filter (where x.created_at > now() - interval '7 days')::int as moves,
           max(x.created_at) filter (where x.kind = 'count') as last_count
      from public.stock_movements x where x.store_id = p_store_id group by x.product_id
  ), e as (
    select b.product_id, sum(b.quantity_left)::int as n from public.stock_batches b
     where b.store_id = p_store_id and b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= current_date + 7 group by b.product_id
  ), s as (
    select i.product_id, i.bin, i.quantity,
           coalesce(f.n, 0) as cant_find, coalesce(m.corrections, 0) as corrections, coalesce(m.moves, 0) as moves,
           coalesce(extract(day from now() - m.last_count)::int, 999) as days_since, coalesce(e.n, 0) as expiring
      from public.inventory i
      left join f on f.product_id = i.product_id left join m on m.product_id = i.product_id left join e on e.product_id = i.product_id
     where i.store_id = p_store_id and (i.quantity > 0 or f.n > 0)
  )
  select s.product_id, p.item_code, p.name, p.unit_label, s.bin, s.quantity,
         (s.cant_find * 10 + s.corrections * 3 + least(s.moves, 30) * 0.5 + least(s.days_since, 60) * 0.2 + case when s.expiring > 0 then 5 else 0 end)::numeric as score,
         s.cant_find, s.corrections, s.moves, nullif(s.days_since, 999), s.expiring
    from s join public.products p on p.id = s.product_id
   order by 7 desc, p.name
   limit greatest(1, least(coalesce(p_limit, 50), 500));
end;
$$;

-- Rack position of an item at a location (store staff of that location, or admins).
create or replace function public.set_item_bin(p_store_id uuid, p_product_id uuid, p_bin text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.inventory set bin = nullif(upper(trim(p_bin)), '') where store_id = p_store_id and product_id = p_product_id;
end;
$$;

revoke execute on function public.stock_pool(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.batch_move(uuid, uuid, integer) from public, anon, authenticated;
