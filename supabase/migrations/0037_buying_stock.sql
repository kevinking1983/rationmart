-- 0037: buying stock (no AI). Suppliers, purchase orders, receiving against them, supplier claims,
-- reorder suggestions and supplier scorecards. RATION's dark stores and godowns; admins.
--
-- * suppliers and supplier_products (their code, case size, minimum order, last price).
-- * purchase_orders / purchase_order_lines: draft -> sent -> partly received / received (or
--   cancelled). Receiving records goods received in the stock register (with batch and expiry,
--   reference = PO number), rejected units become a supplier claim, and a price that moved more
--   than 5 % from the last one is flagged.
-- * supplier_claims: damaged, expired, short or rejected goods to recover from a supplier, with
--   status (open -> claimed -> credited / written off).
-- * admin_reorder_suggestions: a fixed formula (not AI) that suggests what to order: average daily
--   sales over 28 days counted only on days the item was in stock, the supplier's lead time, a
--   safety buffer and cover days, rounded up to case size and minimum order, optionally within a
--   budget. Suggestions are only drafts: a person creates and sends the order.
-- * admin_supplier_scorecard: on-time deliveries, fill rate, rejections, claims, price changes, and
--   categories that depend on one supplier.

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  contact_name text,
  phone text,
  email text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  address text,
  lead_time_days integer not null default 2 check (lead_time_days between 0 and 60),   -- promised days from order to delivery
  payment_terms_days integer not null default 0 check (payment_terms_days between 0 and 180),
  min_order_value bigint not null default 0 check (min_order_value >= 0),               -- paise
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.suppliers enable row level security;
create policy "suppliers admin" on public.suppliers for all using (public.is_admin()) with check (public.is_admin());
create trigger suppliers_set_updated_at before update on public.suppliers for each row execute function public.set_updated_at();

create table public.supplier_products (
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  supplier_code text,
  case_size integer not null default 1 check (case_size between 1 and 10000),
  min_order_qty integer not null default 1 check (min_order_qty between 1 and 100000),
  last_price bigint check (last_price is null or last_price > 0),                       -- paise per unit
  price_updated_at timestamptz,
  is_preferred boolean not null default false,
  primary key (supplier_id, product_id)
);
create unique index supplier_products_preferred_idx on public.supplier_products (product_id) where is_preferred;
alter table public.supplier_products enable row level security;
create policy "supplier_products admin" on public.supplier_products for all using (public.is_admin()) with check (public.is_admin());

create table public.supplier_price_history (
  id bigint generated always as identity primary key,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  unit_price bigint not null,
  previous_price bigint,
  purchase_order_id uuid,
  recorded_at timestamptz not null default now()
);
create index supplier_price_history_idx on public.supplier_price_history (supplier_id, product_id, recorded_at desc);
alter table public.supplier_price_history enable row level security;
create policy "supplier_price_history admin read" on public.supplier_price_history for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Purchase orders
-- ---------------------------------------------------------------------------
create sequence public.purchase_order_seq;

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique default ('PO' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.purchase_order_seq')::text, 5, '0')),
  supplier_id uuid not null references public.suppliers (id),
  store_id uuid not null references public.stores (id),
  status text not null default 'draft' check (status in ('draft', 'sent', 'partly_received', 'received', 'cancelled')),
  expected_at date,
  notes text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index purchase_orders_status_idx on public.purchase_orders (status, created_at desc);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id, created_at desc);
alter table public.purchase_orders enable row level security;
create policy "purchase_orders admin read" on public.purchase_orders for select using (public.is_admin());
create trigger purchase_orders_set_updated_at before update on public.purchase_orders for each row execute function public.set_updated_at();

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity_ordered integer not null check (quantity_ordered > 0),
  unit_price bigint check (unit_price is null or unit_price > 0),   -- expected, paise
  quantity_received integer not null default 0 check (quantity_received >= 0),
  quantity_rejected integer not null default 0 check (quantity_rejected >= 0),
  unique (purchase_order_id, product_id)
);
alter table public.purchase_order_lines enable row level security;
create policy "purchase_order_lines admin read" on public.purchase_order_lines for select using (public.is_admin());

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  received_at timestamptz not null default now(),
  received_by uuid references public.profiles (id),
  bill_reference text,
  days_late integer,                  -- against the expected date (negative: early)
  lines jsonb not null,               -- [{line_id, product_id, received, rejected, unit_price, batch_code, expiry}]
  note text
);
alter table public.purchase_receipts enable row level security;
create policy "purchase_receipts admin read" on public.purchase_receipts for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Supplier claims (returns and recovery)
-- ---------------------------------------------------------------------------
create table public.supplier_claims (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id),
  store_id uuid references public.stores (id),
  purchase_order_id uuid references public.purchase_orders (id) on delete set null,
  product_id uuid references public.products (id),
  batch_id uuid references public.stock_batches (id) on delete set null,
  reason text not null check (reason in ('rejected_delivery', 'damaged', 'expired', 'short', 'quality', 'price')),
  quantity integer check (quantity is null or quantity > 0),
  amount bigint not null default 0 check (amount >= 0),             -- paise claimed
  status text not null default 'open' check (status in ('open', 'claimed', 'credited', 'written_off')),
  credited_amount bigint check (credited_amount is null or credited_amount >= 0),
  reference text,                     -- supplier's credit note number
  notes text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index supplier_claims_status_idx on public.supplier_claims (status, created_at desc);
alter table public.supplier_claims enable row level security;
create policy "supplier_claims admin" on public.supplier_claims for all using (public.is_admin()) with check (public.is_admin());
create trigger supplier_claims_set_updated_at before update on public.supplier_claims for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Purchase order actions (admins)
-- ---------------------------------------------------------------------------
-- Creates or replaces a draft. p_lines: [{product_id, quantity, unit_price?}] (price defaults to the
-- supplier's last price).
create or replace function public.admin_save_purchase_order(p_id uuid, p_supplier_id uuid, p_store_id uuid, p_lines jsonb, p_expected_at date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0
     or exists (select 1 from jsonb_array_elements(p_lines) e where coalesce((e->>'quantity')::int, 0) <= 0) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.purchase_orders (supplier_id, store_id, expected_at, notes, created_by)
    values (p_supplier_id, p_store_id,
            coalesce(p_expected_at, current_date + (select lead_time_days from public.suppliers where id = p_supplier_id)),
            nullif(trim(p_notes), ''), auth.uid())
    returning id into v_id;
  else
    update public.purchase_orders set supplier_id = p_supplier_id, store_id = p_store_id, expected_at = coalesce(p_expected_at, expected_at), notes = nullif(trim(p_notes), '')
     where id = v_id and status = 'draft';
    if not found then
      raise exception 'INVALID_TRANSITION' using errcode = 'P0001';  -- only drafts change
    end if;
    delete from public.purchase_order_lines where purchase_order_id = v_id;
  end if;
  insert into public.purchase_order_lines (purchase_order_id, product_id, quantity_ordered, unit_price)
  select v_id, x.product_id, x.qty,
         coalesce(x.price, (select sp.last_price from public.supplier_products sp where sp.supplier_id = p_supplier_id and sp.product_id = x.product_id))
    from (select (e->>'product_id')::uuid as product_id, sum((e->>'quantity')::int)::int as qty, max(nullif(e->>'unit_price', '')::bigint) as price
            from jsonb_array_elements(p_lines) e group by 1) x;
  return v_id;
end;
$$;

create or replace function public.admin_set_purchase_order_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.purchase_orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.purchase_orders where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_status = 'sent' and v.status = 'draft' then
    update public.purchase_orders set status = 'sent', sent_at = now() where id = p_id;
  elsif p_status = 'cancelled' and v.status in ('draft', 'sent') then
    update public.purchase_orders set status = 'cancelled', closed_at = now() where id = p_id;
  elsif p_status = 'received' and v.status = 'partly_received' then
    -- Close a partly received order: nothing more is coming.
    update public.purchase_orders set status = 'received', closed_at = now() where id = p_id;
  else
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- Goods arrived. p_lines: [{line_id, received, rejected?, unit_price?, batch_code?, expiry?}].
-- Received units go into the stock register (reference = PO number); rejected units become a claim.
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
    select (e->>'line_id')::uuid as line_id, coalesce((e->>'received')::int, 0) as received, coalesce((e->>'rejected')::int, 0) as rejected,
           nullif(e->>'unit_price', '')::bigint as unit_price, nullif(trim(e->>'batch_code'), '') as batch_code, nullif(e->>'expiry', '')::date as expiry
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
  loop
    select * into v_line from public.purchase_order_lines where id = l.line_id and purchase_order_id = p_id for update;
    if not found or l.received < 0 or l.rejected < 0 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    continue when l.received = 0 and l.rejected = 0;
    v_price := coalesce(l.unit_price, v_line.unit_price);
    if l.received > 0 then
      perform set_config('ration.batch_code', coalesce(l.batch_code, ''), true);
      perform set_config('ration.batch_expiry', coalesce(l.expiry::text, ''), true);
      perform public.apply_stock_change(v.store_id, v_line.product_id, l.received, 'intake', v_ref, 'Purchase order received', v_price, true);
      perform set_config('ration.batch_code', '', true);
      perform set_config('ration.batch_expiry', '', true);
    end if;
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
          coalesce(p_lines, '[]'::jsonb), nullif(trim(p_note), ''));
  update public.purchase_orders
     set status = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                       then 'received' else 'partly_received' end,
         closed_at = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                          then now() end
   where id = p_id;
  return jsonb_build_object('status', (select status from public.purchase_orders where id = p_id), 'price_alerts', v_alerts, 'claims', v_claimed);
end;
$$;

create or replace function public.admin_set_claim_status(p_id uuid, p_status text, p_credited_amount bigint default null, p_reference text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.supplier_claims
     set status = p_status,
         credited_amount = case when p_status = 'credited' then coalesce(p_credited_amount, amount) else credited_amount end,
         reference = coalesce(nullif(trim(p_reference), ''), reference),
         closed_at = case when p_status in ('credited', 'written_off') then now() end
   where id = p_id
     and ((status = 'open' and p_status in ('claimed', 'credited', 'written_off')) or (status = 'claimed' and p_status in ('credited', 'written_off')));
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reorder suggestions (a fixed formula; a person decides)
-- ---------------------------------------------------------------------------
create or replace function public.admin_reorder_suggestions(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - interval '28 days';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  with sold as (
    -- Real sales only (simulated orders excluded), net of returns.
    select m.product_id, -sum(m.quantity)::numeric as units
      from public.stock_movements m
     where m.store_id = p_store_id and m.kind in ('sale', 'return') and m.created_at >= v_from
       and not exists (select 1 from public.simulated_orders s where s.order_number = m.reference)
     group by m.product_id
  ), outage as (
    -- Hours out of stock in the window, so slow sales while out are not read as low demand.
    select o.product_id, sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 86400.0 as days_out
      from public.stock_outages o where o.store_id = p_store_id and coalesce(o.ended_at, now()) > v_from group by o.product_id
  ), ordered as (
    select l.product_id, sum(greatest(0, l.quantity_ordered - l.quantity_received - l.quantity_rejected))::int as qty
      from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id
     where po.store_id = p_store_id and po.status in ('draft', 'sent', 'partly_received') group by l.product_id
  ), base as (
    select i.product_id, (i.quantity - i.reserved) as available, coalesce(od.qty, 0) as on_order,
           greatest(1, 28 - least(27, coalesce(ou.days_out, 0)))::numeric as days_in,
           coalesce(sd.units, 0) as units,
           sp.supplier_id, s.name as supplier, coalesce(s.lead_time_days, 2) as lead, coalesce(sp.case_size, 1) as case_size,
           coalesce(sp.min_order_qty, 1) as moq, coalesce(sp.last_price, (select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = i.product_id)) as price
      from public.inventory i
      left join sold sd on sd.product_id = i.product_id
      left join outage ou on ou.product_id = i.product_id
      left join ordered od on od.product_id = i.product_id
      left join public.supplier_products sp on sp.product_id = i.product_id and sp.is_preferred
      left join public.suppliers s on s.id = sp.supplier_id
     where i.store_id = p_store_id and i.listed and coalesce(sd.units, 0) > 0
  ), calc as (
    select b.*, b.units / b.days_in as daily,
           greatest(0, ceil((b.units / b.days_in) * (b.lead + p_cover_days + p_safety_days)) - (b.available + b.on_order))::int as need
      from base b
  ), sized as (
    select c.*, case when c.need <= 0 then 0 else greatest(c.moq, (ceil(c.need::numeric / c.case_size) * c.case_size)::int) end as qty,
           case when c.daily > 0 then round(c.available / c.daily, 1) end as left_days
      from calc c
  ), ranked as (
    select z.*, sum(coalesce(z.price, 0) * z.qty) over (order by z.left_days nulls last, z.product_id) as running
      from sized z where z.qty > 0
  )
  select r.product_id, p.item_code, p.name, p.unit_label, r.supplier_id, r.supplier, r.available, r.on_order,
         round(r.daily, 2), r.days_in::int, r.lead, r.left_days, r.qty, r.price, coalesce(r.price, 0) * r.qty,
         p_budget is null or r.running <= p_budget,
         format('Sells %s a day (over %s days in stock); %s available, %s on order; covers lead time %s d + %s d + %s d buffer%s',
                round(r.daily, 1), r.days_in::int, r.available, r.on_order, r.lead, p_cover_days, p_safety_days,
                case when r.supplier_id is null then '. No preferred supplier set' else '' end)
    from ranked r join public.products p on p.id = r.product_id
   order by r.left_days nulls last, p.name;
end;
$$;

-- ---------------------------------------------------------------------------
-- Supplier scorecard
-- ---------------------------------------------------------------------------
create or replace function public.admin_supplier_scorecard(p_days integer default 90)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => greatest(7, least(coalesce(p_days, 90), 730)));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'suppliers', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object(
        'id', s.id, 'name', s.name, 'lead_time_days', s.lead_time_days, 'is_active', s.is_active,
        'orders', (select count(*) from public.purchase_orders po where po.supplier_id = s.id and po.created_at >= v_from and po.status <> 'cancelled'),
        'deliveries', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id where po.supplier_id = s.id and r.received_at >= v_from),
        'on_time', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id where po.supplier_id = s.id and r.received_at >= v_from and coalesce(r.days_late, 0) <= 0),
        'avg_days_late', (select round(avg(greatest(r.days_late, 0)), 1) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id where po.supplier_id = s.id and r.received_at >= v_from),
        'ordered_units', (select coalesce(sum(l.quantity_ordered), 0) from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id where po.supplier_id = s.id and po.created_at >= v_from and po.status in ('received', 'partly_received')),
        'received_units', (select coalesce(sum(l.quantity_received), 0) from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id where po.supplier_id = s.id and po.created_at >= v_from and po.status in ('received', 'partly_received')),
        'rejected_units', (select coalesce(sum(l.quantity_rejected), 0) from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id where po.supplier_id = s.id and po.created_at >= v_from),
        'claims_open', (select coalesce(sum(c.amount), 0) from public.supplier_claims c where c.supplier_id = s.id and c.status in ('open', 'claimed')),
        'credited', (select coalesce(sum(c.credited_amount), 0) from public.supplier_claims c where c.supplier_id = s.id and c.status = 'credited' and c.closed_at >= v_from),
        'price_changes', (select count(*) from public.supplier_price_history h where h.supplier_id = s.id and h.previous_price is not null and h.recorded_at >= v_from)
      ) as x from public.suppliers s) y), '[]'::jsonb),
    'price_changes', coalesce((select jsonb_agg(jsonb_build_object('supplier', s.name, 'product', p.name, 'item_code', p.item_code, 'from', h.previous_price, 'to', h.unit_price, 'at', h.recorded_at) order by h.recorded_at desc)
                                 from public.supplier_price_history h join public.suppliers s on s.id = h.supplier_id join public.products p on p.id = h.product_id
                                where h.previous_price is not null and h.recorded_at >= v_from and abs(h.unit_price - h.previous_price) * 100 > h.previous_price * 5), '[]'::jsonb),
    -- Categories whose stocked items all come from one preferred supplier (or have none set).
    'single_supplier_categories', coalesce((select jsonb_agg(jsonb_build_object('category', c.name, 'supplier', z.supplier, 'items', z.items) order by c.name) from (
        select p.category_id, count(distinct sp.supplier_id) as suppliers, min(s.name) as supplier, count(*) as items
          from public.products p
          join public.supplier_products sp on sp.product_id = p.id and sp.is_preferred
          join public.suppliers s on s.id = sp.supplier_id
         group by p.category_id having count(distinct sp.supplier_id) = 1 and count(*) >= 3) z
        join public.categories c on c.id = z.category_id), '[]'::jsonb)
  );
end;
$$;
