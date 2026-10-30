-- Category and subcategory covers from what the location actually sells: the photo of one of its
-- own products on that shelf (or, for a category or department, on any shelf under it), in-stock
-- listed products first, in the catalogue's shelf order. A category where the location has no
-- product with a photo shows its icon instead of a photo of something it does not sell. Without
-- a location (nothing chosen yet), the catalogue's own cover as before.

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
          or (c.is_active and not coalesce(o.hidden, false)))
     and (not p_all or public.can_edit_listing(p_store_id) or c.owner_store_id is null);
$$;
