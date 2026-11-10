-- Categories follow each location's inventory (10 Nov 2026).
--
-- 1. Customers (app and website) see a department, category or sub category only when the location
--    offers at least one item in it. An item that is offered but out of stock keeps its category
--    visible (customers see it as out of stock); an item that is not offered is not shown at all.
--    Without a location (before one is chosen): categories offered at any location. The Consoles
--    (p_all) still see every category, so items can be placed in an empty one.
-- 2. Customer lists and search show only offered items (they used to show not-offered ones as out
--    of stock).
-- 3. Admins add RATION categories and sub categories (admin_add_category) and brand-new products
--    for a dark store or godown (admin_add_product) right from the inventory tab; a product must
--    sit on a sub category (a category with no sub categories of its own).

create or replace function public.store_categories(p_store_id uuid default null, p_all boolean default false)
returns table (id uuid, parent_id uuid, name text, slug text, image_url text, sort_order integer, icon text, description text,
               own boolean, hidden boolean, ration_name text)
language sql stable security definer set search_path = public as $$
  with placed as (
    select pc.category_id, p.images[1] as image, coalesce(i.listed, true) and i.quantity - i.reserved > 0 as in_stock,
           sc.sort_order as shelf_order, pc.sort_order as product_order, p.name
      from public.inventory i
      join public.products p on p.id = i.product_id and p.is_active and coalesce(cardinality(p.images), 0) > 0
      join public.product_categories pc on pc.product_id = p.id
      join public.categories sc on sc.id = pc.category_id
     where p_store_id is not null and i.store_id = p_store_id
  ), up as (
    select c.id as shelf, c.id as cat from public.categories c
    union all
    select c.id, c.parent_id from public.categories c where c.parent_id is not null
    union all
    select c.id, pp.parent_id from public.categories c join public.categories pp on pp.id = c.parent_id where pp.parent_id is not null
  ), cover as (
    select distinct on (u.cat) u.cat, pl.image
      from placed pl join up u on u.shelf = pl.category_id
     order by u.cat, pl.in_stock desc, pl.shelf_order, pl.product_order, pl.name
  ), offered as (
    -- Shelves holding at least one offered, active item at this location (or at any, without one).
    select distinct pc.category_id
      from public.inventory i
      join public.products p on p.id = i.product_id and p.is_active and not p.admin_hidden
      join public.product_categories pc on pc.product_id = p.id
     where i.listed and (p_store_id is null or i.store_id = p_store_id)
  ), filled as (
    select distinct u.cat from offered o join up u on u.shelf = o.category_id
  )
  select c.id, c.parent_id, coalesce(nullif(o.name, ''), c.name), c.slug,
         case when p_store_id is null then c.image_url else cv.image end,
         coalesce(o.sort_order, c.sort_order), c.icon, c.description,
         c.owner_store_id is not null, coalesce(o.hidden, false) or not c.is_active, case when c.owner_store_id is null then c.name end
    from public.categories c
    left join public.store_category_overrides o on o.category_id = c.id and o.store_id = p_store_id
    left join cover cv on cv.cat = c.id
   where (c.owner_store_id is null or c.owner_store_id = p_store_id)
     and (p_all and (c.owner_store_id = p_store_id or c.is_active)
          or (c.is_active and not coalesce(o.hidden, false) and c.id in (select f.cat from filled f)))
     and (not p_all or public.can_edit_listing(p_store_id) or c.owner_store_id is null);
$$;

-- Search: only what the location offers.
create or replace function public.search_products(p_store_id uuid, p_query text, p_limit integer default 40)
returns table(id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean, category_id uuid, brand_name text, available integer, orderable boolean, rank real)
language sql stable set search_path = public as $$
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(p_query) as raw)
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         public.available(i) as available,
         p.orderable,
         (r.rank + case when n.hit then 0.8 else 0 end)::real as rank
  from public.products p
  join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
  left join public.brands b on b.id = p.brand_id
  cross join q
  cross join lateral (
    select max((ts_rank(p.search_text, t.tsq) + extensions.similarity(p.name, t.raw)
                + case when b.name ilike t.raw || '%' then 0.3 else 0 end) * t.weight) as rank,
           bool_or(p.search_text @@ t.tsq or p.name operator(extensions.%) t.raw or p.name ilike '%' || t.raw || '%'
                   or b.name ilike '%' || t.raw || '%') as hit
      from terms t
  ) r
  cross join lateral (
    select coalesce(bool_or(pn.name ilike '%' || q.raw || '%'), false) as hit from public.product_names pn where pn.product_id = p.id
  ) n
  where p.is_active and length(q.raw) > 0 and (r.hit or n.hit)
  order by public.available(i) > 0 desc, 14 desc, p.name
  limit p_limit;
$$;

-- An admin adds a RATION category (no parent: a department) from the inventory tab; at most three levels.
create or replace function public.admin_add_category(p_parent_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_depth integer := 1;
  v_up uuid := p_parent_id;
  v_id uuid;
  v_name text := nullif(trim(p_name), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_name is null or length(v_name) > 80 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_parent_id is not null and not exists (select 1 from public.categories where id = p_parent_id and owner_store_id is null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  while v_up is not null loop
    v_depth := v_depth + 1;
    v_up := (select c.parent_id from public.categories c where c.id = v_up);
  end loop;
  if v_depth > 3 then
    raise exception 'TOO_DEEP' using errcode = 'P0001';
  end if;
  -- The same name under the same parent is that category, not a second one.
  select c.id into v_id from public.categories c
   where c.parent_id is not distinct from p_parent_id and c.owner_store_id is null and lower(c.name) = lower(v_name) limit 1;
  if v_id is not null then
    update public.categories set is_active = true where id = v_id;
    return v_id;
  end if;
  insert into public.categories (parent_id, name, slug, sort_order, is_active)
  values (p_parent_id, v_name,
          trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
          coalesce((select max(c.sort_order) + 1 from public.categories c where c.parent_id is not distinct from p_parent_id), 0),
          true)
  returning id into v_id;
  return v_id;
end;
$$;

-- An admin adds a brand-new RATION product from a dark store's or godown's inventory tab: it joins
-- the catalogue on a sub category and is offered at that location (with opening stock, when given,
-- through the stock register).
create or replace function public.admin_add_product(
  p_store_id uuid,
  p_name text,
  p_unit_label text,
  p_category_id uuid,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_quantity integer default 0,
  p_description text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind = 'retailer' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A sub category of RATION's tree: a category below a department, with no categories under it.
  if not exists (select 1 from public.categories c where c.id = p_category_id and c.owner_store_id is null and c.parent_id is not null)
     or exists (select 1 from public.categories c where c.parent_id = p_category_id) then
    raise exception 'NEEDS_SUB_CATEGORY' using errcode = 'P0001';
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
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate)
  values (p_category_id, trim(p_name),
          trim(both '-' from regexp_replace(lower(trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
          nullif(trim(p_description), ''), trim(p_unit_label), p_mrp, p_price, coalesce(p_tax_rate, 0))
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_id, 0)
  on conflict (store_id, product_id) do update set listed = true;
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (new product)');
  end if;
  return v_id;
end;
$$;
revoke execute on function public.admin_add_category(uuid, text) from public, anon;
revoke execute on function public.admin_add_product(uuid, text, text, uuid, bigint, bigint, numeric, integer, text) from public, anon;
grant execute on function public.admin_add_category(uuid, text) to authenticated;
grant execute on function public.admin_add_product(uuid, text, text, uuid, bigint, bigint, numeric, integer, text) to authenticated;
