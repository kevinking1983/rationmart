-- 0072: sizes under one product, loose stock from a basin, and product details (owner's points 81
-- and 79, Nov 2026).
--
-- * Sizes. Every size stays a products row (the sellable unit: orders, order lines, prices, stock
--   per store and default lists keep working per size). A product group (product_groups) links the
--   sizes of one product: loose (weighed from one basin) or branded (packed sizes, each with its own
--   stock; supplier-packed items too). products gets group_id, size_amount and size_unit (grams,
--   millilitres, pieces or bunches) and size_sort. A product without a group is shown as before.
--   Branded groups start as "proposed" and reach customers only once an admin says OK; Split takes
--   the products back out. Loose groups are live at once.
-- * The basin. Each loose group has one hidden basin product (products.is_basin, not active, not
--   orderable) that carries the stock register at every store in base units (g, ml, pieces,
--   bunches): intake, batches and expiry, Influx IDs, counts. The sizes' inventory rows are kept
--   derived from it: quantity = the size's own reservations + what the basin can still give
--   ((basin free - leeway) / size, rounded down). A change written on a size's row (an order
--   reserving 2 x 1 kg, a delivery, a cancellation, a short pick, an admin edit) is carried over to
--   the basin in base units by inventory_sizes(), which then refreshes every size; stock changes
--   through apply_stock_change go straight to the basin. So the order, packing, cancellation,
--   failed-delivery and missing-item paths work unchanged. Stock lines written on the basin for a
--   size name it (stock_movements.size_product_id, size_quantity), so order_stock_out still answers
--   per order line.
-- * Leeway: per loose group (base units; null = not set yet, 0), with a per-store override
--   (basin_store_leeway). Orders stop when the basin holds no more than the leeway. A fixed
--   setting the team controls (not AI), on Console > Loose stock leeway.
-- * Starting sizes and leeway by kind (loose_kinds, the owner's numbers), filled by
--   admin_sizes_fill_starting and edited afterwards. Grouping existing products:
--   admin_sizes_propose (loose items: live; branded: proposed for OK / Split). Nothing is grouped
--   by this migration: converting a store's stock into a basin writes stock lines, so the owner
--   runs it from the Sizes tab.
-- * Product details (point 79): who packs it, manufacturer or packer and address, country of
--   origin, best before, customer care on products; the store's FSSAI number on stores;
--   product_details() for the product page (open without a login, like the catalogue).
-- * Order lines of loose sizes remember the basin amount (order_items.basin_amount, basin_unit), so
--   the packer's screen says "Weigh 1 kg from the basin".
--
-- Replaced here (latest definitions in brackets): inventory_log_movement (0052),
-- apply_stock_change (0069), order_stock_out (0052), ticket_stock_line (0052),
-- apply_failed_delivery (0052), order_items_cost (0035), packer_pick_list (0058),
-- staff_import_products (0012).

-- ---------------------------------------------------------------------------
-- Tables and columns
-- ---------------------------------------------------------------------------

-- The owner's starting numbers by kind of loose item (sizes as labels, leeway in base units).
create table public.loose_kinds (
  kind text primary key check (kind ~ '^[a-z_]+$'),
  label text not null,
  base_unit text not null check (base_unit in ('g', 'ml', 'piece', 'bunch')),
  sizes text[] not null default '{}',
  leeway integer not null default 0 check (leeway >= 0),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.loose_kinds (kind, label, base_unit, sizes, leeway, sort_order) values
  ('onion_potato_tomato', 'Onion, potato, tomato', 'g', array['250 g', '500 g', '1 kg', '2 kg'], 0, 10),
  ('vegetables', 'Other vegetables', 'g', '{}', 0, 20),
  ('herbs', 'Coriander, mint, curry leaves', 'bunch', array['1 bunch'], 0, 30),
  ('fruits', 'Fruits by weight', 'g', array['500 g', '1 kg'], 0, 40),
  ('fruits_piece', 'Fruits by piece', 'piece', '{}', 0, 50),
  ('fruits_dozen', 'Fruits by the dozen', 'piece', array['6 pcs', '1 dozen'], 0, 60),
  ('dals', 'Dals and pulses', 'g', array['500 g', '1 kg', '2 kg', '5 kg'], 250, 70),
  ('rice', 'Rice', 'g', array['500 g', '1 kg', '2 kg', '5 kg'], 250, 80),
  ('grains', 'Grains, millets, poha', 'g', '{}', 250, 90),
  ('flours', 'Flours (atta, besan, rava)', 'g', array['1 kg', '2 kg', '5 kg'], 300, 100),
  ('sugar', 'Sugar and jaggery', 'g', '{}', 200, 110),
  ('salt', 'Salt', 'g', '{}', 200, 120),
  ('spices', 'Spices', 'g', array['50 g', '100 g', '200 g'], 50, 130),
  ('dry_fruits', 'Dry fruits, nuts and seeds', 'g', array['100 g', '250 g', '500 g'], 100, 140),
  ('oil', 'Loose oil', 'ml', '{}', 200, 150),
  ('snacks', 'Loose snacks and namkeen', 'g', '{}', 0, 160),
  ('other', 'Other loose items', 'g', '{}', 0, 170);
alter table public.loose_kinds enable row level security;
create policy "loose_kinds admin read" on public.loose_kinds for select using (public.is_admin());

create table public.product_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  brand_id uuid references public.brands (id) on delete set null,
  kind text not null check (kind in ('loose', 'branded')),
  -- proposed: waiting for the owner's OK or Split (customers see the sizes as separate products);
  -- ok: live; split: the owner said these are not one product (remembered so it is not proposed again).
  status text not null default 'proposed' check (status in ('proposed', 'ok', 'split')),
  loose_kind text references public.loose_kinds (kind) on update cascade on delete set null,
  base_unit text check (base_unit in ('g', 'ml', 'piece', 'bunch')),
  basin_product_id uuid,
  default_product_id uuid,
  leeway integer check (leeway is null or leeway >= 0),   -- base units; null: not set yet (0)
  source_url text check (source_url is null or source_url ~* '^https?://'),
  split_members uuid[] not null default '{}',
  note text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  check (kind <> 'loose' or (base_unit is not null and status = 'ok'))
);
alter table public.product_groups enable row level security;
-- Customers see live groups only; a proposed group is invisible to them, so its sizes stay
-- separate products until the owner's OK.
create policy "product_groups read" on public.product_groups for select using (status = 'ok' or public.is_staff());

alter table public.products
  add column group_id uuid references public.product_groups (id) on delete set null,
  add column size_amount integer check (size_amount is null or size_amount > 0),
  add column size_unit text check (size_unit is null or size_unit in ('g', 'ml', 'piece', 'bunch')),
  add column size_sort integer not null default 0,
  add column is_basin boolean not null default false,
  -- Product details (Legal Metrology and FSSAI), point 79. Net quantity is unit_label.
  add column packed_by text check (packed_by is null or packed_by in ('brand', 'supplier', 'we_pack')),
  add column manufacturer text check (manufacturer is null or length(manufacturer) <= 200),
  add column manufacturer_address text check (manufacturer_address is null or length(manufacturer_address) <= 500),
  add column country_of_origin text check (country_of_origin is null or length(country_of_origin) <= 80),
  add column best_before text check (best_before is null or length(best_before) <= 120),
  add column customer_care text check (customer_care is null or length(customer_care) <= 300);
create index products_group_idx on public.products (group_id) where group_id is not null;
-- A basin is never sold.
alter table public.products add constraint products_basin_hidden check (not is_basin or (not is_active and not orderable));

alter table public.product_groups
  add constraint product_groups_basin_product_id_fkey foreign key (basin_product_id) references public.products (id) on delete set null,
  add constraint product_groups_default_product_id_fkey foreign key (default_product_id) references public.products (id) on delete set null;

create table public.basin_store_leeway (
  store_id uuid not null references public.stores (id) on delete cascade,
  group_id uuid not null references public.product_groups (id) on delete cascade,
  leeway integer not null check (leeway >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (store_id, group_id)
);
alter table public.basin_store_leeway enable row level security;
create policy "basin_store_leeway admin read" on public.basin_store_leeway for select using (public.is_admin());

-- "Few left" in the size picker: a size with this many or fewer to sell.
create table public.size_settings (
  id boolean primary key default true check (id),
  few_left_at integer not null default 5 check (few_left_at between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.size_settings default values;
alter table public.size_settings enable row level security;
create policy "size_settings read" on public.size_settings for select using (true);

-- The store's own FSSAI licence number (14 digits); the company's is used while it is empty.
alter table public.stores add column fssai_number text check (fssai_number is null or fssai_number ~ '^[0-9]{14}$');

-- A basin line written for a size names it (no foreign key, like the other references on lines).
alter table public.stock_movements add column size_product_id uuid, add column size_quantity integer;
create index stock_movements_size_idx on public.stock_movements (size_product_id) where size_product_id is not null;

-- What the packer weighs for one unit of a loose line (as ordered; old lines stay null).
alter table public.order_items
  add column basin_amount integer check (basin_amount is null or basin_amount > 0),
  add column basin_unit text check (basin_unit is null or basin_unit in ('g', 'ml', 'piece', 'bunch'));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- A pack label in base units: "500 g" 500 g, "1.5 kg" 1500 g, "1 L" 1000 ml, "6 pcs" 6 pieces,
-- "1 dozen" 12 pieces, "Pack of 3" 3 pieces, "4 x 200 ml" 800 ml, "1 bunch" 1 bunch. Null when
-- the label is not a quantity.
create or replace function public.size_parse(p_label text, out amount integer, out unit text)
language plpgsql immutable set search_path = public as $$
declare
  v text := lower(trim(coalesce(p_label, '')));
  m text[];
  n numeric;
begin
  v := regexp_replace(v, '\s+', ' ', 'g');
  m := regexp_match(v, '^(\d+) ?x ?(\d+(?:\.\d+)?) ?(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)$');
  if m is not null then
    n := m[1]::numeric * m[2]::numeric;
    v := n::text || ' ' || m[3];
  end if;
  m := regexp_match(v, '^(\d+(?:\.\d+)?) ?(kg|kgs|kilos?|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)$');
  if m is not null then
    n := m[1]::numeric;
    if m[2] in ('kg', 'kgs', 'kilo', 'kilos') then amount := round(n * 1000); unit := 'g';
    elsif m[2] in ('l', 'ltr', 'litre', 'litres', 'liter', 'liters') then amount := round(n * 1000); unit := 'ml';
    elsif m[2] = 'ml' then amount := round(n); unit := 'ml';
    else amount := round(n); unit := 'g';
    end if;
  else
    m := regexp_match(v, '^(\d+) ?(pc|pcs|piece|pieces|nos|no)$');
    if m is not null then amount := m[1]::int; unit := 'piece'; end if;
    m := regexp_match(v, '^(\d+)? ?dozens?$');
    if m is not null then amount := coalesce(m[1]::int, 1) * 12; unit := 'piece'; end if;
    m := regexp_match(v, '^pack of (\d+)$');
    if m is not null then amount := m[1]::int; unit := 'piece'; end if;
    m := regexp_match(v, '^(\d+) ?bunch(es)?$');
    if m is not null then amount := m[1]::int; unit := 'bunch'; end if;
  end if;
  if amount is not null and amount <= 0 then
    amount := null; unit := null;
  end if;
end;
$$;

-- A base-unit amount as people say it: 1500 g "1.5 kg", 250 g "250 g", 12 pieces "12 pcs".
create or replace function public.size_label(p_amount integer, p_unit text)
returns text language sql immutable as $$
  select case
    when p_amount is null then null
    when p_unit = 'g' and p_amount >= 1000 then trim(trailing '.' from trim(trailing '0' from to_char(p_amount / 1000.0, 'FM999990.999'))) || ' kg'
    when p_unit = 'g' then p_amount || ' g'
    when p_unit = 'ml' and p_amount >= 1000 then trim(trailing '.' from trim(trailing '0' from to_char(p_amount / 1000.0, 'FM999990.999'))) || ' L'
    when p_unit = 'ml' then p_amount || ' ml'
    when p_unit = 'bunch' then p_amount || case when p_amount = 1 then ' bunch' else ' bunches' end
    else p_amount || case when p_amount = 1 then ' pc' else ' pcs' end
  end;
$$;

-- A loose size: its group, the basin product and the size in base units. No row for anything else
-- (a product without a group, a branded size, the basin itself).
create or replace function public.loose_size_of(p_product_id uuid, out group_id uuid, out basin_product_id uuid, out amount integer, out base_unit text)
language sql stable security definer set search_path = public as $$
  select g.id, g.basin_product_id, p.size_amount, g.base_unit
    from public.products p join public.product_groups g on g.id = p.group_id
   where p.id = p_product_id and g.kind = 'loose' and not p.is_basin and p.size_amount > 0 and g.basin_product_id is not null;
$$;

-- The leeway at a store: its own, else the group's, else 0.
create or replace function public.basin_leeway(p_store_id uuid, p_group_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select leeway from public.basin_store_leeway where store_id = p_store_id and group_id = p_group_id),
                  (select leeway from public.product_groups where id = p_group_id), 0);
$$;

-- What the basin can still give at a store, in base units, after its holds and the leeway.
create or replace function public.basin_free(p_store_id uuid, p_group_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select b.quantity - b.reserved
                     from public.product_groups g join public.inventory b on b.product_id = g.basin_product_id and b.store_id = p_store_id
                    where g.id = p_group_id), 0)
         - public.basin_leeway(p_store_id, p_group_id);
$$;

-- Keeps every size row of a loose group at a store in line with its basin: quantity = the size's
-- own holds + what the basin can still give in that size. Rows another transaction holds right now
-- are skipped (no deadlock between two orders for different sizes); that transaction refreshes
-- them itself when it writes. Sizes waiting for their first stock are offered once there is some.
create or replace function core.basin_refresh(p_store_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = core, public as $$
declare
  v_free integer := greatest(0, public.basin_free(p_store_id, p_group_id));
  v_prev text := coalesce(current_setting('ration.size_sync', true), '');
  r record;
begin
  perform set_config('ration.size_sync', 'on', true);
  update public.inventory i
     set quantity = i.reserved + v_free / p.size_amount, updated_at = now()
    from public.products p
   where p.group_id = p_group_id and not p.is_basin and p.size_amount > 0
     and i.store_id = p_store_id and i.product_id = p.id
     and i.quantity <> i.reserved + v_free / p.size_amount
     and i.product_id in (select x.product_id from public.inventory x join public.products xp on xp.id = x.product_id
                           where x.store_id = p_store_id and xp.group_id = p_group_id and not xp.is_basin
                           for update of x skip locked);
  perform set_config('ration.size_sync', v_prev, true);
  if v_free > 0 then
    for r in select i.product_id from public.inventory i join public.products p on p.id = i.product_id
              where i.store_id = p_store_id and p.group_id = p_group_id and not p.is_basin and i.waiting_for_stock and i.quantity > 0
    loop
      perform public.offer_when_stocked(p_store_id, r.product_id);
    end loop;
  end if;
end;
$$;
revoke execute on function core.basin_refresh(uuid, uuid) from public, anon, authenticated, service_role;

-- The basin's inventory row at a store (made when first needed: never offered to customers).
create or replace function core.basin_row(p_store_id uuid, p_basin_id uuid)
returns void language plpgsql security definer set search_path = core, public as $$
begin
  if not exists (select 1 from public.inventory where store_id = p_store_id and product_id = p_basin_id) then
    insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
    values (p_store_id, p_basin_id, 0, false, false) on conflict do nothing;
  end if;
end;
$$;
revoke execute on function core.basin_row(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Inventory follows the basin
-- ---------------------------------------------------------------------------

-- A basin row is never offered (it is not a product customers buy).
create or replace function public.inventory_basin_hidden()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select is_basin from public.products where id = new.product_id) then
    new.listed := false;
    new.waiting_for_stock := false;
  end if;
  return new;
end;
$$;
revoke execute on function public.inventory_basin_hidden() from public, anon, authenticated;
create trigger inventory_basin_hidden before insert or update of listed, waiting_for_stock, product_id on public.inventory
  for each row execute function public.inventory_basin_hidden();

-- A change written on a loose size's row goes to the basin in base units (quantity: stock in or
-- out; reserved: holds for orders), then every size of the group is refreshed. A change on the
-- basin refreshes the sizes. Counting a size is refused: the basin is what is counted.
create or replace function public.inventory_sizes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_group uuid;
  v_size record;
  v_basin public.inventory%rowtype;
  v_dq integer;
  v_dr integer;
  v_kind text;
  v_store public.stores%rowtype;
  v_q integer;
  v_r integer;
begin
  if coalesce(current_setting('ration.size_sync', true), '') = 'on' then
    return null;
  end if;
  select group_id into v_group from public.products where id = new.product_id and is_basin;
  if v_group is not null then
    perform core.basin_refresh(new.store_id, v_group);
    return null;
  end if;
  select * into v_size from public.loose_size_of(new.product_id);
  if v_size.group_id is null then
    return null;
  end if;
  v_dq := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
  v_dr := new.reserved - case when tg_op = 'INSERT' then 0 else old.reserved end;
  perform core.basin_row(new.store_id, v_size.basin_product_id);
  if v_dq <> 0 or v_dr <> 0 then
    v_kind := coalesce(current_setting('ration.stock_kind', true), '');
    if v_dq <> 0 and v_kind = 'count' then
      raise exception 'COUNT_THE_BASIN' using errcode = 'P0001';
    end if;
    select * into v_basin from public.inventory where store_id = new.store_id and product_id = v_size.basin_product_id for update;
    v_q := greatest(0, v_basin.quantity + v_dq * v_size.amount);
    v_r := greatest(0, v_basin.reserved + v_dr * v_size.amount);
    -- A new hold must leave the leeway in the basin (two orders for different sizes at once).
    if v_dr > 0 then
      select * into v_store from public.stores where id = new.store_id;
      if not (v_store.kind = 'retailer' and v_store.order_mode = 'review')
         and v_q - v_r < public.basin_leeway(new.store_id, v_size.group_id) then
        raise exception 'OUT_OF_STOCK:%', (select name from public.products where id = new.product_id) using errcode = 'P0001';
      end if;
    end if;
    if v_kind = '' then
      perform set_config('ration.stock_kind', case when tg_op = 'INSERT' then 'opening' else 'adjustment' end, true);
    end if;
    perform set_config('ration.size_product', new.product_id::text, true);
    perform set_config('ration.size_qty', v_dq::text, true);
    perform set_config('ration.size_sync', 'on', true);
    update public.inventory set quantity = v_q, reserved = v_r, updated_at = now()
     where store_id = new.store_id and product_id = v_size.basin_product_id;
    perform set_config('ration.size_sync', '', true);
    perform set_config('ration.size_product', '', true);
    perform set_config('ration.size_qty', '', true);
    perform set_config('ration.stock_kind', v_kind, true);
  end if;
  perform core.basin_refresh(new.store_id, v_size.group_id);
  return null;
end;
$$;
revoke execute on function public.inventory_sizes() from public, anon, authenticated;
create trigger inventory_sizes after insert or update of quantity, reserved on public.inventory
  for each row execute function public.inventory_sizes();

-- The register logs every change of inventory.quantity (as 0052), except a loose size's: its
-- stock is the basin's, and the basin's line names the size.
create or replace function public.inventory_log_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_delta integer := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
begin
  if v_delta = 0 or current_setting('ration.stock_restate', true) = 'on' then
    return null;
  end if;
  if exists (select 1 from public.loose_size_of(new.product_id) s where s.group_id is not null) then
    return null;
  end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, note, actor_id, ticket_id,
                                      size_product_id, size_quantity)
  values (new.store_id, new.product_id,
          coalesce(nullif(current_setting('ration.stock_kind', true), ''), case when tg_op = 'INSERT' then 'opening' else 'adjustment' end),
          v_delta, new.quantity,
          nullif(current_setting('ration.stock_cost', true), '')::bigint,
          nullif(current_setting('ration.stock_ref', true), ''),
          nullif(current_setting('ration.stock_note', true), ''),
          auth.uid(),
          nullif(current_setting('ration.stock_ticket', true), '')::uuid,
          nullif(current_setting('ration.size_product', true), '')::uuid,
          nullif(current_setting('ration.size_qty', true), '')::integer);
  return null;
end;
$$;

-- As 0069; stock changes of a loose size go to its basin in base units (the cost per base unit),
-- the line naming the size. Counting a size is refused (count the basin).
create or replace function public.apply_stock_change(p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text, p_cost bigint default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_inv public.inventory%rowtype;
  v_kind text;
  v_size record;
  v_after integer;
begin
  if not exists (select 1 from public.inventory where store_id = p_store_id and product_id = p_product_id) then
    if public.store_follows_list(p_store_id) then
      v_kind := (select kind from public.stores where id = p_store_id);
      perform public.list_sync(array[p_store_id], v_kind, array[p_product_id]);
      insert into public.inventory (store_id, product_id, quantity, listed) values (p_store_id, p_product_id, 0, false) on conflict do nothing;
    else
      insert into public.inventory (store_id, product_id, quantity) values (p_store_id, p_product_id, 0) on conflict do nothing;
    end if;
  end if;
  select * into v_size from public.loose_size_of(p_product_id);
  if v_size.group_id is not null then
    if p_kind = 'count' then
      raise exception 'COUNT_THE_BASIN' using errcode = 'P0001';
    end if;
    perform set_config('ration.size_product', p_product_id::text, true);
    perform set_config('ration.size_qty', p_delta::text, true);
    v_after := public.apply_stock_change(p_store_id, v_size.basin_product_id, p_delta * v_size.amount, p_kind, p_ref, p_note,
                                         case when p_cost is not null then greatest(1, round(p_cost::numeric / v_size.amount))::bigint end, p_force);
    perform set_config('ration.size_product', '', true);
    perform set_config('ration.size_qty', '', true);
    return v_after / v_size.amount;
  end if;
  select * into v_inv from public.inventory where store_id = p_store_id and product_id = p_product_id for update;
  if v_inv.quantity + p_delta < v_inv.reserved and not p_force then
    raise exception 'STOCK_BELOW_RESERVED:%', v_inv.reserved using errcode = 'P0001';
  end if;
  if v_inv.quantity + p_delta < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  perform public.set_stock_context(p_kind, p_ref, p_note, p_cost);
  update public.inventory set quantity = quantity + p_delta, updated_at = now() where store_id = p_store_id and product_id = p_product_id;
  perform public.set_stock_context(null);
  return v_inv.quantity + p_delta;
end;
$$;

-- As 0052, per order line: a basin line written for a size counts in that size.
create or replace function public.order_stock_out(p_order_id uuid)
returns table (product_id uuid, quantity integer) language sql stable security definer set search_path = public as $$
  select coalesce(m.size_product_id, m.product_id), -sum(coalesce(m.size_quantity, m.quantity))::int
    from public.orders o join public.stock_movements m on m.reference = o.order_number and m.store_id = o.store_id
   where o.id = p_order_id and m.kind in ('sale', 'return', 'failed_return', 'missing_return')
   group by coalesce(m.size_product_id, m.product_id);
$$;

-- As 0052; a loose size's line is the basin's line that names it.
create or replace function public.ticket_stock_line(p_ticket_id uuid, p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  perform set_config('ration.stock_ticket', p_ticket_id::text, true);
  perform public.apply_stock_change(p_store_id, p_product_id, p_delta, p_kind, p_ref, p_note, null, true);
  perform set_config('ration.stock_ticket', '', true);
  return (select id from public.stock_movements where store_id = p_store_id and (product_id = p_product_id or size_product_id = p_product_id) and kind = p_kind
           order by created_at desc limit 1);
end;
$$;

-- What one unit of a loose line takes from the basin, as ordered.
create or replace function public.order_items_basin()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  select * into v from public.loose_size_of(new.product_id);
  if v.group_id is not null then
    new.basin_amount := v.amount;
    new.basin_unit := v.base_unit;
  end if;
  return new;
end;
$$;
revoke execute on function public.order_items_basin() from public, anon, authenticated;
create trigger order_items_basin before insert on public.order_items
  for each row execute function public.order_items_basin();

-- As 0035; a loose line costs the basin's cost per base unit times its size.
create or replace function public.order_items_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_item_costs (order_item_id, order_id, unit_cost)
  select new.id, new.order_id, coalesce(cb.last_unit_cost * ls.amount, c.last_unit_cost)
    from public.orders o
    left join public.inventory_costs c on c.store_id = o.store_id and c.product_id = new.product_id
    left join lateral public.loose_size_of(new.product_id) ls on true
    left join public.inventory_costs cb on cb.store_id = o.store_id and cb.product_id = ls.basin_product_id
   where o.id = new.order_id and coalesce(cb.last_unit_cost * ls.amount, c.last_unit_cost) is not null
  on conflict (order_item_id) do nothing;
  return null;
end;
$$;

-- As 0052; a loose size's stock lines are the basin's lines that name it, and what is left of it
-- is the basin's stock in that size.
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
  v_size record;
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
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'sale';
        select v_ids || coalesce(jsonb_agg(to_jsonb(id::text)), '[]'::jsonb) into v_ids from public.stock_movements
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'delivery_lost';
      end if;
      if r.ordered > r.sold then
        -- Only held for the order: the goods leave stock now, as lost.
        select * into v_size from public.loose_size_of(r.product_id);
        if v_size.group_id is not null then
          select quantity / v_size.amount into v_have from public.inventory where store_id = v_order.store_id and product_id = v_size.basin_product_id;
        else
          select quantity into v_have from public.inventory where store_id = v_order.store_id and product_id = r.product_id;
        end if;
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

-- As 0058; a loose line says what to weigh from the basin, and its rack and batches are the
-- basin's (in base units).
create or replace function public.packer_pick_list(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_kind text;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_kind := (select kind from public.stores where id = o.store_id);
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'store_id', o.store_id, 'store_kind', v_kind,
    'substitution_pref', coalesce(o.substitution_pref, '{"mode": "call_me", "max_price_increase_pct": 10, "same_brand_only": false}'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_item_id', l.id, 'product_id', l.product_id, 'name', l.name, 'unit_label', l.unit_label, 'quantity', l.quantity,
               'item_code', l.item_code, 'barcode', l.barcode, 'bin', l.bin, 'in_stock', l.in_stock, 'reserved', l.reserved,
               'substitute_for', l.substitute_for, 'batches', l.batches,
               'weigh', case when l.basin_id is not null then 'Weigh ' || l.unit_label || ' from the basin' end)
             order by l.bin is null, l.bin, l.name)
        from (select i.id, i.product_id, i.name, i.unit_label, i.quantity, i.substitute_for, p.item_code, p.barcode,
                     coalesce(inv.bin, binv.bin) as bin, ls.basin_product_id as basin_id,
                     coalesce(inv.quantity, 0) as in_stock, coalesce(inv.reserved, 0) as reserved,
                     coalesce((select jsonb_agg(jsonb_build_object('batch_id', b.id, 'batch_code', b.batch_code, 'expiry_date', b.expiry_date,
                                                                   'quantity_left', b.quantity_left, 'breaks_freshness', b.breaks)
                                                order by b.breaks, b.expiry_date nulls last, b.received_at, b.id)
                                 from (select sb.*, (f.days is not null and sb.expiry_date is not null and sb.expiry_date < current_date + f.days) as breaks
                                         from public.stock_batches sb
                                         left join lateral (select case when v_kind in ('dark_store', 'godown') then public.product_freshness_days(i.product_id) end as days) f on true
                                        where sb.store_id = o.store_id and sb.product_id = coalesce(ls.basin_product_id, i.product_id) and sb.status = 'active' and sb.quantity_left > 0
                                        order by breaks, sb.expiry_date nulls last, sb.received_at, sb.id
                                        limit 3) b), '[]'::jsonb) as batches
                from public.order_items i
                join public.products p on p.id = i.product_id
                left join lateral public.loose_size_of(i.product_id) ls on true
                left join public.inventory inv on inv.store_id = o.store_id and inv.product_id = i.product_id
                left join public.inventory binv on binv.store_id = o.store_id and binv.product_id = ls.basin_product_id
               where i.order_id = o.id and i.quantity > 0) l), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Grouping
-- ---------------------------------------------------------------------------

-- The kind of a loose item, from its name and shelf (the owner edits it afterwards); null when it
-- is not something weighed from a basin (frozen packs, kits, bakery, unbranded household goods).
create or replace function public.loose_kind_for(p_name text, p_category_slug text, p_base_unit text, p_amount integer)
returns text language plpgsql immutable set search_path = public as $$
declare
  n text := lower(coalesce(p_name, ''));
  c text := coalesce(p_category_slug, '');
  v_loose boolean := n ~ '\(loose\)';
begin
  if p_base_unit is null then
    return null;
  end if;
  if not v_loose and n ~ '(frozen|unbranded|\mkit\M|combo|batter|bread|\mbuns?\M|\meggs?\M|bowl|garland|\mcut\M|wafers|chips|popcorn|puffs|gift)' then
    return null;
  end if;
  if c like 'vegetables-fruits%' and not (v_loose and n ~ '(atta|flour|rice|dal|moong|chana|seeds)') then
    if c ~ '(freshly-cut|frozen|flowers)' and not v_loose then
      return null;
    end if;
    if n ~ '\m(coriander|mint|curry leaves?)\M' and p_base_unit = 'bunch' then
      return 'herbs';
    end if;
    if n ~ '\m(onions?|potato(es)?|tomato(es)?)\M' and n !~ '\m(spring|sweet|cherry)\M' then
      return 'onion_potato_tomato';
    end if;
    if c ~ 'fruits' then
      return case when p_base_unit = 'g' then 'fruits' when p_base_unit = 'piece' and p_amount >= 6 then 'fruits_dozen' when p_base_unit = 'piece' then 'fruits_piece' end;
    end if;
    return case when p_base_unit in ('g', 'bunch', 'piece') then 'vegetables' end;
  end if;
  if not v_loose then
    return null;
  end if;
  if c like 'chips-namkeen%' then return 'snacks'; end if;
  if n ~ '\moil\M' and p_base_unit = 'ml' then return 'oil'; end if;
  if p_base_unit <> 'g' then return 'other'; end if;
  if n ~ '\msalt\M' then return 'salt'; end if;
  if n ~ '(sugar|jaggery|\mgur\M)' then return 'sugar'; end if;
  if n ~ '(atta|flour|besan|maida|sooji|suji|rava|sattu)' then return 'flours'; end if;
  if n ~ '\mrice\M' and n !~ '(flakes|puff)' then return 'rice'; end if;
  if n ~ '(\mdal\M|masoor|rajma|chana|moong|urad|toor|lobia|cowpea|\mpeas\M|chole|kabuli|matki|kulthi|soya)' then return 'dals'; end if;
  if c like 'oil-ghee-masala%' then return 'spices'; end if;
  if c like 'dry-fruits-cereals%' then
    return case when n ~ '(cashew|almond|raisin|walnut|pista|dates|\mfigs?\M|apricot|seeds?\M|nuts?\M|makhana|kernels)' then 'dry_fruits' else 'grains' end;
  end if;
  if c like 'atta-rice-dal%' then return 'grains'; end if;
  return 'other';
end;
$$;

-- A product's name without its pack size and the "(Loose)" mark: what its sizes share.
create or replace function public.size_family_name(p_name text)
returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '\s*\(loose\)\s*', ' ', 'g'),
                                            '\s*\d+(\.\d+)?\s*(g|kg|ml|l|ltr|pcs?)\M', '', 'g'), '\s+', ' ', 'g'));
$$;

-- A unique slug from a wish.
create or replace function core.free_slug(p_wish text)
returns text language plpgsql security definer set search_path = core, public as $$
declare
  v_base text := coalesce(nullif(trim(both '-' from regexp_replace(lower(coalesce(p_wish, '')), '[^a-z0-9]+', '-', 'g')), ''), 'product');
  v text := v_base;
  i integer := 2;
begin
  while exists (select 1 from public.products where slug = v) loop
    v := v_base || '-' || i;
    i := i + 1;
  end loop;
  return v;
end;
$$;
revoke execute on function core.free_slug(text) from public, anon, authenticated, service_role;

-- Moves a product into a loose group's basin: at each store its stock goes out of the product
-- (transfer_out) and into the basin (transfer_in, in base units; batches with an expiry keep it),
-- its holds become the basin's, and from then on the product is a size of the basin.
create or replace function core.size_join_basin(p_product_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = core, public as $$
declare
  g public.product_groups%rowtype;
  p public.products%rowtype;
  v_size record;
  inv record;
  b record;
  v_left integer;
  v_take integer;
  v_bid uuid;
  v_note text;
  v_batches jsonb;
begin
  select * into g from public.product_groups where id = p_group_id for update;
  select * into p from public.products where id = p_product_id for update;
  if g.id is null or p.id is null or g.kind <> 'loose' or g.basin_product_id is null or p.is_basin or p.owner_store_id is not null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p.group_id = p_group_id then
    return;
  end if;
  if p.group_id is not null and exists (select 1 from public.product_groups x where x.id = p.group_id and x.kind = 'loose') then
    raise exception 'LOOSE_SIZE' using errcode = 'P0001';  -- already a size of another basin
  end if;
  select * into v_size from public.size_parse(p.unit_label);
  if v_size.amount is null or v_size.unit is distinct from g.base_unit then
    raise exception 'SIZE_UNIT_MISMATCH:%', p.unit_label using errcode = 'P0001';
  end if;
  v_note := 'Sizes: moved into the loose basin of ' || g.name;
  for inv in select * from public.inventory where product_id = p.id order by store_id for update loop
    perform core.basin_row(inv.store_id, g.basin_product_id);
    if inv.quantity > 0 then
      v_left := inv.quantity;
      -- The batches with an expiry, as they are before the stock leaves them.
      select coalesce(jsonb_agg(jsonb_build_object('batch_code', sb.batch_code, 'expiry_date', sb.expiry_date, 'received_at', sb.received_at,
                                                   'unit_cost', sb.unit_cost, 'quantity_left', sb.quantity_left) order by sb.expiry_date, sb.received_at), '[]'::jsonb)
        into v_batches
        from public.stock_batches sb
       where sb.store_id = inv.store_id and sb.product_id = p.id and sb.status = 'active' and sb.quantity_left > 0 and sb.expiry_date is not null;
      perform public.apply_stock_change(inv.store_id, p.id, -inv.quantity, 'transfer_out', null, v_note, null, true);
      for b in select * from jsonb_to_recordset(v_batches) as x(batch_code text, expiry_date date, received_at timestamptz, unit_cost bigint, quantity_left integer) loop
        exit when v_left <= 0;
        v_take := least(v_left, b.quantity_left);
        insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, received_at, unit_cost, quantity_received)
        values (inv.store_id, g.basin_product_id, b.batch_code, b.expiry_date, b.received_at,
                case when b.unit_cost is not null then greatest(1, round(b.unit_cost::numeric / v_size.amount))::bigint end, v_take * v_size.amount)
        returning id into v_bid;
        perform set_config('ration.batch_id', v_bid::text, true);
        perform public.apply_stock_change(inv.store_id, g.basin_product_id, v_take * v_size.amount, 'transfer_in', null, v_note, null, true);
        perform set_config('ration.batch_id', '', true);
        v_left := v_left - v_take;
      end loop;
      if v_left > 0 then
        perform public.apply_stock_change(inv.store_id, g.basin_product_id, v_left * v_size.amount, 'transfer_in', null, v_note, null, true);
      end if;
    end if;
    if inv.reserved > 0 then
      update public.inventory set reserved = reserved + inv.reserved * v_size.amount, updated_at = now()
       where store_id = inv.store_id and product_id = g.basin_product_id;
    end if;
    insert into public.inventory_costs (store_id, product_id, last_unit_cost, updated_at)
    select c.store_id, g.basin_product_id, greatest(1, round(c.last_unit_cost::numeric / v_size.amount))::bigint, c.updated_at
      from public.inventory_costs c where c.store_id = inv.store_id and c.product_id = p.id and c.last_unit_cost is not null
    on conflict do nothing;
  end loop;
  update public.products set group_id = g.id, size_amount = v_size.amount, size_unit = v_size.unit, size_sort = v_size.amount, updated_at = now()
   where id = p.id;
  for inv in select distinct store_id from public.inventory where product_id = p.id loop
    perform core.basin_refresh(inv.store_id, g.id);
  end loop;
end;
$$;
revoke execute on function core.size_join_basin(uuid, uuid) from public, anon, authenticated, service_role;

-- A new loose group from products of one family (all of one base unit): its hidden basin product,
-- then each product's stock moved into the basin. Returns the group.
create or replace function core.size_make_loose(p_name text, p_product_ids uuid[], p_loose_kind text, p_actor uuid)
returns uuid language plpgsql security definer set search_path = core, public as $$
declare
  t public.products%rowtype;
  v_unit text;
  v_amount integer;
  v_gid uuid;
  v_basin uuid;
  v_id uuid;
begin
  if coalesce(cardinality(p_product_ids), 0) = 0 or nullif(trim(p_name), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- The template (and default size): 1 kg / 1 L when there is one, else the smallest.
  select p.* into t from public.products p, lateral public.size_parse(p.unit_label) s
   where p.id = any (p_product_ids)
   order by (s.amount = 1000) desc nulls last, s.amount nulls last, p.name limit 1;
  select s.amount, s.unit into v_amount, v_unit from public.size_parse(t.unit_label) s;
  if v_unit is null then
    raise exception 'SIZE_UNIT_MISMATCH:%', t.unit_label using errcode = 'P0001';
  end if;
  insert into public.product_groups (name, kind, status, loose_kind, base_unit, created_by, decided_by, decided_at)
  values (trim(p_name), 'loose', 'ok', coalesce(p_loose_kind, 'other'), v_unit, p_actor, p_actor, now())
  returning id into v_gid;
  insert into public.products (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg,
                               is_active, orderable, hsn_code, group_id, size_amount, size_unit, is_basin, packed_by)
  values (t.category_id, null, trim(p_name) || ' (basin)', core.free_slug(trim(p_name) || '-basin'),
          'The loose stock every size of ' || trim(p_name) || ' is weighed from, counted in ' || case v_unit when 'g' then 'grams' when 'ml' then 'millilitres' when 'bunch' then 'bunches' else 'pieces' end || '.',
          'Basin, in ' || case v_unit when 'g' then 'g' when 'ml' then 'ml' when 'bunch' then 'bunches' else 'pcs' end,
          greatest(1, round(t.mrp::numeric / v_amount))::bigint, greatest(1, round(t.mrp::numeric / v_amount))::bigint, t.tax_rate, t.images, '{}', t.is_veg,
          false, false, t.hsn_code, v_gid, 1, v_unit, true, 'we_pack')
  returning id into v_basin;
  update public.product_groups set basin_product_id = v_basin, default_product_id = t.id where id = v_gid;
  foreach v_id in array p_product_ids loop
    perform core.size_join_basin(v_id, v_gid);
    update public.products set packed_by = coalesce(packed_by, 'we_pack') where id = v_id;
  end loop;
  return v_gid;
end;
$$;
revoke execute on function core.size_make_loose(text, uuid[], text, uuid) from public, anon, authenticated, service_role;

-- Finds groups among products not in one yet. Loose items (unbranded, weighed from a basin by
-- their kind) of one family become live loose groups, their stock moved into the basin. Branded
-- (and supplier-packed) products of the same brand and name that differ only by size become
-- proposed groups for the owner's OK or Split; a set the owner split once is not proposed again.
create or replace function public.admin_sizes_propose()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_gid uuid;
  v_loose integer := 0;
  v_loose_products integer := 0;
  v_branded integer := 0;
  v_default uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Loose
  for r in
    select x.family, x.unit, min(x.kind) as kind, min(x.display) as display, array_agg(x.id order by x.amount) as ids
      from (select p.id, public.size_family_name(p.name) as family, s.unit, s.amount,
                   trim(regexp_replace(p.name, '\s*\(loose\)\s*', ' ', 'gi')) as display,
                   public.loose_kind_for(p.name, c.slug, s.unit, s.amount) as kind
              from public.products p join public.categories c on c.id = p.category_id
              cross join lateral public.size_parse(p.unit_label) s
             where p.group_id is null and not p.is_basin and p.is_active and p.owner_store_id is null and p.brand_id is null
               and s.unit is not null) x
     where x.kind is not null
     group by x.family, x.unit
     -- one product per size: two products of the same size are different items, not sizes
     having count(*) = count(distinct x.amount)
     order by 1
  loop
    v_gid := core.size_make_loose(initcap(r.display), r.ids, r.kind, auth.uid());
    v_loose := v_loose + 1;
    v_loose_products := v_loose_products + cardinality(r.ids);
  end loop;
  -- Branded and supplier-packed
  for r in
    select x.brand_id, x.family, min(x.name) as name, array_agg(x.id order by x.amount nulls last, x.unit_label) as ids
      from (select p.id, p.brand_id, p.name, p.unit_label, public.size_family_name(p.name) as family, s.amount
              from public.products p left join lateral public.size_parse(p.unit_label) s on true
             where p.group_id is null and not p.is_basin and p.is_active and p.owner_store_id is null) x
     group by x.brand_id, x.family
     having count(*) > 1 and count(distinct lower(x.unit_label)) = count(*)
  loop
    continue when exists (select 1 from public.product_groups g where g.status = 'split' and g.split_members @> r.ids);
    -- The default size: the one sold most in the last 90 days, else the smallest.
    select p.id into v_default from public.products p
      left join lateral (select coalesce(sum(i.quantity), 0) as sold from public.order_items i join public.orders o on o.id = i.order_id
                          where i.product_id = p.id and o.created_at > now() - interval '90 days' and o.status not in ('cancelled', 'pending_payment')) s on true
     where p.id = any (r.ids)
     order by s.sold desc, array_position(r.ids, p.id) limit 1;
    insert into public.product_groups (name, brand_id, kind, status, default_product_id, created_by)
    values (r.name, r.brand_id, 'branded', 'proposed', v_default, auth.uid())
    returning id into v_gid;
    update public.products p set group_id = v_gid, size_amount = (public.size_parse(p.unit_label)).amount,
           size_unit = (public.size_parse(p.unit_label)).unit,
           size_sort = coalesce((public.size_parse(p.unit_label)).amount, array_position(r.ids, p.id)), updated_at = now()
     where p.id = any (r.ids);
    v_branded := v_branded + 1;
  end loop;
  return jsonb_build_object('loose_groups', v_loose, 'loose_products', v_loose_products, 'branded_proposed', v_branded);
end;
$$;

-- Makes a loose group by hand from products the owner chose (the owner's final loose list).
create or replace function public.admin_size_make_loose(p_name text, p_product_ids uuid[], p_loose_kind text default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.products where id = any (p_product_ids) and group_id is not null) then
    raise exception 'ALREADY_GROUPED' using errcode = 'P0001';
  end if;
  if p_loose_kind is not null and not exists (select 1 from public.loose_kinds where kind = p_loose_kind) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return core.size_make_loose(p_name, p_product_ids, coalesce(p_loose_kind,
    (select public.loose_kind_for(p.name, c.slug, s.unit, s.amount) from public.products p join public.categories c on c.id = p.category_id,
            lateral public.size_parse(p.unit_label) s where p.id = p_product_ids[1]), 'other'), auth.uid());
end;
$$;

-- OK (live: one product with its sizes) or Split (separate products again) for a branded group.
create or replace function public.admin_size_group_decide(p_group_id uuid, p_decision text)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.product_groups%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into g from public.product_groups where id = p_group_id for update;
  if not found or g.kind <> 'branded' or p_decision not in ('ok', 'split') or g.status = 'split' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_decision = 'ok' then
    if (select count(*) from public.products where group_id = g.id) < 1 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    update public.product_groups set status = 'ok', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = g.id;
  else
    update public.product_groups
       set status = 'split', decided_by = auth.uid(), decided_at = now(), updated_at = now(), default_product_id = null,
           split_members = coalesce((select array_agg(id order by id) from public.products where group_id = g.id), '{}')
     where id = g.id;
    update public.products set group_id = null, updated_at = now() where group_id = g.id;
  end if;
end;
$$;

-- A group's name, web source link, default size, kind of loose item and note.
create or replace function public.admin_size_group_update(p_group_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.product_groups%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into g from public.product_groups where id = p_group_id for update;
  if not found or g.status = 'split' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_patch ? 'default_product_id' and not exists (select 1 from public.products where id = (p_patch->>'default_product_id')::uuid and group_id = g.id and is_active and not is_basin) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_patch ? 'loose_kind' and (g.kind <> 'loose' or not exists (select 1 from public.loose_kinds where kind = p_patch->>'loose_kind')) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_patch ? 'name' and nullif(trim(p_patch->>'name'), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.product_groups
     set name = case when p_patch ? 'name' then trim(p_patch->>'name') else name end,
         source_url = case when p_patch ? 'source_url' then nullif(trim(p_patch->>'source_url'), '') else source_url end,
         default_product_id = case when p_patch ? 'default_product_id' then (p_patch->>'default_product_id')::uuid else default_product_id end,
         loose_kind = case when p_patch ? 'loose_kind' then p_patch->>'loose_kind' else loose_kind end,
         note = case when p_patch ? 'note' then nullif(trim(p_patch->>'note'), '') else note end,
         updated_at = now()
   where id = g.id;
  if g.kind = 'loose' and p_patch ? 'name' then
    update public.products set name = trim(p_patch->>'name') || ' (basin)', updated_at = now() where id = g.basin_product_id;
  end if;
end;
$$;

-- A product into another group (null: its own product again). A loose size cannot leave its basin
-- (remove the size instead); moving into a loose group moves the product's stock into the basin.
create or replace function public.admin_size_move(p_product_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.products%rowtype;
  g public.product_groups%rowtype;
  v_old uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into p from public.products where id = p_product_id for update;
  if not found or p.is_basin or p.owner_store_id is not null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.product_groups x where x.id = p.group_id and x.kind = 'loose') then
    raise exception 'LOOSE_SIZE' using errcode = 'P0001';
  end if;
  v_old := p.group_id;
  if p_group_id is null then
    update public.products set group_id = null, updated_at = now() where id = p.id;
  else
    select * into g from public.product_groups where id = p_group_id;
    if not found or g.status = 'split' then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    if g.kind = 'loose' then
      update public.products set group_id = null where id = p.id;
      perform core.size_join_basin(p.id, g.id);
    else
      update public.products q set group_id = g.id, size_amount = (public.size_parse(q.unit_label)).amount,
             size_unit = (public.size_parse(q.unit_label)).unit,
             size_sort = coalesce((public.size_parse(q.unit_label)).amount, q.size_sort), updated_at = now()
       where q.id = p.id;
    end if;
  end if;
  -- The group it left keeps a default size it still has.
  if v_old is not null then
    update public.product_groups set default_product_id = (select id from public.products where group_id = v_old and is_active order by size_sort, size_amount limit 1), updated_at = now()
     where id = v_old and (default_product_id = p.id or default_product_id is null);
  end if;
end;
$$;

-- A loose group gets a new size (its own SKU, offered wherever the group's default size is, on the
-- same default lists), or a removed size back. Price and MRP in paise; without them, the default
-- size's price per base unit, to the rupee.
create or replace function public.admin_size_add(p_group_id uuid, p_label text, p_price bigint default null, p_mrp bigint default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  g public.product_groups%rowtype;
  t public.products%rowtype;
  v_size record;
  v_id uuid;
  v_price bigint;
  v_mrp bigint;
  v_stem text;
  v_label text;
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into g from public.product_groups where id = p_group_id for update;
  if not found or g.kind <> 'loose' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';  -- branded sizes come from the catalogue
  end if;
  select * into v_size from public.size_parse(p_label);
  if v_size.amount is null or v_size.unit <> g.base_unit then
    raise exception 'SIZE_UNIT_MISMATCH:%', p_label using errcode = 'P0001';
  end if;
  select * into t from public.products where id = g.default_product_id;
  if t.id is null then
    select * into t from public.products where group_id = g.id and not is_basin order by is_active desc, size_sort limit 1;
  end if;
  if t.id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_price := coalesce(p_price, greatest(100, round(t.price::numeric * v_size.amount / t.size_amount / 100) * 100)::bigint);
  v_mrp := coalesce(p_mrp, greatest(v_price, round(t.mrp::numeric * v_size.amount / t.size_amount / 100) * 100)::bigint);
  if v_price <= 0 or v_price > v_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  v_label := case when trim(p_label) ~* '^\d+(\.\d+)?\s*(g|kg|ml|l)$' then public.size_label(v_size.amount, v_size.unit) else trim(p_label) end;
  select id into v_id from public.products where group_id = g.id and not is_basin and size_amount = v_size.amount;
  perform public.list_sync_set(true);
  if v_id is not null then
    if (select is_active from public.products where id = v_id) then
      raise exception 'SIZE_EXISTS' using errcode = 'P0001';
    end if;
    update public.products set is_active = true, price = v_price, mrp = v_mrp, unit_label = v_label, updated_at = now() where id = v_id;
  else
    v_stem := regexp_replace(t.slug, '-[0-9.]+-?(g|kg|ml|l|pc|pcs|bunch|bunches|dozen)$', '');
    insert into public.products (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg,
                                 orderable, image_credit, hsn_code, group_id, size_amount, size_unit, size_sort,
                                 packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care)
    values (t.category_id, t.brand_id, t.name, core.free_slug(v_stem || '-' || v_label), t.description, v_label, v_mrp, v_price, t.tax_rate,
            t.images, t.tags, t.is_veg, t.orderable, t.image_credit, t.hsn_code, g.id, v_size.amount, v_size.unit, v_size.amount,
            t.packed_by, t.manufacturer, t.manufacturer_address, t.country_of_origin, t.best_before, t.customer_care)
    returning id into v_id;
    insert into public.product_names (product_id, lang, name)
    select v_id, n.lang, n.name from public.product_names n where n.product_id = t.id on conflict do nothing;
  end if;
  -- Offered wherever the default size is (waiting for stock where it waits), on the same lists.
  insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
  select d.store_id, v_id, 0, d.listed, d.waiting_for_stock from public.inventory d where d.product_id = t.id
  on conflict (store_id, product_id) do update set listed = excluded.listed, waiting_for_stock = excluded.waiting_for_stock, updated_at = now();
  update public.inventory i set listed = false, waiting_for_stock = false, updated_at = now()
   where i.product_id = v_id and not exists (select 1 from public.inventory d where d.product_id = t.id and d.store_id = i.store_id);
  insert into public.default_list_items (section, slot, product_id, listed)
  select d.section, d.slot, v_id, d.listed from public.default_list_items d where d.product_id = t.id
  on conflict do nothing;
  perform set_config('ration.list_sync', v_prev, true);
  perform core.basin_refresh(i.store_id, g.id) from public.inventory i where i.product_id = v_id;
  return v_id;
end;
$$;

-- Takes a loose size off sale (its SKU stays for old orders and the register).
create or replace function public.admin_size_remove(p_product_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_group uuid;
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select group_id into v_group from public.loose_size_of(p_product_id);
  if v_group is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform public.list_sync_set(true);
  update public.products set is_active = false, updated_at = now() where id = p_product_id;
  update public.inventory set listed = false, waiting_for_stock = false, updated_at = now() where product_id = p_product_id;
  delete from public.default_list_items where product_id = p_product_id;
  perform set_config('ration.list_sync', v_prev, true);
  update public.product_groups
     set default_product_id = (select id from public.products where group_id = v_group and is_active and not is_basin
                                order by abs(size_amount - 1000), size_amount limit 1), updated_at = now()
   where id = v_group and default_product_id = p_product_id;
end;
$$;

-- Starting sizes and leeway by kind (loose_kinds) for loose groups: sizes the group lacks are
-- added (priced from its default size), and a leeway not set yet is filled. Sizes already there,
-- and a leeway someone set, stay as they are. Returns what was added.
create or replace function public.admin_sizes_fill_starting(p_group_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g record;
  v_label text;
  v_size record;
  v_sizes integer := 0;
  v_leeways integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for g in
    select pg.id, pg.base_unit, pg.leeway, k.sizes, k.leeway as kind_leeway, k.base_unit as kind_unit
      from public.product_groups pg join public.loose_kinds k on k.kind = pg.loose_kind
     where pg.kind = 'loose' and (p_group_id is null or pg.id = p_group_id)
     order by pg.name
  loop
    if g.leeway is null then
      update public.product_groups set leeway = g.kind_leeway, updated_at = now() where id = g.id;
      v_leeways := v_leeways + 1;
    end if;
    continue when g.kind_unit <> g.base_unit;
    foreach v_label in array g.sizes loop
      select * into v_size from public.size_parse(v_label);
      continue when v_size.amount is null or v_size.unit <> g.base_unit
                 or exists (select 1 from public.products where group_id = g.id and not is_basin and size_amount = v_size.amount and is_active);
      perform public.admin_size_add(g.id, v_label);
      v_sizes := v_sizes + 1;
    end loop;
  end loop;
  -- The leeway changed what every size can sell.
  perform core.basin_refresh(i.store_id, pg.id)
     from public.product_groups pg join public.inventory i on i.product_id = pg.basin_product_id
    where pg.kind = 'loose' and (p_group_id is null or pg.id = p_group_id);
  return jsonb_build_object('sizes_added', v_sizes, 'leeways_set', v_leeways);
end;
$$;

-- The leeway of a loose group (p_store_id null) or one store's own (p_leeway null removes it), in
-- base units (g, ml, pieces, bunches).
create or replace function public.admin_set_leeway(p_group_id uuid, p_store_id uuid, p_leeway integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.product_groups where id = p_group_id and kind = 'loose')
     or (p_leeway is not null and (p_leeway < 0 or p_leeway > 1000000))
     or (p_store_id is not null and not exists (select 1 from public.stores where id = p_store_id)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_store_id is null then
    update public.product_groups set leeway = p_leeway, updated_at = now() where id = p_group_id;
  elsif p_leeway is null then
    delete from public.basin_store_leeway where store_id = p_store_id and group_id = p_group_id;
  else
    insert into public.basin_store_leeway (store_id, group_id, leeway, updated_by) values (p_store_id, p_group_id, p_leeway, auth.uid())
    on conflict (store_id, group_id) do update set leeway = excluded.leeway, updated_by = excluded.updated_by, updated_at = now();
  end if;
  for r in select i.store_id from public.inventory i join public.product_groups g on g.basin_product_id = i.product_id
            where g.id = p_group_id and (p_store_id is null or i.store_id = p_store_id) loop
    perform core.basin_refresh(r.store_id, p_group_id);
  end loop;
end;
$$;

-- The starting numbers of one kind (sizes as labels, leeway in base units).
create or replace function public.admin_set_loose_kind(p_kind text, p_sizes text[], p_leeway integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_unit text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select base_unit into v_unit from public.loose_kinds where kind = p_kind;
  if v_unit is null or p_leeway is null or p_leeway < 0 or p_leeway > 1000000
     or exists (select 1 from unnest(coalesce(p_sizes, '{}')) l, lateral public.size_parse(l) s where s.unit is distinct from v_unit) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.loose_kinds set sizes = coalesce(p_sizes, '{}'), leeway = p_leeway, updated_at = now(), updated_by = auth.uid() where kind = p_kind;
end;
$$;

create or replace function public.admin_size_settings_set(p_few_left_at integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_few_left_at is null or p_few_left_at < 0 or p_few_left_at > 100 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.size_settings set few_left_at = p_few_left_at, updated_at = now(), updated_by = auth.uid() where id;
end;
$$;

-- The Sizes tab: every group with its sizes (and the basin's stock per store for loose ones).
create or replace function public.admin_size_groups()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', g.id, 'name', g.name, 'kind', g.kind, 'status', g.status, 'loose_kind', g.loose_kind, 'base_unit', g.base_unit,
             'brand', b.name, 'source_url', g.source_url, 'default_product_id', g.default_product_id, 'leeway', g.leeway,
             'basin_product_id', g.basin_product_id, 'note', g.note, 'created_at', g.created_at, 'decided_at', g.decided_at,
             'decided_by', (select full_name from public.profiles where id = g.decided_by),
             'split_members', cardinality(g.split_members),
             'sizes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'unit_label', p.unit_label,
                                                                   'size_amount', p.size_amount, 'price', p.price, 'mrp', p.mrp, 'is_active', p.is_active,
                                                                   'item_code', p.item_code, 'images', p.images)
                                                order by p.size_sort, p.size_amount, p.unit_label)
                                  from public.products p where p.group_id = g.id and not p.is_basin), '[]'::jsonb),
             'basin', case when g.kind = 'loose' then coalesce((
                        select jsonb_agg(jsonb_build_object('store_id', s.id, 'store', s.name, 'quantity', i.quantity, 'reserved', i.reserved,
                                                            'leeway', public.basin_leeway(s.id, g.id),
                                                            'own_leeway', (select l.leeway from public.basin_store_leeway l where l.store_id = s.id and l.group_id = g.id))
                                         order by s.name)
                          from public.inventory i join public.stores s on s.id = i.store_id
                         where i.product_id = g.basin_product_id), '[]'::jsonb) end)
           order by g.status = 'proposed' desc, g.status = 'split', g.name)
      from public.product_groups g left join public.brands b on b.id = g.brand_id), '[]'::jsonb);
end;
$$;

-- The starting numbers by kind, and the few-left setting.
create or replace function public.admin_size_starting()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'kinds', coalesce((select jsonb_agg(to_jsonb(k) - 'updated_by' order by k.sort_order) from public.loose_kinds k), '[]'::jsonb),
    'few_left_at', (select few_left_at from public.size_settings where id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Product details on the product page (point 79)
-- ---------------------------------------------------------------------------
-- Open without a login, like the catalogue: only what the pack itself says, the store's FSSAI
-- number and, for a loose item, the best-before date of the basin's batch sold first.
create or replace function public.product_details(p_store_id uuid, p_product_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', case when g.kind = 'loose' or p.packed_by = 'we_pack' then 'loose'
                 when coalesce(p.packed_by, case when p.brand_id is not null then 'brand' end) in ('brand', 'supplier') then 'packed' end,
    'packed_by', coalesce(p.packed_by, case when g.kind = 'loose' then 'we_pack' when p.brand_id is not null then 'brand' end),
    'manufacturer', p.manufacturer, 'manufacturer_address', p.manufacturer_address, 'country_of_origin', p.country_of_origin,
    'net_quantity', p.unit_label, 'best_before', p.best_before, 'customer_care', p.customer_care,
    'basin_best_before', case when g.kind = 'loose' then
       (select min(sb.expiry_date) from public.stock_batches sb
         where sb.store_id = p_store_id and sb.product_id = g.basin_product_id and sb.status = 'active' and sb.quantity_left > 0
           and sb.expiry_date is not null and sb.expiry_date >= current_date) end,
    'store_fssai', coalesce(s.fssai_number, public.company_details() ->> 'fssai'))
  from public.products p
  left join public.product_groups g on g.id = p.group_id
  left join public.stores s on s.id = p_store_id
  where p.id = p_product_id and p.is_active and not p.is_basin;
$$;
grant execute on function public.product_details(uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The CSV import takes the product details (as 0012 otherwise)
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
      if nullif(trim(r->>'packed_by'), '') is not null and trim(r->>'packed_by') not in ('brand', 'supplier', 'we_pack') then
        raise exception 'packed_by must be brand, supplier or we_pack';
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

      insert into public.products as p (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, orderable, image_credit, hsn_code,
                                        packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care)
      values (
        v_cat_ids[1], v_brand_id, trim(r->>'name'), trim(r->>'slug'), nullif(trim(r->>'description'), ''), trim(r->>'unit_label'),
        (r->>'mrp')::bigint, (r->>'price')::bigint, coalesce((r->>'tax_rate')::numeric, 0),
        case when nullif(trim(r->>'image_url'), '') is null then '{}'::text[] else array[trim(r->>'image_url')] end,
        coalesce(array(select jsonb_array_elements_text(r->'tags')), '{}'::text[]),
        (r->>'is_veg')::boolean, coalesce((r->>'is_active')::boolean, true), coalesce((r->>'orderable')::boolean, true),
        nullif(trim(r->>'image_credit'), ''), nullif(trim(r->>'hsn_code'), ''),
        nullif(trim(r->>'packed_by'), ''), nullif(trim(r->>'manufacturer'), ''), nullif(trim(r->>'manufacturer_address'), ''),
        nullif(trim(r->>'country_of_origin'), ''), nullif(trim(r->>'best_before'), ''), nullif(trim(r->>'customer_care'), '')
      )
      on conflict (slug) do update set
        category_id = excluded.category_id, brand_id = excluded.brand_id, name = excluded.name, description = excluded.description,
        unit_label = excluded.unit_label, mrp = excluded.mrp, price = excluded.price, tax_rate = excluded.tax_rate,
        images = case when excluded.images = '{}'::text[] then p.images else excluded.images end,
        image_credit = case when excluded.images = '{}'::text[] then p.image_credit else excluded.image_credit end,
        hsn_code = coalesce(excluded.hsn_code, p.hsn_code), tags = excluded.tags, is_veg = excluded.is_veg, is_active = excluded.is_active, orderable = excluded.orderable,
        packed_by = coalesce(excluded.packed_by, p.packed_by), manufacturer = coalesce(excluded.manufacturer, p.manufacturer),
        manufacturer_address = coalesce(excluded.manufacturer_address, p.manufacturer_address),
        country_of_origin = coalesce(excluded.country_of_origin, p.country_of_origin), best_before = coalesce(excluded.best_before, p.best_before),
        customer_care = coalesce(excluded.customer_care, p.customer_care), updated_at = now()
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
-- Who may call what
-- ---------------------------------------------------------------------------
-- Internal: the triggers and the stock functions use them.
revoke execute on function public.loose_size_of(uuid), public.basin_leeway(uuid, uuid), public.basin_free(uuid, uuid)
  from public, anon, authenticated;
-- Admins (each checks the role itself); logged-in users and the service key, never without a login.
revoke execute on function public.admin_sizes_propose(), public.admin_size_make_loose(text, uuid[], text), public.admin_size_group_decide(uuid, text),
  public.admin_size_group_update(uuid, jsonb), public.admin_size_move(uuid, uuid), public.admin_size_add(uuid, text, bigint, bigint),
  public.admin_size_remove(uuid), public.admin_sizes_fill_starting(uuid), public.admin_set_leeway(uuid, uuid, integer),
  public.admin_set_loose_kind(text, text[], integer), public.admin_size_settings_set(integer), public.admin_size_groups(), public.admin_size_starting()
  from public, anon;
grant execute on function public.admin_sizes_propose(), public.admin_size_make_loose(text, uuid[], text), public.admin_size_group_decide(uuid, text),
  public.admin_size_group_update(uuid, jsonb), public.admin_size_move(uuid, uuid), public.admin_size_add(uuid, text, bigint, bigint),
  public.admin_size_remove(uuid), public.admin_sizes_fill_starting(uuid), public.admin_set_leeway(uuid, uuid, integer),
  public.admin_set_loose_kind(text, text[], integer), public.admin_size_settings_set(integer), public.admin_size_groups(), public.admin_size_starting()
  to authenticated, service_role;
