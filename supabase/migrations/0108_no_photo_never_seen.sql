-- No photo, never seen (the owner's golden rule, decided 26 Nov 2026; the visibility build).
--
-- 1. A product without a photo is not shown to customers anywhere: the website, both apps, every
--    section, search, categories, product pages, store shelves, B2B shops, explore without a
--    location (the default lists), the recommendations and the assistant's product lookups. The rule
--    is core.has_photo (0103: at least one non-empty image path), applied where customers read the
--    catalogue:
--      public.store_stock (view)    what customers see of a location's inventory (0087, 0099): the
--                                   apps' product cards, pages, sizes, shelves and the cart's refresh
--                                   read it, and search_products reads it, so search,
--                                   match_shopping_list (written lists), ai_store_candidates and
--                                   ai_catalog_candidates (the assistant) follow it;
--      public.default_list_offer    what customers see of a section's active default list (0098), so
--                                   default_list_browse, _search, _similar, _prices and _categories
--                                   (explore without a location) follow it;
--      and the customer functions that read a location's inventory with their owner's rights:
--      browse_products, similar_products (now through store_stock, so customers get its rows: as an
--      invoker function it read inventory, which only a store's people may read), store_categories (a
--      shelf with only products without a photo is not shown), assistant_related, basket_suggestions,
--      ration_plan_suggest, ai_lens_candidates and customer_buy_again ("Buy again" leaves them out).
--    A product already in a cart is marked there, not removed: the cart's refresh (catalog.byIds)
--    no longer finds it, so the line reads "Not available at your store" and checkout waits until
--    it is taken out (explore.ts linesAt, both apps). Order history, bills and help keep showing
--    what was ordered. The store's people, the Console and the B2B shop's own tools see everything.
-- 2. The old catalogue's products without a photo are parked on every section's backup list as one
--    batch, "Batch N · no photo · <date>": default_list_park_catalogue_without_photos(), run at the
--    end of this migration (so the test system's update and production's update both run it) and
--    again whenever an admin or the service key calls it (idempotent: nothing left to park, no new
--    batch). Stores following an active list stop offering what leaves it (0069), their stock stays.
-- Every function below starts from its latest definition (named above each); only the photo rule is new.

-- 1. The rule in the catalogue -------------------------------------------------------------------

-- public.store_stock: latest was 0099_b2b_gstin_gate.sql. The photo test is written out here rather
-- than calling core.has_photo: a view's functions run with the reader's rights, and core is not for
-- visitors.
create or replace view public.store_stock with (security_barrier) as
  select i.store_id, i.product_id, i.price_override, i.listed, least(public.available(i), 50) as available
    from public.inventory i
   where ((select public.b2b_access())
          or i.store_id not in (select s.id from public.stores s where s.kind = 'retailer' and not public.can_see_store(s.id)))
     and exists (select 1 from public.products p cross join lateral unnest(p.images) x
                  where p.id = i.product_id and nullif(trim(x), '') is not null);
comment on view public.store_stock is 'What customers see of a location''s inventory: price, listed, and stock to sell up to 50 (inventory itself is for the store''s people); B2B shops only with a login and a GSTIN (0099); products with a photo only (0108).';

-- public.default_list_offer: latest was 0098_explore_default_list.sql.
create or replace function public.default_list_offer(p_section text)
returns table (product_id uuid, price bigint)
language sql stable set search_path = public as $$
  select l.product_id, coalesce(l.price_override, p.price)
    from public.active_default_list(p_section) l
    join public.products p on p.id = l.product_id and not p.is_basin and core.has_photo(p.images)
   where l.listed and p_section in ('dark_store', 'godown');
$$;
revoke execute on function public.default_list_offer(text) from public, anon, authenticated;

-- public.similar_products: latest was 0084_browsing_and_ratings.sql. Reads store_stock (its rows
-- for customers, the photo rule with them) instead of the inventory.
create or replace function public.similar_products(p_store_id uuid, p_product_id uuid, p_limit integer default 12)
returns setof uuid language sql stable set search_path = public as $$
  select p.id
    from public.products me
    join public.products p on p.category_id = me.category_id and p.id <> me.id
                          and (me.group_id is null or p.group_id is distinct from me.group_id)
                          and public.size_key(p.unit_label) = public.size_key(me.unit_label)
    join public.store_stock i on i.product_id = p.id and i.store_id = p_store_id and i.listed
   where me.id = p_product_id and p.is_active and not p.is_basin
   order by i.available > 0 and p.orderable desc, abs(coalesce(i.price_override, p.price) - me.price), p.name
   limit greatest(1, least(coalesce(p_limit, 12), 40));
$$;

-- public.customer_buy_again: latest was 0083_explore_messages.sql. Only products with a photo now.
create or replace function public.customer_buy_again(p_limit integer default 200)
returns table (product_id uuid, name text, unit_label text, image_url text, times_ordered integer, last_ordered_at timestamptz, last_quantity integer)
language sql
stable
security definer
set search_path = public
as $$
  with lines as (
    select i.product_id, o.id as order_id, o.created_at, i.quantity, i.name, i.unit_label, i.image_url
      from public.orders o
      join public.order_items i on i.order_id = o.id
      join public.products p on p.id = i.product_id and core.has_photo(p.images)
     where o.user_id = auth.uid()
       and o.status not in ('pending_payment', 'cancelled')
       and i.quantity > 0
  ), latest as (
    select distinct on (l.product_id) l.product_id, l.created_at, l.quantity, l.name, l.unit_label, l.image_url
      from lines l
     order by l.product_id, l.created_at desc
  )
  select l.product_id, l.name, l.unit_label, l.image_url, count(distinct x.order_id)::integer, l.created_at, l.quantity
    from latest l
    join lines x on x.product_id = l.product_id
   group by l.product_id, l.name, l.unit_label, l.image_url, l.created_at, l.quantity
   order by l.created_at desc, count(distinct x.order_id) desc
   limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;

-- public.browse_products: latest was 0099_b2b_gstin_gate.sql.
create or replace function public.browse_products(
  p_store_id uuid, p_category_ids uuid[] default null, p_sort text default 'shelf', p_veg boolean default null,
  p_brand text default null, p_offset integer default 0, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_result jsonb;
begin
  if p_store_id is null or coalesce(p_sort, 'shelf') not in ('shelf', 'price_asc', 'price_desc', 'popular') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return jsonb_build_object('ids', '[]'::jsonb, 'total', 0, 'brands', '[]'::jsonb, 'has_veg', false);
  end if;
  with offered as (
    select p.id, p.name, p.is_veg, b.name as brand, coalesce(i.price_override, p.price) as price,
           public.available(i) > 0 and p.orderable as in_stock,
           case when g.status = 'ok' then g.id end as group_id,
           case when g.status = 'ok' then g.default_product_id end as default_id,
           (select min(pc.sort_order) from public.product_categories pc
             where pc.product_id = p.id and (p_category_ids is null or pc.category_id = any (p_category_ids))) as shelf_order
      from public.products p
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
      left join public.brands b on b.id = p.brand_id
      left join public.product_groups g on g.id = p.group_id
     where p.is_active and not p.is_basin and core.has_photo(p.images)
  ),
  shelved as (
    select * from offered where p_category_ids is null or shelf_order is not null
  ),
  -- One card per product with sizes: the default size when it is here, else its first on the shelf.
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
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where p_sort = 'popular' and o.store_id = p_store_id and o.status <> 'cancelled' and o.created_at >= now() - interval '30 days'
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

-- public.assistant_related: latest was 0099_b2b_gstin_gate.sql.
create or replace function public.assistant_related(p_store_id uuid, p_product_ids uuid[], p_limit integer default 3)
returns table (product_id uuid, for_product_id uuid, kind text, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_product_ids[1:10], '{}');
begin
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return;
  end if;
  return query
  with sellable as (
    select i.product_id from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and not (i.product_id = any (v_ids))
  ),
  mine as (
    select c.suggest_id as pid, c.product_id as for_id, 'mine'::text as kind, 'You asked to see this with ' || p.name as reason, 3.0::numeric as score
      from public.customer_pairings c join public.products p on p.id = c.product_id
     where v_uid is not null and c.user_id = v_uid and c.product_id = any (v_ids)
  ),
  goes_with as (
    select l.related_id, l.product_id, 'goes_with'::text, 'Goes with ' || p.name, 2.0::numeric
      from public.product_links l join public.products p on p.id = l.product_id
     where l.kind = 'complement' and l.product_id = any (v_ids)
  ),
  base as (
    select o.id, oi.product_id from public.real_delivered_orders(now() - interval '90 days') o join public.order_items oi on oi.order_id = o.id
  ),
  together as (
    select b2.product_id, b1.product_id, 'together'::text, 'Often bought with ' || max(p.name),
           (count(distinct b1.id)::numeric / 1000)
      from base b1 join base b2 on b2.id = b1.id and b2.product_id <> b1.product_id
      join public.products p on p.id = b1.product_id
     where b1.product_id = any (v_ids)
     group by b2.product_id, b1.product_id having count(distinct b1.id) >= 3
  )
  select x.pid, x.for_id, x.kind, x.reason
    from (select distinct on (u.pid) u.*
            from (select * from mine union all select * from goes_with union all select * from together) u
            join sellable s on s.product_id = u.pid
           order by u.pid, u.score desc) x
   order by x.score desc, x.reason
   limit greatest(1, least(coalesce(p_limit, 3), 10));
end;
$$;

-- public.basket_suggestions: latest was 0099_b2b_gstin_gate.sql.
create or replace function public.basket_suggestions(p_store_id uuid, p_product_ids uuid[], p_limit integer default 8)
returns table (product_id uuid, kind text, reason text) language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_personal boolean := v_uid is not null and coalesce((select personal_suggestions from public.customer_preferences where user_id = v_uid), true);
  v_cart uuid[] := coalesce(p_product_ids, '{}');
begin
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return;
  end if;
  return query
  with sellable as (
    select i.product_id from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and not (i.product_id = any (v_cart))
  ),
  -- The customer's usual items: bought in 2 or more orders in 120 days; due when it has been about as
  -- long as their usual gap since they last bought it.
  mine as (
    select oi.product_id, count(distinct o.id) as times, max(o.delivered_at) as last_at,
           extract(epoch from max(o.delivered_at) - min(o.delivered_at)) / 86400 / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.real_delivered_orders(now() - interval '120 days') o join public.order_items oi on oi.order_id = o.id
     where v_personal and o.user_id = v_uid
     group by oi.product_id having count(distinct o.id) >= 2
  ),
  usual as (
    select m.product_id, 'usual'::text as kind,
           case when m.gap_days is not null and m.gap_days >= 1
                then 'You buy this about every ' || round(m.gap_days) || ' days; last time ' || greatest(0, core.ist_today() - (m.last_at at time zone 'Asia/Kolkata')::date) || ' days ago'
                else 'You often buy this' end as reason,
           (2.0 + m.times)::numeric as score
      from mine m join sellable s on s.product_id = m.product_id
     where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8)
  ),
  -- Often bought together (last 90 days, at least 3 orders) with something in the cart.
  base as (
    select o.id, oi.product_id from public.real_delivered_orders(now() - interval '90 days') o join public.order_items oi on oi.order_id = o.id
  ),
  together as (
    select b2.product_id, 'together'::text as kind, 'Often bought with ' || max(p.name) as reason,
           (count(distinct b1.id)::numeric / greatest(1, (select count(distinct x.id) from base x where x.product_id = any (v_cart)))) as score
      from base b1 join base b2 on b2.id = b1.id and b2.product_id <> b1.product_id
      join public.products p on p.id = b1.product_id
      join sellable s on s.product_id = b2.product_id
     where b1.product_id = any (v_cart)
     group by b2.product_id having count(distinct b1.id) >= 3
  )
  select x.product_id, x.kind, x.reason
    from (select distinct on (u.product_id) u.* from (select * from usual union all select * from together) u order by u.product_id, u.score desc) x
   order by (x.kind = 'usual') desc, x.score desc
   limit least(coalesce(p_limit, 8), 20);
end;
$$;

-- public.ration_plan_suggest: latest was 0099_b2b_gstin_gate.sql (both candidate queries).
create or replace function public.ration_plan_suggest(p_store_id uuid, p_budget bigint, p_people integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_left bigint := greatest(coalesce(p_budget, 0), 0);
  v_people integer := least(greatest(coalesce(p_people, 1), 1), 20);
  v_items jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  st record;
  c record;
  u record;
  v_packs integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return jsonb_build_object('items', '[]'::jsonb, 'left_out', '[]'::jsonb, 'total', 0, 'budget', greatest(coalesce(p_budget, 0), 0));
  end if;
  for st in select * from public.ration_staples where active order by priority, label loop
    -- Candidates in the staple's category (or its shelves), in stock here: the customer's usual first, then value.
    select x.* into c from (
      select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price, ua.amount,
             (select count(*) from public.real_delivered_orders(now() - interval '180 days') o join public.order_items oi on oi.order_id = o.id
               where o.user_id = v_uid and oi.product_id = p.id) as mine
        from public.products p
        join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
        cross join lateral public.unit_amount(p.unit_label) ua
       where p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
         and exists (select 1 from public.categories cat
                      where cat.slug = st.category_slug
                        and (p.category_id = cat.id or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = cat.id)))
         and (st.name_like is null or p.name ilike '%' || st.name_like || '%')
    ) x
    order by (x.mine > 0) desc, x.mine desc, x.price::numeric / x.amount, x.price
    limit 1;
    if not found then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Not in stock here'));
      continue;
    end if;
    v_packs := greatest(1, ceil(st.per_person_month * v_people / c.amount)::int);
    if c.price * v_packs > v_left then
      v_packs := (v_left / c.price)::int;
    end if;
    if v_packs < 1 then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Over the budget'));
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', c.id, 'name', c.name, 'unit', c.unit_label, 'price', c.price, 'quantity', v_packs,
                 'reason', st.label || ' for ' || v_people || case when v_people = 1 then ' person' else ' people' end
                           || case when c.mine > 0 then ' · the one you usually buy' else ' · best value' end));
    v_used := v_used || c.id;
    v_left := v_left - c.price * v_packs;
  end loop;
  -- Other things the customer buys every month.
  for u in
    select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price,
           ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata'))))::int as per_month,
           count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) as months
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where o.user_id = v_uid and p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and not (p.id = any (v_used))
     group by p.id, p.name, p.unit_label, i.price_override, p.price
    having count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) >= 2
     order by months desc, sum(oi.quantity) desc
     limit 20
  loop
    continue when u.price * u.per_month > v_left;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', u.id, 'name', u.name, 'unit', u.unit_label, 'price', u.price, 'quantity', least(u.per_month, 20),
                 'reason', 'You buy this most months'));
    v_left := v_left - u.price * least(u.per_month, 20);
  end loop;
  return jsonb_build_object('items', v_items, 'left_out', v_out, 'total', greatest(coalesce(p_budget, 0), 0) - v_left, 'budget', greatest(coalesce(p_budget, 0), 0));
end;
$$;

-- public.store_categories: latest was 0099_b2b_gstin_gate.sql (the shelves filled and their cover photos).
create or replace function public.store_categories(p_store_id uuid default null, p_all boolean default false)
returns table (id uuid, parent_id uuid, name text, slug text, image_url text, sort_order integer, icon text, description text,
               own boolean, hidden boolean, ration_name text)
language sql stable security definer set search_path = public as $$
  with placed as (
    select pc.category_id, p.images[1] as image, coalesce(i.listed, true) and i.quantity - i.reserved > 0 as in_stock,
           sc.sort_order as shelf_order, pc.sort_order as product_order, p.name
      from public.inventory i
      join public.products p on p.id = i.product_id and p.is_active and core.has_photo(p.images)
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
      join public.products p on p.id = i.product_id and p.is_active and not p.admin_hidden and core.has_photo(p.images)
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
     and (not p_all or public.can_edit_listing(p_store_id) or c.owner_store_id is null)
     -- A B2B shop's shelves only after login and a GSTIN (0099).
     and (p_store_id is null or (select public.can_see_store(p_store_id)));
$$;

-- public.ai_lens_candidates: latest was 0099_b2b_gstin_gate.sql.
create or replace function public.ai_lens_candidates(p_store_id uuid, p_vector real[], p_model text, p_limit integer default 24)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 24), 60));
  v_norm double precision;
  v_unit real[];
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null or p_vector is null or array_ndims(p_vector) <> 1 or cardinality(p_vector) not between 16 and 2048
     or coalesce(trim(p_model), '') = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_norm := (select sqrt(sum(x::float8 * x)) from unnest(p_vector) x);
  if v_norm is null or v_norm = 0 or v_norm = 'NaN'::float8 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return '[]'::jsonb;
  end if;
  -- Saved fingerprints are at length 1 (lens_save_fingerprint), so with the photo's at length 1 too
  -- the cosine similarity is the dot product: a third of the work over the whole catalogue.
  v_unit := (select array_agg((x / v_norm)::real order by n) from unnest(p_vector) with ordinality t(x, n));
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'product_id', c.id, 'slug', c.slug, 'name', c.name, 'brand', c.brand, 'unit', c.unit_label,
             'price', c.price, 'mrp', c.mrp, 'available', c.available > 0, 'image', c.images[1],
             'similarity', round(c.similarity::numeric, 4)) order by c.similarity desc, c.name), '[]'::jsonb)
      from (select p.id, p.slug, p.name, b.name as brand, p.unit_label, p.mrp, coalesce(i.price_override, p.price) as price,
                   p.images, public.available(i) as available, best.similarity
              from public.products p
              join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
              left join public.brands b on b.id = p.brand_id
              cross join lateral (select max((select sum(x::float8 * y) from unnest(f.embedding, v_unit) t(x, y))) as similarity
                                    from public.product_photo_fingerprints f
                                   where f.product_id = p.id and f.model = p_model
                                     and cardinality(f.embedding) = cardinality(v_unit)) best
             where p.is_active and p.orderable and core.has_photo(p.images) and best.similarity is not null
             order by best.similarity desc, p.name
             limit v_limit) c);
end;
$$;

-- 2. The old catalogue parked ------------------------------------------------------------------

-- Every RATION product without a photo goes onto each section's backup list (dark stores, godowns,
-- B2B) in one new batch per section, "Batch N · no photo · <date>" (default_list_park, 0103): those
-- on the active list move off it (list price and offered setting kept), and the sold products on
-- neither list are added to the batch too, so the company inspects them all. Products already on
-- the backup list stay in their batch. Run again with nothing left to park, it makes no batch.
-- Returns, per section where a batch was made, its number, label and how many products it holds.
-- Admins, and the service key or the database itself (the updates run it from this migration).
create or replace function public.default_list_park_catalogue_without_photos()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_section text;
  v_ids uuid[];
  v_batch integer;
  v_out jsonb := '{}'::jsonb;
begin
  perform core.default_list_admin_or_service();
  foreach v_section in array array['dark_store', 'godown', 'retailer'] loop
    v_ids := array(
      select p.id from public.products p
       where p.owner_store_id is null and not core.has_photo(p.images)
         and (exists (select 1 from public.default_list_items d where d.section = v_section and d.slot = 'active' and d.product_id = p.id)
              or (p.is_active and not p.is_basin
                  and not exists (select 1 from public.default_list_items d where d.section = v_section and d.product_id = p.id))));
    continue when cardinality(v_ids) = 0;
    v_batch := public.default_list_park(v_section, v_ids, 'no photo · ' || core.default_list_today());
    continue when v_batch is null;
    v_out := v_out || jsonb_build_object(v_section, jsonb_build_object(
      'batch', v_batch,
      'label', (select label from public.default_list_batches where section = v_section and number = v_batch),
      'products', (select count(*) from public.default_list_items where section = v_section and slot = 'backup' and batch = v_batch)));
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.default_list_park_catalogue_without_photos() from public, anon;
grant execute on function public.default_list_park_catalogue_without_photos() to authenticated, service_role;

-- The updates (the test system's and production's) park what is there now; a new database has
-- nothing to park yet.
select public.default_list_park_catalogue_without_photos();
