-- Inventory for every location: dark stores, godowns and B2B shops all start with the RATION
-- catalogue (dark stores and godowns also get every new catalogue product), admins edit any
-- location's listing with the same tools as shops, a location can be cleared, and the spreadsheet
-- import adds products by name (and, for shops, creates their own items on a category and sub
-- category). Products in the inventory with nothing to sell show as out of stock in the apps.

-- Who edits a location's listing: a shop's owner and staff (and admins) for a B2B shop; only admins
-- for dark stores and godowns (store staff never change stock or prices).
create or replace function public.can_edit_listing(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case (select kind from public.stores where id = p_store_id)
           when 'retailer' then public.can_work_store(p_store_id)
           when 'dark_store' then public.is_admin()
           when 'godown' then public.is_admin()
           else false
         end;
$$;

-- 1. The catalogue as every location's starting inventory ---------------------------------------

create or replace function public.stores_fill_catalogue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or old.kind is distinct from new.kind then
    perform public.fill_shop_catalogue(new.id);
  end if;
  return null;
end;
$$;

do $$ begin perform public.fill_shop_catalogue(id) from public.stores; end $$;

-- A new RATION catalogue product goes into every dark store and godown (no stock, so it shows as
-- out of stock until stock arrives). Shops add new products themselves ("Add all RATION products").
create or replace function public.products_fill_locations()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_store_id is null and new.is_active then
    insert into public.inventory (store_id, product_id, quantity, listed)
    select s.id, new.id, 0, true from public.stores s where s.kind in ('dark_store', 'godown')
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger products_fill_locations after insert on public.products
  for each row execute function public.products_fill_locations();

-- 2. Listing tools for any location ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.partner_set_listing(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price bigint DEFAULT NULL::bigint, p_listed boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_current integer;
  v_owner uuid := (select owner_store_id from public.products where id = p_product_id);
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_owner is not null and v_owner <> p_store_id then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override, listed) values (p_store_id, p_product_id, 0, p_price, coalesce(p_listed, true))
  on conflict (store_id, product_id) do update set price_override = excluded.price_override, listed = excluded.listed, updated_at = now();
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  if p_quantity <> v_current then
    perform public.apply_stock_change(p_store_id, p_product_id, p_quantity - v_current, 'count', null, 'Listing update', null, true);
  end if;
end;
$function$;

create or replace function public.partner_bulk_update(p_store_id uuid, p_product_ids uuid[], p_action text, p_value numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_changed integer := 0;
  v_skipped integer := 0;
  v_price bigint;
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_action not in ('offer', 'stop', 'remove', 'price_ration', 'price_off_mrp', 'price_vs_ration', 'stock')
     or (p_action = 'price_off_mrp' and (p_value is null or p_value < 0 or p_value >= 100))
     or (p_action = 'price_vs_ration' and (p_value is null or p_value <= -100 or p_value > 1000))
     or (p_action = 'stock' and (p_value is null or p_value < 0 or p_value <> trunc(p_value))) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(array_length(p_product_ids, 1), 0) > 20000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;

  for v_row in
    select i.product_id, i.quantity, i.reserved, p.mrp, p.price, p.owner_store_id
      from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and i.product_id = any (p_product_ids)
     for update of i
  loop
    if p_action = 'offer' then
      update public.inventory set listed = true where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action = 'stop' then
      update public.inventory set listed = false where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action = 'remove' then
      if v_row.reserved > 0 then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if v_row.quantity > 0 then
        perform public.apply_stock_change(p_store_id, v_row.product_id, -v_row.quantity, 'adjustment', null, 'Removed from the shop', null, true);
      end if;
      delete from public.inventory where store_id = p_store_id and product_id = v_row.product_id;
      if v_row.owner_store_id = p_store_id then
        update public.products set is_active = false where id = v_row.product_id;
      end if;
    elsif p_action = 'price_ration' then
      if v_row.owner_store_id is not null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      update public.inventory set price_override = null where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action in ('price_off_mrp', 'price_vs_ration') then
      if v_row.owner_store_id is not null and p_action = 'price_vs_ration' then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_price := round(case when p_action = 'price_off_mrp' then v_row.mrp * (100 - p_value) else v_row.price * (100 + p_value) end / 10000.0) * 100;
      v_price := least(v_row.mrp, greatest(100, v_price));
      if v_row.owner_store_id = p_store_id then
        update public.products set price = v_price where id = v_row.product_id;
      else
        update public.inventory set price_override = v_price where store_id = p_store_id and product_id = v_row.product_id;
      end if;
    elsif p_action = 'stock' then
      if p_value::integer <> v_row.quantity then
        perform public.apply_stock_change(p_store_id, v_row.product_id, p_value::integer - v_row.quantity, 'count', null, 'Bulk stock update', null, true);
      end if;
    end if;
    v_changed := v_changed + 1;
  end loop;
  return jsonb_build_object('changed', v_changed, 'skipped', v_skipped);
end;
$$;

create or replace function public.partner_fill_catalogue(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.fill_shop_catalogue(p_store_id);
end;
$$;

-- Takes everything off the location's listing (stock written off), except products open orders
-- hold. Returns {changed, skipped} like a bulk remove.
create or replace function public.partner_clear_listing(p_store_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.partner_bulk_update(p_store_id, coalesce((select array_agg(product_id) from public.inventory where store_id = p_store_id), '{}'), 'remove');
end;
$$;

-- 3. Spreadsheet import -------------------------------------------------------------------------

-- Rows: {line, product_id?, name?, unit?, category?, sub_category?, mrp? (paise), price (paise;
-- null = RATION's price), stock (null = unchanged), offered (null = unchanged)}. A product is found
-- by product_id, else by name (and unit when given). At a B2B shop, a name not in the catalogue
-- with mrp, price and sub_category becomes the shop's own item on that sub category. Each row
-- stands alone: a bad row is reported and the rest still apply.
drop function public.partner_import_listing(uuid, jsonb);
create function public.partner_import_listing(p_store_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_row jsonb;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_ids uuid[];
  v_shelves uuid[];
  v_new_id uuid;
  v_price bigint;
  v_mrp bigint;
  v_stock integer;
  v_name text;
  v_unit text;
  v_created boolean;
  v_added integer := 0;
  v_updated integer := 0;
  v_created_items integer := 0;
  v_errors jsonb := '[]';
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    begin
      v_created := false;
      v_price := nullif(v_row->>'price', '')::bigint;
      v_mrp := nullif(v_row->>'mrp', '')::bigint;
      v_stock := nullif(v_row->>'stock', '')::integer;
      v_name := nullif(trim(v_row->>'name'), '');
      v_unit := nullif(trim(v_row->>'unit'), '');
      if v_stock is not null and v_stock < 0 then
        raise exception 'INVALID_QUANTITY';
      end if;

      if nullif(v_row->>'product_id', '') is not null then
        select * into v_product from public.products where id = (v_row->>'product_id')::uuid;
        if not found then
          raise exception 'UNKNOWN_PRODUCT';
        end if;
      elsif v_name is not null then
        select array_agg(p.id) into v_ids from public.products p
         where lower(p.name) = lower(v_name) and (v_unit is null or lower(p.unit_label) = lower(v_unit))
           and ((p.owner_store_id is null and p.is_active) or p.owner_store_id = p_store_id);
        if coalesce(array_length(v_ids, 1), 0) > 1 then
          raise exception 'AMBIGUOUS';
        elsif coalesce(array_length(v_ids, 1), 0) = 1 then
          select * into v_product from public.products where id = v_ids[1];
        elsif v_kind = 'retailer' and v_mrp is not null and v_price is not null and nullif(trim(v_row->>'sub_category'), '') is not null then
          -- the shop's own item, on the named sub category (within the named category when given)
          select array_agg(c.id) into v_shelves from public.store_categories(p_store_id, true) c
           where lower(c.name) = lower(trim(v_row->>'sub_category'))
             and (nullif(trim(v_row->>'category'), '') is null
                  or exists (select 1 from public.store_categories(p_store_id, true) pc where pc.id = c.parent_id and lower(pc.name) = lower(trim(v_row->>'category'))));
          if coalesce(array_length(v_shelves, 1), 0) <> 1 then
            raise exception 'UNKNOWN_CATEGORY';
          end if;
          if v_unit is null then
            raise exception 'UNIT_REQUIRED';
          end if;
          v_new_id := public.partner_add_item(p_store_id, v_name, v_unit, v_shelves[1], v_mrp, v_price, 0, 0);
          select * into v_product from public.products where id = v_new_id;
          v_created := true;
        else
          raise exception 'NOT_IN_CATALOGUE';
        end if;
      else
        raise exception 'UNKNOWN_PRODUCT';
      end if;

      if v_product.owner_store_id is not null and v_product.owner_store_id <> p_store_id then
        raise exception 'UNKNOWN_PRODUCT';
      end if;
      if v_price is not null and (v_price <= 0 or v_price > v_product.mrp) then
        raise exception 'PRICE_ABOVE_MRP';
      end if;
      select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_product.id for update;
      if not found then
        if not v_product.is_active and v_product.owner_store_id is null then
          raise exception 'UNKNOWN_PRODUCT';
        end if;
        insert into public.inventory (store_id, product_id, quantity, listed) values (p_store_id, v_product.id, 0, coalesce((v_row->>'offered')::boolean, true))
        returning * into v_inv;
        v_added := v_added + 1;
      elsif v_created then
        v_created_items := v_created_items + 1;
      else
        v_updated := v_updated + 1;
      end if;
      if v_product.owner_store_id is not null then
        -- the shop's own item: its price is the item's own price, and empty keeps it
        if v_price is not null then
          update public.products set price = v_price where id = v_product.id;
        end if;
        update public.inventory set listed = coalesce((v_row->>'offered')::boolean, listed) where store_id = p_store_id and product_id = v_product.id;
      else
        update public.inventory set price_override = v_price, listed = coalesce((v_row->>'offered')::boolean, listed)
         where store_id = p_store_id and product_id = v_product.id;
      end if;
      if v_stock is not null and v_stock <> v_inv.quantity then
        perform public.apply_stock_change(p_store_id, v_product.id, v_stock - v_inv.quantity, 'count', null, 'Spreadsheet import', null, true);
      end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('line', v_row->'line', 'error', split_part(sqlerrm, ':', 1));
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'created', v_created_items, 'errors', v_errors);
end;
$$;

-- 4. Out of stock instead of hidden --------------------------------------------------------------

-- Search returns everything in the location's inventory; available 0 shows as out of stock.
CREATE OR REPLACE FUNCTION public.search_products(p_store_id uuid, p_query text, p_limit integer DEFAULT 40)
 RETURNS TABLE(id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean, category_id uuid, brand_name text, available integer, orderable boolean, rank real)
 LANGUAGE sql
 STABLE
AS $function$
  with q as (
    select trim(p_query) as raw, websearch_to_tsquery('simple', trim(p_query)) as tsq
  )
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         public.available(i) as available,
         p.orderable,
         (ts_rank(p.search_text, q.tsq) + extensions.similarity(p.name, q.raw)
          + case when b.name ilike q.raw || '%' then 0.3 else 0 end)::real as rank
  from public.products p
  join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
  left join public.brands b on b.id = p.brand_id
  cross join q
  where p.is_active
    and (p.search_text @@ q.tsq or p.name operator(extensions.%) q.raw or p.name ilike '%' || q.raw || '%'
         or b.name ilike '%' || q.raw || '%')
  order by public.available(i) > 0 desc, rank desc, p.name
  limit p_limit;
$function$;

-- 5. A shop's own categories ---------------------------------------------------------------------

-- A B2B shop arranges the category tree for its own customers only: renames, hides or reorders
-- RATION's categories (store_category_overrides) and adds its own (categories.owner_store_id).
-- Everywhere else the RATION tree is unchanged.
alter table public.categories add column owner_store_id uuid references public.stores (id) on delete cascade;
create index categories_owner_idx on public.categories (owner_store_id) where owner_store_id is not null;

create table public.store_category_overrides (
  store_id uuid not null references public.stores (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  name text,
  hidden boolean not null default false,
  sort_order integer,
  updated_at timestamptz not null default now(),
  primary key (store_id, category_id)
);
alter table public.store_category_overrides enable row level security;
create policy "store_category_overrides public read" on public.store_category_overrides for select using (true);

-- The tree a location's customers see: RATION's categories with the shop's names, order and hidden
-- ones left out, plus the shop's own. p_all (the shop's console) also returns hidden ones, marked.
-- Without a location (or at a dark store or godown) it is RATION's tree.
create or replace function public.store_categories(p_store_id uuid default null, p_all boolean default false)
returns table (id uuid, parent_id uuid, name text, slug text, image_url text, sort_order integer, icon text, description text,
               own boolean, hidden boolean, ration_name text)
language sql stable security definer set search_path = public as $$
  select c.id, c.parent_id, coalesce(nullif(o.name, ''), c.name), c.slug, c.image_url, coalesce(o.sort_order, c.sort_order), c.icon, c.description,
         c.owner_store_id is not null, coalesce(o.hidden, false) or not c.is_active, case when c.owner_store_id is null then c.name end
    from public.categories c
    left join public.store_category_overrides o on o.category_id = c.id and o.store_id = p_store_id
   where (c.owner_store_id is null or c.owner_store_id = p_store_id)
     and (p_all and (c.owner_store_id = p_store_id or c.is_active)
          or (c.is_active and not coalesce(o.hidden, false)))
     and (not p_all or public.can_edit_listing(p_store_id) or c.owner_store_id is null);
$$;

-- Rename (empty name = RATION's name), hide or show, and reorder a category in the shop's tree.
create or replace function public.partner_set_category(p_store_id uuid, p_category_id uuid, p_name text default null, p_hidden boolean default false, p_sort_order integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_cat public.categories%rowtype;
begin
  select * into v_cat from public.categories where id = p_category_id;
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_edit_listing(p_store_id)
     or not found or (v_cat.owner_store_id is not null and v_cat.owner_store_id <> p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_cat.owner_store_id = p_store_id then
    if nullif(trim(p_name), '') is null then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    update public.categories set name = trim(p_name), is_active = not coalesce(p_hidden, false), sort_order = coalesce(p_sort_order, sort_order) where id = p_category_id;
  else
    insert into public.store_category_overrides (store_id, category_id, name, hidden, sort_order)
    values (p_store_id, p_category_id, nullif(trim(p_name), ''), coalesce(p_hidden, false), p_sort_order)
    on conflict (store_id, category_id) do update set name = excluded.name, hidden = excluded.hidden, sort_order = excluded.sort_order, updated_at = now();
    delete from public.store_category_overrides
     where store_id = p_store_id and category_id = p_category_id and name is null and not hidden and sort_order is null;
  end if;
end;
$$;

-- The shop's own category: a department (no parent), or under any category in its tree, at most
-- three levels deep.
create or replace function public.partner_add_category(p_store_id uuid, p_parent_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_depth integer := 1;
  v_up uuid := p_parent_id;
  v_id uuid;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind <> 'retailer' or not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_parent_id is not null and not exists (select 1 from public.categories where id = p_parent_id and (owner_store_id is null or owner_store_id = p_store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  while v_up is not null loop
    v_depth := v_depth + 1;
    v_up := (select c.parent_id from public.categories c where c.id = v_up);
  end loop;
  if v_depth > 3 then
    raise exception 'TOO_DEEP' using errcode = 'P0001';
  end if;
  insert into public.categories (parent_id, name, slug, sort_order, owner_store_id)
  values (p_parent_id, trim(p_name),
          trim(both '-' from regexp_replace(lower(v_store.code || '-' || trim(p_name)), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
          coalesce((select max(c.sort_order) + 1 from public.categories c where c.parent_id is not distinct from p_parent_id), 0),
          p_store_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Deletes the shop's own category once nothing is on it.
create or replace function public.partner_delete_category(p_store_id uuid, p_category_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_edit_listing(p_store_id)
     or not exists (select 1 from public.categories where id = p_category_id and owner_store_id = p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.categories where parent_id = p_category_id)
     or exists (select 1 from public.products where category_id = p_category_id and is_active)
     or exists (select 1 from public.product_categories pc join public.products p on p.id = pc.product_id where pc.category_id = p_category_id and p.is_active) then
    raise exception 'NOT_EMPTY' using errcode = 'P0001';
  end if;
  delete from public.product_categories where category_id = p_category_id;
  update public.products set category_id = (select parent_id from public.categories where id = p_category_id)
   where category_id = p_category_id and (select parent_id from public.categories where id = p_category_id) is not null;
  delete from public.categories where id = p_category_id;
end;
$$;

-- A shop's item goes on a category of its tree: RATION's or its own (not another shop's).
CREATE OR REPLACE FUNCTION public.partner_add_item(p_store_id uuid, p_name text, p_unit_label text, p_category_id uuid, p_mrp bigint, p_price bigint, p_tax_rate numeric DEFAULT 0, p_quantity integer DEFAULT 0, p_description text DEFAULT NULL::text, p_hsn_code text DEFAULT NULL::text, p_is_veg boolean DEFAULT NULL::boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_store public.stores%rowtype;
  v_id uuid;
  v_base text;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind <> 'retailer' or not (public.is_store_member(p_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null
     or not exists (select 1 from public.categories where id = p_category_id and (owner_store_id is null or owner_store_id = p_store_id)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 12, 18, 28) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  v_base := trim(both '-' from regexp_replace(lower(v_store.code || '-' || trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g'));
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate, hsn_code, is_veg, owner_store_id)
  values (p_category_id, trim(p_name), v_base || '-' || substr(md5(random()::text), 1, 6), nullif(trim(p_description), ''), trim(p_unit_label),
          p_mrp, p_price, coalesce(p_tax_rate, 0), nullif(trim(p_hsn_code), ''), p_is_veg, p_store_id)
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_id, 0);
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (shop item)');
  end if;
  return v_id;
end;
$function$;

-- The shop moves its own item to another category of its tree.
create or replace function public.partner_move_item(p_product_id uuid, p_category_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid := (select owner_store_id from public.products where id = p_product_id);
begin
  if v_owner is null or not public.can_edit_listing(v_owner)
     or not exists (select 1 from public.categories where id = p_category_id and (owner_store_id is null or owner_store_id = v_owner)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.products set category_id = p_category_id where id = p_product_id;
  delete from public.product_categories where product_id = p_product_id;
  insert into public.product_categories (product_id, category_id) values (p_product_id, p_category_id);
end;
$$;
