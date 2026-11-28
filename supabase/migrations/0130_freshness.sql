-- 0130: freshness (decided 28 Nov 2026). The expiry typed at billing for short-life items, and
-- wastage tracking (no AI: fixed rules the team sets in Settings).
--
-- 1. Short-life items: a product is short-life when its shelf life (products.shelf_life_days, else
--    its kind's shelf_life_rules days, the nearest category up the tree) is at most
--    freshness_settings.short_life_days (30; Console > Settings > Stock and freshness). Without a
--    known shelf life an item is not short-life (fill Shelf life by kind). core.short_life,
--    public.product_short_life (the Console's answer), and the check lines carry the mark.
-- 2. Long-life items: first in, first out by batch, as already done by the stock rules (0036, 0052,
--    0102): out of the first to expire, then the oldest delivery. Nothing changes; the SQL test
--    confirms it.
-- 3. Expiry at billing: while checking an order's items (0088's Check items, the packing scan), a
--    short-life line at a dark store or godown counts as matched only once the packer typed the
--    expiry printed on it (check_item_expiry), saved per order line and batch in order_item_expiries
--    (with the days left at sale and who typed it). A batch with no expiry on record takes the typed
--    one (a delivery's own batch only; the "no batch" pool mixes deliveries, so it keeps none); a
--    different date is kept as a mismatch for the analytics. Loose items (a loose group, a basin,
--    packed by us, or no brand and no packer) are exempt: they rely on their arrival batch. B2B
--    shops are out of scope. The sale (at delivery) takes the batches the packer typed first.
-- 4. Wastage: Console > Inventory > Throw out (store staff at their locations, admins anywhere):
--    an item's batch (oldest first), the quantity, the reason (Spoiled / Expired, set by itself when
--    the batch's expiry has passed / Damaged / Other with a note) and an optional photo (bucket
--    wastage-photos). It writes the stock line through the write-off path (a 'damage' line naming
--    the batch, as admin_set_batch_status does), so stock and batches stay right; throw_outs keeps
--    the batch, its arrival, its supplier and the days held (disposal date minus arrival date).
-- 5. Report "Freshness and wastage" (admin_freshness_report): wasted quantity and value (the last
--    goods-received cost, as "Written off"), average days held, the reasons, by item, store and
--    supplier, the weekly trend; from the billing expiries the days left at sale, items sold near
--    expiry (freshness_settings.near_expiry_days) and mismatches. The supplier scorecard gains
--    "Arrived fresh" (share of the shelf life left on arrival, for batches whose expiry is known) and
--    "Wasted".
--
-- New tables: freshness_settings, order_item_expiries, throw_outs; storage bucket wastage-photos.
-- New functions: core.product_shelf_life_days, core.product_is_loose, core.short_life,
-- core.expiry_needed, core.batch_supplier, public.product_short_life, public.check_item_expiry,
-- public.check_item_expiry_clear, public.staff_throw_out_items, public.staff_throw_out_batches,
-- public.staff_throw_out, public.staff_throw_outs, public.admin_freshness_report,
-- public.admin_freshness_settings, public.admin_update_freshness_settings.
-- Replaced: core.order_check_lines (0088; dropped and made again with four more columns, and
-- "matched" also needs the expiry on short-life lines), public.stock_movements_batches (0102; a
-- sale takes the batches typed at packing first), public.admin_supplier_scorecard (0037; Arrived
-- fresh and Wasted). metric_definitions gains five rows.
-- As in 0062, nothing here runs without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings (Console > Settings > Stock and freshness)
-- ---------------------------------------------------------------------------------------------
create table public.freshness_settings (
  id boolean primary key default true check (id),
  -- Short-life: a shelf life of this many days or fewer (the expiry is typed when packing).
  short_life_days integer not null default 30 check (short_life_days between 1 and 365),
  -- Sold near expiry: this many days left or fewer when packed (the report).
  near_expiry_days integer not null default 2 check (near_expiry_days between 0 and 30),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.freshness_settings (id) values (true) on conflict do nothing;
alter table public.freshness_settings enable row level security;  -- no policies: the functions below
revoke all on table public.freshness_settings from public, anon, authenticated;
grant select on table public.freshness_settings to service_role;
create trigger log_setting_change after update on public.freshness_settings
  for each row execute function core.log_setting_change('stock_freshness');

-- ---------------------------------------------------------------------------------------------
-- 2. Short-life items
-- ---------------------------------------------------------------------------------------------
-- The product's own shelf life, else its kind's (the nearest category up the tree), as the legal
-- details read it (0109). Null: not known.
create or replace function core.product_shelf_life_days(p_product_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, c.slug, 0 as depth
      from public.products p join public.categories c on c.id = p.category_id
     where p.id = p_product_id
    union all
    select c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  )
  select coalesce((select p.shelf_life_days from public.products p where p.id = p_product_id),
                  (select r.days from up join public.shelf_life_rules r on r.category_slug = up.slug order by up.depth limit 1));
$$;

-- Loose: no printed date (a loose group's size or basin, packed by us, or no brand and no packer;
-- the same "loose" as the legal details, 0109).
create or replace function core.product_is_loose(p_product_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(g.kind = 'loose', false) or p.is_basin or p.packed_by = 'we_pack' or (p.packed_by is null and p.brand_id is null)
                     from public.products p left join public.product_groups g on g.id = p.group_id
                    where p.id = p_product_id), false);
$$;

create or replace function core.short_life(p_product_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(core.product_shelf_life_days(p_product_id) <= (select s.short_life_days from public.freshness_settings s where s.id), false);
$$;

-- The packer types the expiry: a short-life item with a printed date, at a RATION location.
create or replace function core.expiry_needed(p_product_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select core.short_life(p_product_id) and not core.product_is_loose(p_product_id)
     and coalesce((select kind in ('dark_store', 'godown') from public.stores where id = p_store_id), false);
$$;

-- The Console's answer for one product (staff and admins).
create or replace function public.product_short_life(p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'shelf_life_days', core.product_shelf_life_days(p_product_id),
    'short_life_days', (select short_life_days from public.freshness_settings where id),
    'short_life', core.short_life(p_product_id),
    'loose', core.product_is_loose(p_product_id),
    -- At a dark store or godown: the packer types the expiry.
    'expiry_at_packing', core.short_life(p_product_id) and not core.product_is_loose(p_product_id));
end;
$$;

-- The supplier a batch came from: its delivery's purchase order (null: stock added by hand).
create or replace function core.batch_supplier(p_batch_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select po.supplier_id
    from public.stock_batches b
    join public.stock_movements m on m.id = b.source_movement_id and m.kind = 'intake'
    join public.purchase_orders po on po.po_number = split_part(m.reference, ' · ', 1) and po.store_id = m.store_id
   where b.id = p_batch_id
   limit 1;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Expiry at billing
-- ---------------------------------------------------------------------------------------------
create table public.order_item_expiries (
  id bigint generated always as identity primary key,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  batch_id uuid references public.stock_batches (id) on delete set null,
  quantity integer not null check (quantity > 0),
  expiry_date date not null,                -- as typed by the packer
  batch_expiry date,                        -- the batch's expiry on record before (null: none)
  -- matched: the same as the batch's; filled: the batch had none and took it; mismatch: different
  -- (flagged); no_batch_date: the "no batch" pool (or no batch), which keeps no date.
  outcome text not null check (outcome in ('matched', 'filled', 'mismatch', 'no_batch_date')),
  days_left integer not null,               -- expiry minus the day it was packed (India)
  typed_by uuid references public.profiles (id) on delete set null,
  typed_at timestamptz not null default now()
);
create unique index order_item_expiries_line_batch on public.order_item_expiries (order_item_id, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index order_item_expiries_order_idx on public.order_item_expiries (order_id);
create index order_item_expiries_typed_idx on public.order_item_expiries (typed_at, store_id);
create index order_item_expiries_batch_idx on public.order_item_expiries (batch_id) where batch_id is not null;
alter table public.order_item_expiries enable row level security;
revoke insert, update, delete, truncate on table public.order_item_expiries from public, anon, authenticated;
create policy "order_item_expiries read" on public.order_item_expiries for select using (public.is_location_staff(store_id));

-- Check lines (0088) with the expiry: a short-life line is matched once every unit has its date.
drop function core.order_check_lines(uuid);
create function core.order_check_lines(p_order_id uuid)
returns table (order_item_id uuid, product_id uuid, name text, unit_label text, quantity integer, barcode text, item_code text,
               cold text, checked integer, cold_bag boolean, matched boolean,
               short_life boolean, expiry_needed boolean, expiry_units integer, expiries jsonb)
language sql stable security definer set search_path = public as $$
  select i.id, i.product_id, i.name, i.unit_label, i.quantity, p.barcode, p.item_code, p.cold_chain,
         coalesce(c.checked, 0), c.cold_bag,
         coalesce(c.checked, 0) = i.quantity and (p.cold_chain is null or coalesce(c.cold_bag, false))
           and (not f.needed or coalesce(x.units, 0) >= i.quantity),
         f.short_life, f.needed, coalesce(x.units, 0), coalesce(x.list, '[]'::jsonb)
    from public.order_items i
    join public.orders o on o.id = i.order_id
    join public.products p on p.id = i.product_id
    left join public.order_item_checks c on c.order_item_id = i.id
    cross join lateral (select core.short_life(i.product_id) as short_life, core.expiry_needed(i.product_id, o.store_id) as needed) f
    left join lateral (
      select sum(e.quantity)::int as units,
             jsonb_agg(jsonb_build_object('batch_id', e.batch_id, 'batch_code', b.batch_code, 'expiry_date', e.expiry_date,
                                          'days_left', e.days_left, 'quantity', e.quantity, 'outcome', e.outcome, 'batch_expiry', e.batch_expiry)
                       order by e.typed_at, e.id) as list
        from public.order_item_expiries e left join public.stock_batches b on b.id = e.batch_id
       where e.order_item_id = i.id) x on true
   where i.order_id = p_order_id and i.quantity > 0
   order by p.cold_chain is not null, p.cold_chain, i.name, i.id;
$$;

-- The packer types the expiry printed on a short-life item. p_batch_id: the batch it came from
-- (default: the next batch the stock rules take, or the line's own when every unit has a date
-- already, so a typo is typed again); p_quantity: units with this date (default: the rest).
create or replace function public.check_item_expiry(p_order_item_id uuid, p_expiry date, p_batch_id uuid default null, p_quantity integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order((select order_id from public.order_items where id = p_order_item_id));
  l record;
  b public.stock_batches%rowtype;
  v_today date := core.ist_today();
  v_days integer;
  v_old public.order_item_expiries%rowtype;
  v_other integer;
  v_qty integer;
  v_before date;
  v_outcome text;
begin
  select * into l from core.order_check_lines(o.id) x where x.order_item_id = p_order_item_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not l.expiry_needed then
    raise exception 'NO_EXPIRY_NEEDED' using errcode = 'P0001';
  end if;
  if p_expiry is null then
    raise exception 'EXPIRY_REQUIRED' using errcode = 'P0001';
  end if;
  if p_expiry < v_today then
    raise exception 'EXPIRY_PASSED' using errcode = 'P0001';
  end if;
  if p_expiry > v_today + 730 then
    raise exception 'EXPIRY_TOO_FAR' using errcode = 'P0001';
  end if;
  if p_quantity is not null and p_quantity <= 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;

  if p_batch_id is not null then
    select * into b from public.stock_batches where id = p_batch_id and store_id = o.store_id and product_id = l.product_id for update;
    if not found then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  elsif l.expiry_units >= l.quantity then
    -- Every unit has a date: typing again corrects the last one.
    select * into b from public.stock_batches
     where id = (select e.batch_id from public.order_item_expiries e where e.order_item_id = p_order_item_id order by e.typed_at desc, e.id desc limit 1)
     for update;
  else
    -- The batch the sale will take next (as the stock rules order them, 0102).
    v_days := public.product_freshness_days(l.product_id);
    select * into b from public.stock_batches sb
     where sb.store_id = o.store_id and sb.product_id = l.product_id and sb.status = 'active' and sb.quantity_left > 0
       and not exists (select 1 from public.order_item_expiries e where e.order_item_id = p_order_item_id and e.batch_id = sb.id)
     order by (v_days is not null and sb.expiry_date is not null and sb.expiry_date < v_today + v_days),
              sb.expiry_date nulls last, sb.received_at, sb.id
     limit 1
     for update;
  end if;

  select * into v_old from public.order_item_expiries e
   where e.order_item_id = p_order_item_id and e.batch_id is not distinct from b.id;
  select coalesce(sum(e.quantity), 0)::int into v_other from public.order_item_expiries e
   where e.order_item_id = p_order_item_id and e.batch_id is distinct from b.id;
  v_qty := coalesce(p_quantity, l.quantity - v_other);
  if v_qty <= 0 or v_other + v_qty > l.quantity then
    raise exception 'TOO_MANY_UNITS' using errcode = 'P0001';
  end if;

  if b.id is null then
    v_before := null;
    v_outcome := 'no_batch_date';
  else
    -- The batch's own date before this line (a date this line filled in earlier does not count).
    v_before := case when v_old.id is not null and v_old.outcome = 'filled' and b.expiry_date = v_old.expiry_date then null else b.expiry_date end;
    if v_before is null and b.source_movement_id is null then
      v_outcome := 'no_batch_date';
    elsif v_before is null then
      -- A delivery's batch with no expiry on record takes the typed one.
      update public.stock_batches set expiry_date = p_expiry where id = b.id;
      v_outcome := 'filled';
    elsif v_before = p_expiry then
      v_outcome := 'matched';
    else
      v_outcome := 'mismatch';
    end if;
  end if;

  delete from public.order_item_expiries where id = v_old.id;
  insert into public.order_item_expiries (order_item_id, order_id, product_id, store_id, batch_id, quantity, expiry_date, batch_expiry, outcome, days_left, typed_by)
  values (p_order_item_id, o.id, l.product_id, o.store_id, b.id, v_qty, p_expiry, v_before, v_outcome, p_expiry - v_today, auth.uid());
  return jsonb_build_object('result', 'matched', 'order_item_id', p_order_item_id, 'name', l.name, 'expiry_date', p_expiry,
                            'days_left', p_expiry - v_today, 'outcome', v_outcome, 'batch_code', b.batch_code, 'batch_expiry', v_before,
                            'covered', v_other + v_qty, 'quantity', l.quantity, 'complete', core.order_check_complete(o.id));
end;
$$;

-- Clear a line's typed dates (to type them again). A date a line filled into a batch goes with it
-- unless another order typed the same batch.
create or replace function public.check_item_expiry_clear(p_order_item_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.check_order((select order_id from public.order_items where id = p_order_item_id));
  e record;
begin
  for e in delete from public.order_item_expiries where order_item_id = p_order_item_id and order_id = o.id returning * loop
    if e.outcome = 'filled' and e.batch_id is not null
       and not exists (select 1 from public.order_item_expiries x where x.batch_id = e.batch_id) then
      update public.stock_batches set expiry_date = null where id = e.batch_id and expiry_date = e.expiry_date and source_movement_id is not null;
    end if;
  end loop;
end;
$$;

-- Stock lines and batches (0102), plus: a sale takes the units the packer typed for that order
-- from those batches first (up to the units typed for each), so the batch on record is the one
-- that left; the rest follows the stock rules as before.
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
              case when v_code is not null then v_code when v_expiry is not null then 'Received ' || to_char(new.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') end,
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
  -- 0130: the units whose expiry the packer typed for this order leave from those batches first.
  if new.kind = 'sale' and new.reference is not null and v_batch is null then
    for a in
      select e.batch_id, sum(e.quantity)::int as typed
        from public.order_item_expiries e join public.orders o on o.id = e.order_id
       where o.order_number = new.reference and o.store_id = new.store_id and e.product_id = new.product_id and e.batch_id is not null
       group by e.batch_id
       order by min(e.typed_at), e.batch_id
    loop
      exit when v_left <= 0;
      select id, quantity_left, expiry_date into b from public.stock_batches
       where id = a.batch_id and store_id = new.store_id and product_id = new.product_id and status = 'active' and quantity_left > 0
       for update;
      continue when not found;
      v_take := least(v_left, a.typed, b.quantity_left);
      perform public.batch_move(b.id, new.id, -v_take);
      if v_days is not null and b.expiry_date is not null and b.expiry_date < core.ist_today() + v_days then
        insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
        values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
      end if;
      v_left := v_left - v_take;
    end loop;
  end if;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < core.ist_today() + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < core.ist_today() + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Wastage: throwing out spoiled or expired stock
-- ---------------------------------------------------------------------------------------------
create table public.throw_outs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  batch_id uuid not null references public.stock_batches (id) on delete cascade,
  movement_id uuid references public.stock_movements (id) on delete set null,   -- the 'damage' stock line
  supplier_id uuid references public.suppliers (id) on delete set null,          -- from the batch's delivery
  quantity integer not null check (quantity > 0),
  reason text not null check (reason in ('spoiled', 'expired', 'damaged', 'other')),
  note text check (note is null or char_length(note) between 1 and 300),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),  -- in wastage-photos
  arrived_at timestamptz not null,          -- the batch's arrival (the start)
  expiry_date date,                         -- the batch's expiry when thrown out
  days_held integer not null check (days_held >= 0),  -- disposal date minus arrival date (India days)
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  check (reason <> 'other' or note is not null)
);
create index throw_outs_recorded_idx on public.throw_outs (recorded_at, store_id);
create index throw_outs_batch_idx on public.throw_outs (batch_id);
create index throw_outs_supplier_idx on public.throw_outs (supplier_id, recorded_at) where supplier_id is not null;
alter table public.throw_outs enable row level security;
revoke insert, update, delete, truncate on table public.throw_outs from public, anon, authenticated;
create policy "throw_outs read" on public.throw_outs for select using (public.is_location_staff(store_id));

-- Photos (optional, for supplier claims): <store id>/<file>, by the store's staff and admins.
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; wastage-photos bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('wastage-photos', 'wastage-photos', false, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'image/heic'])
  on conflict (id) do update set public = false;
  execute $p$create policy "wastage photos read" on storage.objects for select to authenticated using (
    bucket_id = 'wastage-photos' and exists (select 1 from public.stores s where s.id::text = (storage.foldername(name))[1] and public.is_location_staff(s.id)))$p$;
  execute $p$create policy "wastage photos upload" on storage.objects for insert to authenticated with check (
    bucket_id = 'wastage-photos' and exists (select 1 from public.stores s where s.id::text = (storage.foldername(name))[1] and public.is_location_staff(s.id)))$p$;
end $$;

-- Items with stock in a batch at a RATION location (the first step of Throw out).
create or replace function public.staff_throw_out_items(p_store_id uuid, p_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', z.id, 'name', z.name, 'unit_label', z.unit_label, 'item_code', z.item_code,
                                        'loose', z.is_basin, 'units_left', z.units, 'batches', z.batches, 'oldest_at', z.oldest) order by z.name)
      from (select p.id, p.name, p.unit_label, p.item_code, p.is_basin, sum(b.quantity_left)::int as units, count(*)::int as batches, min(b.received_at) as oldest
              from public.stock_batches b join public.products p on p.id = b.product_id
             where b.store_id = p_store_id and b.status = 'active' and b.quantity_left > 0
               and (v_q is null or p.name ilike '%' || v_q || '%' or p.item_code ilike v_q || '%' or p.barcode = v_q)
             group by p.id
             order by p.name
             limit 40) z), '[]'::jsonb);
end;
$$;

-- An item's batches in stock, oldest first: arrival, expiry if known, quantity left.
create or replace function public.staff_throw_out_batches(p_store_id uuid, p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := core.ist_today();
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('batch_id', b.id, 'batch_code', b.batch_code, 'received_at', b.received_at, 'expiry_date', b.expiry_date,
                                        'quantity_left', b.quantity_left, 'expired', b.expiry_date is not null and b.expiry_date < v_today,
                                        'days_held', greatest(0, v_today - (b.received_at at time zone 'Asia/Kolkata')::date),
                                        'supplier', (select s.name from public.suppliers s where s.id = core.batch_supplier(b.id)))
                     order by b.received_at, b.id)
      from public.stock_batches b
     where b.store_id = p_store_id and b.product_id = p_product_id and b.status = 'active' and b.quantity_left > 0), '[]'::jsonb);
end;
$$;

-- Throw out units of one batch. The stock line is a write-off ('damage') naming the batch, logged
-- under the person; the throw-out row keeps the reason, the days held and the supplier.
create or replace function public.staff_throw_out(p_batch_id uuid, p_quantity integer, p_reason text, p_note text default null, p_photo_path text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.stock_batches%rowtype;
  v_today date := core.ist_today();
  v_reason text := lower(trim(coalesce(p_reason, '')));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_label text;
  v_movement uuid;
  v_id uuid;
begin
  select * into b from public.stock_batches where id = p_batch_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if auth.uid() is null or not public.is_location_staff(b.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = b.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if b.status <> 'active' then
    raise exception 'BATCH_NOT_ACTIVE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_quantity > b.quantity_left then
    raise exception 'MORE_THAN_LEFT:%', b.quantity_left using errcode = 'P0001';
  end if;
  -- Expired is set by itself once the batch's expiry has passed.
  if b.expiry_date is not null and b.expiry_date < v_today then
    v_reason := 'expired';
  elsif v_reason not in ('spoiled', 'expired', 'damaged', 'other') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  elsif v_reason = 'expired' and b.expiry_date is not null then
    raise exception 'NOT_EXPIRED_YET' using errcode = 'P0001';
  end if;
  if v_reason = 'other' and v_note is null then
    raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_photo is not null and (v_photo not like b.store_id::text || '/%' or char_length(v_photo) > 300) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  v_label := 'Batch ' || coalesce(b.batch_code, 'without a code') || coalesce(' (expires ' || to_char(b.expiry_date, 'DD Mon YYYY') || ')', '');
  perform set_config('ration.batch_id', b.id::text, true);
  perform public.apply_stock_change(b.store_id, b.product_id, -p_quantity, 'damage', 'Thrown out',
    'Thrown out: ' || case v_reason when 'spoiled' then 'Spoiled' when 'expired' then 'Expired' when 'damaged' then 'Damaged' else 'Other' end
      || coalesce(' (' || v_note || ')', '') || '. ' || v_label, null, true);
  perform set_config('ration.batch_id', '', true);
  select a.movement_id into v_movement from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
   where a.batch_id = b.id and m.kind = 'damage' order by m.created_at desc, a.id desc limit 1;

  insert into public.throw_outs (store_id, product_id, batch_id, movement_id, supplier_id, quantity, reason, note, photo_path,
                                 arrived_at, expiry_date, days_held, recorded_by)
  values (b.store_id, b.product_id, b.id, v_movement, core.batch_supplier(b.id), p_quantity, v_reason, v_note, v_photo,
          b.received_at, b.expiry_date, greatest(0, v_today - (b.received_at at time zone 'Asia/Kolkata')::date), auth.uid())
  returning id into v_id;
  return (select to_jsonb(t) || jsonb_build_object('quantity_left', (select quantity_left from public.stock_batches where id = b.id))
            from public.throw_outs t where t.id = v_id);
end;
$$;

-- Recent throw-outs at a location (store staff: their locations; admins: any, or all with null).
create or replace function public.staff_throw_outs(p_store_id uuid default null, p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() or (p_store_id is null and not public.is_admin()) or (p_store_id is not null and not public.is_location_staff(p_store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'recorded_at' desc) from (
      select jsonb_build_object('id', t.id, 'recorded_at', t.recorded_at, 'store', s.name, 'store_id', t.store_id, 'product', p.name,
                                'unit_label', p.unit_label, 'item_code', p.item_code, 'batch_code', b.batch_code, 'arrived_at', t.arrived_at,
                                'expiry_date', t.expiry_date, 'quantity', t.quantity, 'reason', t.reason, 'note', t.note,
                                'photo_path', t.photo_path, 'days_held', t.days_held, 'recorded_by_name', pr.full_name) as x
        from public.throw_outs t
        join public.stores s on s.id = t.store_id
        join public.products p on p.id = t.product_id
        join public.stock_batches b on b.id = t.batch_id
        left join public.profiles pr on pr.id = t.recorded_by
       where (p_store_id is null or t.store_id = p_store_id)
       order by t.recorded_at desc
       limit greatest(1, least(coalesce(p_limit, 30), 200))) y), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Report: Freshness and wastage (admins)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_freshness_report(p_from date, p_to date, p_store_id uuid default null, p_supplier_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_near integer := (select near_expiry_days from public.freshness_settings where id);
  v jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_from := p_from::timestamp at time zone 'Asia/Kolkata';
  v_to := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';

  with t as (
    select w.*, (w.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, (w.recorded_at at time zone 'Asia/Kolkata')::date as day
      from public.throw_outs w
      left join public.inventory_costs c on c.store_id = w.store_id and c.product_id = w.product_id
     where w.recorded_at >= v_from and w.recorded_at < v_to
       and (p_store_id is null or w.store_id = p_store_id)
       and (p_supplier_id is null or w.supplier_id = p_supplier_id)
  ), e as (
    select x.*, core.batch_supplier(x.batch_id) as supplier_id, o.order_number, b.batch_code
      from public.order_item_expiries x
      join public.orders o on o.id = x.order_id
      left join public.stock_batches b on b.id = x.batch_id
     where x.typed_at >= v_from and x.typed_at < v_to
       and (p_store_id is null or x.store_id = p_store_id)
  ), es as (
    select * from e where p_supplier_id is null or e.supplier_id = p_supplier_id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'near_expiry_days', v_near,
    'wasted', (select jsonb_build_object(
                 'units', coalesce(sum(quantity), 0), 'value', coalesce(sum(value), 0), 'throw_outs', count(*),
                 'avg_days_held', round(avg(days_held)::numeric, 1),
                 'spoiled', coalesce(sum(quantity) filter (where reason = 'spoiled'), 0),
                 'expired', coalesce(sum(quantity) filter (where reason = 'expired'), 0),
                 'damaged', coalesce(sum(quantity) filter (where reason = 'damaged'), 0),
                 'other', coalesce(sum(quantity) filter (where reason = 'other'), 0),
                 'spoiled_value', coalesce(sum(value) filter (where reason = 'spoiled'), 0),
                 'expired_value', coalesce(sum(value) filter (where reason = 'expired'), 0),
                 'damaged_value', coalesce(sum(value) filter (where reason = 'damaged'), 0),
                 'other_value', coalesce(sum(value) filter (where reason = 'other'), 0)) from t),
    'by_item', coalesce((select jsonb_agg(jsonb_build_object(
                 'product_id', g.product_id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code,
                 'units', g.units, 'value', g.value, 'avg_days_held', g.avg_days, 'spoiled', g.spoiled, 'expired', g.expired,
                 'damaged', g.damaged, 'other', g.other) order by g.value desc, g.units desc, p.name)
               from (select product_id, sum(quantity)::int as units, sum(value)::bigint as value, round(avg(days_held)::numeric, 1) as avg_days,
                            coalesce(sum(quantity) filter (where reason = 'spoiled'), 0)::int as spoiled,
                            coalesce(sum(quantity) filter (where reason = 'expired'), 0)::int as expired,
                            coalesce(sum(quantity) filter (where reason = 'damaged'), 0)::int as damaged,
                            coalesce(sum(quantity) filter (where reason = 'other'), 0)::int as other
                       from t group by product_id) g join public.products p on p.id = g.product_id), '[]'::jsonb),
    'by_store', coalesce((select jsonb_agg(jsonb_build_object(
                 'store_id', g.store_id, 'name', s.name, 'code', s.code,
                 'units', g.units, 'value', g.value, 'avg_days_held', g.avg_days, 'spoiled', g.spoiled, 'expired', g.expired,
                 'damaged', g.damaged, 'other', g.other) order by g.value desc, g.units desc, s.name)
               from (select store_id, sum(quantity)::int as units, sum(value)::bigint as value, round(avg(days_held)::numeric, 1) as avg_days,
                            coalesce(sum(quantity) filter (where reason = 'spoiled'), 0)::int as spoiled,
                            coalesce(sum(quantity) filter (where reason = 'expired'), 0)::int as expired,
                            coalesce(sum(quantity) filter (where reason = 'damaged'), 0)::int as damaged,
                            coalesce(sum(quantity) filter (where reason = 'other'), 0)::int as other
                       from t group by store_id) g join public.stores s on s.id = g.store_id), '[]'::jsonb),
    -- Batches without a purchase order (stock added by hand) show as "No supplier on record".
    'by_supplier', coalesce((select jsonb_agg(jsonb_build_object(
                 'supplier_id', g.supplier_id, 'name', coalesce(s.name, 'No supplier on record'),
                 'units', g.units, 'value', g.value, 'avg_days_held', g.avg_days, 'spoiled', g.spoiled, 'expired', g.expired,
                 'damaged', g.damaged, 'other', g.other,
                 'avg_days_left_at_sale', (select round(sum(es.days_left * es.quantity)::numeric / nullif(sum(es.quantity), 0), 1)
                                             from es where es.supplier_id is not distinct from g.supplier_id))
                 order by g.value desc, g.units desc, s.name nulls last)
               from (select supplier_id, sum(quantity)::int as units, sum(value)::bigint as value, round(avg(days_held)::numeric, 1) as avg_days,
                            coalesce(sum(quantity) filter (where reason = 'spoiled'), 0)::int as spoiled,
                            coalesce(sum(quantity) filter (where reason = 'expired'), 0)::int as expired,
                            coalesce(sum(quantity) filter (where reason = 'damaged'), 0)::int as damaged,
                            coalesce(sum(quantity) filter (where reason = 'other'), 0)::int as other
                       from t group by supplier_id) g left join public.suppliers s on s.id = g.supplier_id), '[]'::jsonb),
    -- Weeks start on Monday (India dates).
    'weekly', coalesce((select jsonb_agg(jsonb_build_object('week', g.week, 'units', g.units, 'value', g.value, 'spoiled', g.spoiled,
                                                          'expired', g.expired, 'damaged', g.damaged, 'other', g.other) order by g.week)
               from (select date_trunc('week', day)::date as week, sum(quantity)::int as units, sum(value)::bigint as value,
                            coalesce(sum(quantity) filter (where reason = 'spoiled'), 0)::int as spoiled,
                            coalesce(sum(quantity) filter (where reason = 'expired'), 0)::int as expired,
                            coalesce(sum(quantity) filter (where reason = 'damaged'), 0)::int as damaged,
                            coalesce(sum(quantity) filter (where reason = 'other'), 0)::int as other
                       from t group by 1) g), '[]'::jsonb),
    'sold', (select jsonb_build_object(
               'lines', count(*), 'units', coalesce(sum(quantity), 0),
               'avg_days_left', round(sum(days_left * quantity)::numeric / nullif(sum(quantity), 0), 1),
               'near_units', coalesce(sum(quantity) filter (where days_left <= v_near), 0),
               'mismatches', count(*) filter (where outcome = 'mismatch'),
               'filled', count(*) filter (where outcome = 'filled')) from es),
    'sold_by_item', coalesce((select jsonb_agg(jsonb_build_object(
                 'product_id', g.product_id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code,
                 'units', g.units, 'avg_days_left', g.avg_days, 'min_days_left', g.min_days, 'near_units', g.near_units,
                 'mismatches', g.mismatches) order by g.avg_days, p.name)
               from (select product_id, sum(quantity)::int as units, round(sum(days_left * quantity)::numeric / nullif(sum(quantity), 0), 1) as avg_days,
                            min(days_left) as min_days, coalesce(sum(quantity) filter (where days_left <= v_near), 0)::int as near_units,
                            count(*) filter (where outcome = 'mismatch')::int as mismatches
                       from es group by product_id) g join public.products p on p.id = g.product_id), '[]'::jsonb),
    'near_expiry', coalesce((select jsonb_agg(jsonb_build_object(
                 'typed_at', z.typed_at, 'order_id', z.order_id, 'order_number', z.order_number, 'store', s.name, 'product', p.name,
                 'unit_label', p.unit_label, 'expiry_date', z.expiry_date, 'days_left', z.days_left, 'quantity', z.quantity) order by z.typed_at desc)
               from (select * from es where days_left <= v_near order by typed_at desc limit 100) z
               join public.products p on p.id = z.product_id join public.stores s on s.id = z.store_id), '[]'::jsonb),
    'mismatches', coalesce((select jsonb_agg(jsonb_build_object(
                 'typed_at', z.typed_at, 'order_id', z.order_id, 'order_number', z.order_number, 'store', s.name, 'product', p.name,
                 'unit_label', p.unit_label, 'batch_code', z.batch_code, 'batch_expiry', z.batch_expiry, 'expiry_date', z.expiry_date,
                 'typed_by_name', pr.full_name) order by z.typed_at desc)
               from (select * from es where outcome = 'mismatch' order by typed_at desc limit 100) z
               join public.products p on p.id = z.product_id join public.stores s on s.id = z.store_id
               left join public.profiles pr on pr.id = z.typed_by), '[]'::jsonb),
    -- Every throw-out in the period, for the CSV (newest first, at most 5,000).
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'recorded_at', z.recorded_at, 'store', s.name, 'store_code', s.code, 'product', p.name, 'unit_label', p.unit_label,
                 'item_code', p.item_code, 'batch_code', b.batch_code, 'supplier', sp.name, 'arrived_at', z.arrived_at,
                 'expiry_date', z.expiry_date, 'days_held', z.days_held, 'reason', z.reason, 'note', z.note, 'quantity', z.quantity,
                 'value', z.value, 'photo_path', z.photo_path, 'recorded_by_name', pr.full_name) order by z.recorded_at desc)
               from (select * from t order by recorded_at desc limit 5000) z
               join public.stores s on s.id = z.store_id join public.products p on p.id = z.product_id
               join public.stock_batches b on b.id = z.batch_id
               left join public.suppliers sp on sp.id = z.supplier_id left join public.profiles pr on pr.id = z.recorded_by), '[]'::jsonb),
    -- Every expiry typed at billing in the period, for the CSV (newest first, at most 5,000).
    'sold_rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'typed_at', z.typed_at, 'order_number', z.order_number, 'store', s.name, 'product', p.name, 'unit_label', p.unit_label,
                 'item_code', p.item_code, 'batch_code', z.batch_code, 'supplier', sp.name, 'quantity', z.quantity,
                 'expiry_date', z.expiry_date, 'batch_expiry', z.batch_expiry, 'days_left', z.days_left, 'outcome', z.outcome,
                 'typed_by_name', pr.full_name) order by z.typed_at desc)
               from (select * from es order by typed_at desc limit 5000) z
               join public.stores s on s.id = z.store_id join public.products p on p.id = z.product_id
               left join public.suppliers sp on sp.id = z.supplier_id left join public.profiles pr on pr.id = z.typed_by), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- The supplier scorecard (0037), plus Arrived fresh and Wasted from the same data as the report.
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
        'price_changes', (select count(*) from public.supplier_price_history h where h.supplier_id = s.id and h.previous_price is not null and h.recorded_at >= v_from),
        -- 0130: thrown out from this supplier's batches in the period (the last goods-received cost).
        'wasted_units', (select coalesce(sum(w.quantity), 0) from public.throw_outs w where w.supplier_id = s.id and w.recorded_at >= v_from),
        'wasted_value', (select coalesce(sum(w.quantity * coalesce(c.last_unit_cost, 0)), 0) from public.throw_outs w
                           left join public.inventory_costs c on c.store_id = w.store_id and c.product_id = w.product_id
                          where w.supplier_id = s.id and w.recorded_at >= v_from),
        -- 0130: how much of the shelf life was left when their batches arrived (batches with a known
        -- expiry, from goods received or typed at billing, and a known shelf life).
        'arrived_fresh_pct', (select round(avg(least(1.0, greatest(0, f.left_days)::numeric / f.life)) * 100)
                                from (select b.expiry_date - (b.received_at at time zone 'Asia/Kolkata')::date as left_days,
                                             core.product_shelf_life_days(b.product_id) as life
                                        from public.stock_batches b
                                        join public.stock_movements m on m.id = b.source_movement_id and m.kind = 'intake'
                                        join public.purchase_orders po on po.po_number = split_part(m.reference, ' · ', 1) and po.store_id = m.store_id
                                       where po.supplier_id = s.id and b.received_at >= v_from and b.expiry_date is not null) f
                               where f.life is not null and f.life > 0),
        'arrived_fresh_batches', (select count(*)
                                    from public.stock_batches b
                                    join public.stock_movements m on m.id = b.source_movement_id and m.kind = 'intake'
                                    join public.purchase_orders po on po.po_number = split_part(m.reference, ' · ', 1) and po.store_id = m.store_id
                                   where po.supplier_id = s.id and b.received_at >= v_from and b.expiry_date is not null
                                     and core.product_shelf_life_days(b.product_id) is not null)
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

-- ---------------------------------------------------------------------------------------------
-- 6. Settings functions
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_freshness_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('short_life_days', s.short_life_days, 'near_expiry_days', s.near_expiry_days,
                                    'updated_at', s.updated_at, 'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    -- How many kinds have a shelf life, and how many of them count as short-life now.
                                    'kinds_with_shelf_life', (select count(*) from public.shelf_life_rules),
                                    'short_life_kinds', (select count(*) from public.shelf_life_rules r where r.days <= s.short_life_days))
            from public.freshness_settings s where s.id);
end;
$$;

create or replace function public.admin_update_freshness_settings(p_short_life_days integer, p_near_expiry_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_short_life_days is null or p_short_life_days not between 1 and 365 or p_near_expiry_days is null or p_near_expiry_days not between 0 and 30 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.freshness_settings
     set short_life_days = p_short_life_days, near_expiry_days = p_near_expiry_days, updated_by = auth.uid(), updated_at = now()
   where id and (short_life_days, near_expiry_days) is distinct from (p_short_life_days, p_near_expiry_days);
  return public.admin_freshness_settings();
end;
$$;

-- How the report's figures are worked out.
insert into public.metric_definitions (key, name, definition) values
  ('wasted', 'Thrown out', 'Units thrown out in Inventory > Throw out in the period (a write-off naming the batch), valued at the last goods-received cost, as Written off.'),
  ('days_held', 'Days held', 'The day a batch was thrown out minus the day it arrived (India dates), averaged over throw-outs.'),
  ('days_left_at_sale', 'Days left at sale', 'For short-life items: the expiry the packer typed minus the day the order was packed, averaged over units.'),
  ('near_expiry', 'Sold near expiry', 'Short-life units packed with this many days left or fewer (Settings > Stock and freshness).'),
  ('expiry_mismatch', 'Expiry mismatch', 'The packer typed a different expiry from the one the batch had on record (the batch keeps its own).')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (as in 0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.product_shelf_life_days(uuid), core.product_is_loose(uuid), core.short_life(uuid),
  core.expiry_needed(uuid, uuid), core.batch_supplier(uuid), core.order_check_lines(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.product_short_life(uuid), public.check_item_expiry(uuid, date, uuid, integer),
  public.check_item_expiry_clear(uuid), public.staff_throw_out_items(uuid, text), public.staff_throw_out_batches(uuid, uuid),
  public.staff_throw_out(uuid, integer, text, text, text), public.staff_throw_outs(uuid, integer),
  public.admin_freshness_report(date, date, uuid, uuid), public.admin_freshness_settings(),
  public.admin_update_freshness_settings(integer, integer)
  from public, anon;
grant execute on function public.product_short_life(uuid), public.check_item_expiry(uuid, date, uuid, integer),
  public.check_item_expiry_clear(uuid), public.staff_throw_out_items(uuid, text), public.staff_throw_out_batches(uuid, uuid),
  public.staff_throw_out(uuid, integer, text, text, text), public.staff_throw_outs(uuid, integer),
  public.admin_freshness_report(date, date, uuid, uuid), public.admin_freshness_settings(),
  public.admin_update_freshness_settings(integer, integer)
  to authenticated, service_role;
