-- Explore from the default list, before a location is set (decided 25 Nov 2026).
--
-- With no delivery location yet, the customer app and the website open straight on the shop and
-- show the section's ACTIVE default list (0043, 0069): 10-minute from the dark stores' list, 2-day
-- from the godowns' list, with each product's list price (the list's price, or RATION's price; a
-- list price above the MRP falls back to RATION's price as active_default_list does). The home
-- shelves, categories, search, product pages and sizes read it through the functions below, which
-- mirror the store ones (store_categories, browse_products, search_products, similar_products) so
-- the apps' catalogue screens work the same with "no store".
--
-- Visitors read only the active lists' offered products and their prices: never a backup list,
-- never the list rows themselves (default_list_items stays admins-only), and no stock (without a
-- store there is none: everything on the list can be added to the cart; the cart moves to the
-- nearest store once the customer sets a location, and marks what that store has not got).
-- B2B never shows a default list: the 'retailer' list is refused (BAD_REQUEST).

-- 1. Helpers (not callable by customers) ----------------------------------------------------------

-- The list sections customers may browse; anything else (the B2B list) is refused.
create or replace function public.default_list_browsable(p_section text)
returns void language plpgsql stable set search_path = public as $$
begin
  if p_section is null or p_section not in ('dark_store', 'godown') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.default_list_browsable(text) from public, anon, authenticated;

-- What customers see of a section's active list: the offered products that are sold (no basins),
-- each at its list price.
create or replace function public.default_list_offer(p_section text)
returns table (product_id uuid, price bigint)
language sql stable set search_path = public as $$
  select l.product_id, coalesce(l.price_override, p.price)
    from public.active_default_list(p_section) l
    join public.products p on p.id = l.product_id and not p.is_basin
   where l.listed and p_section in ('dark_store', 'godown');
$$;
revoke execute on function public.default_list_offer(text) from public, anon, authenticated;

-- 2. What the catalogue screens call without a store ----------------------------------------------

-- The category tree (as store_categories): RATION's categories holding at least one product of the
-- list, each with a cover photo from the list's products.
create or replace function public.default_list_categories(p_section text)
returns table (id uuid, parent_id uuid, name text, slug text, image_url text, sort_order integer, icon text, description text,
               own boolean, hidden boolean, ration_name text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.default_list_browsable(p_section);
  return query
  with placed as (
    select pc.category_id, p.images[1] as image, p.orderable as sellable,
           sc.sort_order as shelf_order, pc.sort_order as product_order, p.name as product_name
      from public.default_list_offer(p_section) l
      join public.products p on p.id = l.product_id
      join public.product_categories pc on pc.product_id = p.id
      join public.categories sc on sc.id = pc.category_id
  ), up as (
    select c.id as shelf, c.id as cat from public.categories c
    union all
    select c.id, c.parent_id from public.categories c where c.parent_id is not null
    union all
    select c.id, pp.parent_id from public.categories c join public.categories pp on pp.id = c.parent_id where pp.parent_id is not null
  ), cover as (
    select distinct on (u.cat) u.cat, pl.image
      from placed pl join up u on u.shelf = pl.category_id
     where pl.image is not null
     order by u.cat, pl.sellable desc, pl.shelf_order, pl.product_order, pl.product_name
  ), filled as (
    select distinct u.cat from placed pl join up u on u.shelf = pl.category_id
  )
  select c.id, c.parent_id, c.name, c.slug, coalesce(cv.image, c.image_url), c.sort_order, c.icon, c.description,
         false, false, c.name
    from public.categories c
    left join cover cv on cv.cat = c.id
   where c.owner_store_id is null and c.is_active and c.id in (select f.cat from filled f);
end;
$$;

-- A page of a category (or the whole list) as browse_products returns it: ids in order, the total,
-- the brands on offer and whether veg marks exist. Orderable products first ("Coming soon" ones
-- after), one card per product with sizes (its default size when on the list); popular = units sold
-- in 30 days at the section's stores.
create or replace function public.default_list_browse(
  p_section text, p_category_ids uuid[] default null, p_sort text default 'shelf', p_veg boolean default null,
  p_brand text default null, p_offset integer default 0, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_result jsonb;
begin
  perform public.default_list_browsable(p_section);
  if coalesce(p_sort, 'shelf') not in ('shelf', 'price_asc', 'price_desc', 'popular') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  with offered as (
    select p.id, p.name, p.is_veg, b.name as brand, l.price, p.orderable as in_stock,
           case when g.status = 'ok' then g.id end as group_id,
           case when g.status = 'ok' then g.default_product_id end as default_id,
           (select min(pc.sort_order) from public.product_categories pc
             where pc.product_id = p.id and (p_category_ids is null or pc.category_id = any (p_category_ids))) as shelf_order
      from public.default_list_offer(p_section) l
      join public.products p on p.id = l.product_id
      left join public.brands b on b.id = p.brand_id
      left join public.product_groups g on g.id = p.group_id
  ),
  shelved as (
    select * from offered where p_category_ids is null or shelf_order is not null
  ),
  cards as (
    select distinct on (coalesce(s.group_id, s.id)) s.*,
           bool_or(s.in_stock) over w as any_in_stock,
           coalesce(min(s.price) filter (where s.in_stock) over w, min(s.price) over w) as card_price,
           min(s.shelf_order) over w as card_order,
           array_agg(s.id) over w as members
      from shelved s
    window w as (partition by coalesce(s.group_id, s.id))
     order by coalesce(s.group_id, s.id), (s.id = s.default_id) desc, s.in_stock desc, s.shelf_order nulls last, s.name
  ),
  filtered as (
    select c.* from cards c
     where (p_veg is null or c.is_veg = p_veg)
       and (nullif(trim(p_brand), '') is null or c.brand = trim(p_brand))
  ),
  sold as (
    select oi.product_id, sum(oi.quantity) as units
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      join public.stores st on st.id = o.store_id and st.kind = p_section
     where p_sort = 'popular' and o.status <> 'cancelled' and o.created_at >= now() - interval '30 days'
     group by oi.product_id
  ),
  ranked as (
    select f.id, f.any_in_stock, f.card_price, f.card_order, f.name,
           coalesce((select sum(s.units) from sold s where s.product_id = any (f.members)), 0) as units
      from filtered f
  ),
  ordered as (
    select r.id, row_number() over (order by r.any_in_stock desc,
             case when p_sort = 'price_asc' then r.card_price end asc nulls last,
             case when p_sort = 'price_desc' then r.card_price end desc nulls last,
             case when p_sort = 'popular' then r.units end desc nulls last,
             r.card_order nulls last, r.name, r.id) as n
      from ranked r
  )
  select jsonb_build_object(
    'ids', coalesce((select jsonb_agg(o.id order by o.n) from ordered o where o.n > v_offset and o.n <= v_offset + v_limit), '[]'::jsonb),
    'total', (select count(*) from ordered),
    'brands', coalesce((select jsonb_agg(jsonb_build_object('name', x.brand, 'count', x.n) order by x.n desc, x.brand)
                          from (select c.brand, count(*) as n from cards c where c.brand is not null and (p_veg is null or c.is_veg = p_veg)
                                 group by c.brand order by count(*) desc, c.brand limit 30) x), '[]'::jsonb),
    'has_veg', exists (select 1 from cards c where c.is_veg is not null)
  ) into v_result;
  return v_result;
end;
$$;

-- Search (as search_products, without stock): the list's products matching the words, by English,
-- local names and the search words; orderable ones first.
create or replace function public.default_list_search(p_section text, p_query text, p_limit integer default 40)
returns table (id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean,
               category_id uuid, brand_name text, orderable boolean, rank real)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.default_list_browsable(p_section);
  return query
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(coalesce(p_query, '')) as raw),
  found as (
    select p.id as pid, p.slug as pslug, p.name as pname, p.description as pdesc, p.unit_label as punit, p.mrp as pmrp,
           l.price as pprice, p.images as pimages, p.is_veg as pveg, p.category_id as pcat, b.name as pbrand, p.orderable as porderable,
           (r.score + case when n.hit then 0.8 else 0 end)::real as prank
      from public.default_list_offer(p_section) l
      join public.products p on p.id = l.product_id
      left join public.brands b on b.id = p.brand_id
      cross join q
      cross join lateral (
        select max((ts_rank(p.search_text, t.tsq) + extensions.similarity(p.name, t.raw)
                    + case when b.name ilike t.raw || '%' then 0.3 else 0 end) * t.weight) as score,
               bool_or(p.search_text @@ t.tsq or p.name operator(extensions.%) t.raw or p.name ilike '%' || t.raw || '%'
                       or b.name ilike '%' || t.raw || '%') as hit
          from terms t
      ) r
      cross join lateral (
        select coalesce(bool_or(pn.name ilike '%' || q.raw || '%'), false) as hit from public.product_names pn where pn.product_id = p.id
      ) n
     where length(q.raw) > 0 and (r.hit or n.hit)
  )
  select f.pid, f.pslug, f.pname, f.pdesc, f.punit, f.pmrp, f.pprice, f.pimages, f.pveg, f.pcat, f.pbrand, f.porderable, f.prank
    from found f
   order by f.porderable desc, f.prank desc, f.pname
   limit greatest(1, least(coalesce(p_limit, 40), 100));
end;
$$;

-- "Similar items" (as similar_products): on the list, the same shelf and size, not the product
-- itself or its other sizes.
create or replace function public.default_list_similar(p_section text, p_product_id uuid, p_limit integer default 12)
returns setof uuid language plpgsql stable security definer set search_path = public as $$
begin
  perform public.default_list_browsable(p_section);
  return query
  select p.id
    from public.products me
    join public.products p on p.category_id = me.category_id and p.id <> me.id
                          and (me.group_id is null or p.group_id is distinct from me.group_id)
                          and public.size_key(p.unit_label) = public.size_key(me.unit_label)
    join public.default_list_offer(p_section) l on l.product_id = p.id
   where me.id = p_product_id
   order by p.orderable desc, abs(l.price - me.price), p.name
   limit greatest(1, least(coalesce(p_limit, 12), 40));
end;
$$;

-- The list price of the given products that are on the list (the others are left out): product
-- cards, pages, sizes and a cart refreshed before a location is set.
create or replace function public.default_list_prices(p_section text, p_product_ids uuid[])
returns table (product_id uuid, price bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.default_list_browsable(p_section);
  if coalesce(cardinality(p_product_ids), 0) > 1000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return query
  select l.product_id, l.price from public.default_list_offer(p_section) l where l.product_id = any (coalesce(p_product_ids, '{}'));
end;
$$;

-- Open without a login, like the store catalogue (supabase/tests/no-login.sql lists them).
revoke execute on function public.default_list_categories(text), public.default_list_browse(text, uuid[], text, boolean, text, integer, integer),
  public.default_list_search(text, text, integer), public.default_list_similar(text, uuid, integer), public.default_list_prices(text, uuid[]) from public;
grant execute on function public.default_list_categories(text), public.default_list_browse(text, uuid[], text, boolean, text, integer, integer),
  public.default_list_search(text, text, integer), public.default_list_similar(text, uuid, integer), public.default_list_prices(text, uuid[])
  to anon, authenticated, service_role;
