-- B2B only after login and a GSTIN (decided 25 Nov 2026).
--
-- B2B is for GST-registered businesses. A visitor, or a logged-in customer without a GSTIN that
-- passes its check character, sees no wholesale shop, no shop item and no shop price: the apps
-- ask them to log in, then for the business name and GSTIN, before B2B shows anything. This is
-- enforced here, not only on screen:
--   public.gstin_valid(text)        a GSTIN's shape (15 characters) and its check character (the
--                                   standard GSTIN checksum, base 36), so a mistyped or made-up
--                                   number is refused.
--   business_profiles_gstin         (trigger, 0031) the save path: a business profile is saved only
--                                   with a GSTIN that passes (GSTIN_INVALID otherwise). Rows loaded
--                                   with triggers off (the test system's data) are not checked
--                                   here, which is why this is the save path and not a check
--                                   constraint; such a profile simply does not open B2B (below).
--   public.b2b_access()             whether the caller may see B2B at all: RATION's people (staff,
--                                   support, riders, admins, accountants), the database itself
--                                   and the service key always; a customer or a shop owner only
--                                   with a business profile whose GSTIN passes.
--   public.can_see_store(uuid)      a location for the caller: any dark store or godown; a B2B
--                                   shop with b2b_access(), or to that shop's own people
--                                   (owner, staff, delivery partners).
--   Read rules (RLS) on stores, products (a shop's own items), categories (a shop's own shelves)
--   and store_category_overrides, and the store_stock view (prices and stock for customers), hide
--   B2B shops from everyone else. A customer still sees the shop of an order they placed there
--   (order history), and nothing more of it.
--   The customer functions that read a location's stock or items with their owner's rights
--   (browse_products, assistant_related, basket_suggestions, ration_plan_suggest, store_categories,
--   product_details, ai_lens_candidates, customer_stock_alert) return nothing for a shop the caller
--   cannot see; b2b_retailers lists shops only with b2b_access(). search_products,
--   match_shopping_list, ai_store_candidates and ai_catalog_candidates read store_stock, so they
--   follow it.
--   New B2B orders and B2B photo orders need the buyer's GSTIN to pass too (b2b_gstin_check:
--   BUYER_GSTIN_INVALID; create_photo_request: BUSINESS_PROFILE_REQUIRED).
-- Checking the GSTIN against the government's GST records and an admin's approval come later
-- (the prime to-do item); this is login and a GSTIN with its check character.

-- ---------------------------------------------------------------------------------------------
-- 1. The GSTIN check character
-- ---------------------------------------------------------------------------------------------
-- 2 digits (the state), 10 characters (the PAN), the entity number (1-9, A-Z), Z, then the check
-- character: each of the first 14 characters as its value in 0-9A-Z (0 to 35), times 1 and 2 in
-- turn; each product counts as (product / 36) + (product mod 36); the check character is the one
-- whose value is (36 - sum mod 36) mod 36.
create or replace function public.gstin_valid(p_gstin text)
returns boolean language plpgsql immutable parallel safe set search_path = public as $$
declare
  c constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_sum integer := 0;
  v integer;
begin
  if p_gstin is null or p_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    return false;
  end if;
  for i in 1 .. 14 loop
    v := (strpos(c, substr(p_gstin, i, 1)) - 1) * case when i % 2 = 0 then 2 else 1 end;
    v_sum := v_sum + v / 36 + v % 36;
  end loop;
  return substr(c, (36 - v_sum % 36) % 36 + 1, 1) = substr(p_gstin, 15, 1);
end;
$$;
comment on function public.gstin_valid(text) is 'A GSTIN''s shape and its check character (the standard GSTIN checksum, base 36). 0099.';
revoke execute on function public.gstin_valid(text) from public;
grant execute on function public.gstin_valid(text) to anon, authenticated, service_role;

-- The save path (replaces 0031's): a business profile is saved with a GSTIN that passes. Spaces
-- are taken out and letters made capitals first, so "29abcde 1234f1zw" saves as typed meant.
create or replace function public.business_profiles_gstin()
returns trigger language plpgsql as $$
begin
  new.gstin := nullif(upper(regexp_replace(coalesce(new.gstin, ''), '\s', '', 'g')), '');
  if new.gstin is null then
    raise exception 'GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  if not public.gstin_valid(new.gstin) then
    raise exception 'GSTIN_INVALID' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Every new B2B order (replaces 0031's): the shop's GSTIN, and the buyer's GSTIN, which must pass
-- its check character (an older profile saved before 0099 may not).
create or replace function public.b2b_gstin_check(p_store_id uuid, p_user_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_gstin text;
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
    return;
  end if;
  if (select gstin from public.stores where id = p_store_id) is null then
    raise exception 'SHOP_GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  v_gstin := (select gstin from public.business_profiles where user_id = p_user_id);
  if v_gstin is null then
    raise exception 'BUYER_GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  if not public.gstin_valid(v_gstin) then
    raise exception 'BUYER_GSTIN_INVALID' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Who sees B2B
-- ---------------------------------------------------------------------------------------------
-- RATION's people and the database itself (no login: null role) see every shop; customers and
-- shop owners need a business profile whose GSTIN passes.
create or replace function public.b2b_access()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role()::text not in ('customer', 'partner'), true)
      or (auth.uid() is not null
          and exists (select 1 from public.business_profiles b where b.user_id = auth.uid() and public.gstin_valid(b.gstin)));
$$;
comment on function public.b2b_access() is 'Whether the caller may see B2B shops, their items and prices: a login with a GSTIN that passes, or RATION''s people. 0099.';

-- A location for the caller: dark stores and godowns always; a B2B shop with b2b_access(), or to
-- its own people (owner, staff, delivery partners) so the shop works without a business profile.
create or replace function public.can_see_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer')
      or public.b2b_access()
      or (auth.uid() is not null
          and exists (select 1 from public.store_members m where m.store_id = p_store_id and m.user_id = auth.uid()));
$$;
comment on function public.can_see_store(uuid) is 'Whether the caller may see this location''s items and prices: any dark store or godown; a B2B shop with b2b_access() or to its own people. 0099.';

-- The read rules and store_stock call both for visitors too, so both are open without a login
-- (each says only whether the caller may see something; no-login.sql lists them).
revoke execute on function public.b2b_access() from public;
revoke execute on function public.can_see_store(uuid) from public;
grant execute on function public.b2b_access() to anon, authenticated, service_role;
grant execute on function public.can_see_store(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Read rules: shops, a shop's own items and shelves, and stock and prices
-- ---------------------------------------------------------------------------------------------
-- (select public.b2b_access()) runs once per query, so a dark store's catalogue costs nothing extra.
-- A customer keeps seeing the shop of an order they placed there (order history, the door code).
drop policy "stores public read" on public.stores;
create policy "stores public read" on public.stores for select
  using (kind <> 'retailer' or (select public.b2b_access()) or public.can_see_store(id)
         or (auth.uid() is not null and exists (select 1 from public.orders o where o.store_id = stores.id and o.user_id = auth.uid())));

-- Products (0022's rule, plus): a shop's own items only for those who may see the shop.
drop policy "products public read" on public.products;
create policy "products public read" on public.products for select
  using ((is_active or public.is_staff() or (owner_store_id is not null and public.is_store_member(owner_store_id)))
         and (owner_store_id is null or (select public.b2b_access()) or public.can_see_store(owner_store_id)));

-- Categories (0001's rule, plus): a shop's own shelves likewise.
drop policy "categories public read" on public.categories;
create policy "categories public read" on public.categories for select
  using ((is_active or public.is_staff())
         and (owner_store_id is null or (select public.b2b_access()) or public.can_see_store(owner_store_id)));

-- A location's own names and order for RATION's shelves (0029's rule was open to all).
drop policy "store_category_overrides public read" on public.store_category_overrides;
create policy "store_category_overrides public read" on public.store_category_overrides for select
  using ((select public.b2b_access()) or public.can_see_store(store_id));

-- What customers see of a location's inventory (0087's view): nothing of a B2B shop they may not
-- see. The shops left out are worked out once per query, not once per row.
create or replace view public.store_stock with (security_barrier) as
  select i.store_id, i.product_id, i.price_override, i.listed, least(public.available(i), 50) as available
    from public.inventory i
   where (select public.b2b_access())
      or i.store_id not in (select s.id from public.stores s where s.kind = 'retailer' and not public.can_see_store(s.id));
comment on view public.store_stock is 'What customers see of a location''s inventory: price, listed, and stock to sell up to 50 (inventory itself is for the store''s people); B2B shops only with a login and a GSTIN (0099).';

-- ---------------------------------------------------------------------------------------------
-- 4. Customer functions that read a location with their owner's rights
-- ---------------------------------------------------------------------------------------------
-- public.browse_products: latest was 0084_browsing_and_ratings.sql (only the gate is new).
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
     where p.is_active and not p.is_basin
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

-- public.assistant_related: latest was 0053_shopping_assistant.sql (only the gate is new).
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
     where i.store_id = p_store_id and p.is_active and p.orderable and public.available(i) > 0 and not (i.product_id = any (v_ids))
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

-- public.basket_suggestions: latest was 0094_india_days.sql (only the gate is new).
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
     where i.store_id = p_store_id and p.is_active and p.orderable and public.available(i) > 0 and not (i.product_id = any (v_cart))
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

-- public.ration_plan_suggest: latest was 0094_india_days.sql (only the gate is new).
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
       where p.is_active and p.orderable and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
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
     where o.user_id = v_uid and p.is_active and p.orderable and public.available(i) > 0 and not (p.id = any (v_used))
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

-- public.store_categories: latest was 0064_categories_follow_inventory.sql (only the gate is new).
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
     and (not p_all or public.can_edit_listing(p_store_id) or c.owner_store_id is null)
     -- A B2B shop's shelves only after login and a GSTIN (0099).
     and (p_store_id is null or (select public.can_see_store(p_store_id)));
$$;

-- public.product_details: latest was 0072_sizes_and_basin_stock.sql (only the gate is new).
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
  where p.id = p_product_id and p.is_active and not p.is_basin
    -- A B2B shop's items only after login and a GSTIN (0099).
    and (p_store_id is null or public.can_see_store(p_store_id))
    and (p.owner_store_id is null or public.can_see_store(p.owner_store_id));
$$;

-- public.ai_lens_candidates: latest was 0076_photo_reading_and_lens.sql (only the gate is new).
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
             where p.is_active and p.orderable and best.similarity is not null
             order by best.similarity desc, p.name
             limit v_limit) c);
end;
$$;

-- public.customer_stock_alert: latest was 0054_assistant_intents.sql (only the gate is new).
create or replace function public.customer_stock_alert(p_store_id uuid, p_product_id uuid, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null or p_product_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_on, true) then
    delete from public.stock_alerts where user_id = v_uid and store_id = p_store_id and product_id = p_product_id;
    return;
  end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active)
     or not exists (select 1 from public.stores where id = p_store_id)
     -- A B2B shop's stock only after login and a GSTIN (0099).
     or not public.can_see_store(p_store_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p_product_id and public.available(i) > 0) then
    raise exception 'IN_STOCK' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stock_alerts where user_id = v_uid) >= 30
     and not exists (select 1 from public.stock_alerts where user_id = v_uid and store_id = p_store_id and product_id = p_product_id) then
    raise exception 'ALERT_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.stock_alerts (user_id, store_id, product_id) values (v_uid, p_store_id, p_product_id)
  on conflict (user_id, store_id, product_id) do update set created_at = now(), back_at = null;
end;
$$;

-- public.create_photo_request: latest was 0051_event_and_ordering.sql (only the GSTIN check is new).
create or replace function public.create_photo_request(p_store_id uuid, p_address_id uuid, p_paths text[], p_note text default null, p_payment_method public.payment_method default 'cod', p_slot_start timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_channel text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  perform public.ordering_check(auth.uid());
  select * into v_store from public.stores where id = p_store_id;
  if not found or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  v_channel := public.channel_of(v_store.kind);
  if not public.section_access(auth.uid(), v_channel) then
    raise exception '%', case when (select is_enabled from public.sections where channel = v_channel) then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  -- B2B: a business profile whose GSTIN passes its check character (0099).
  if v_channel = 'b2b' and not exists (select 1 from public.business_profiles where user_id = auth.uid() and public.gstin_valid(gstin)) then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = auth.uid();
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng)
     or (v_channel <> 'b2b' and (select id from public.find_serving_location(v_store.kind, v_address.lat, v_address.lng)) is distinct from p_store_id) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  if p_paths is null or cardinality(p_paths) not between 1 and 5
     or exists (select 1 from unnest(p_paths) x where x not like auth.uid()::text || '/%') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_payment_method = 'ration_wallet' then
    raise exception 'PAYMENT_METHOD_NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if v_channel = 'two_day' and p_slot_start is null then
    raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.photo_requests (user_id, store_id, channel, address_id, image_paths, note, payment_method, slot_start)
  values (auth.uid(), p_store_id, v_channel, p_address_id, p_paths, nullif(trim(p_note), ''), p_payment_method, case when v_channel = 'two_day' then p_slot_start end)
  returning id into v_id;
  return v_id;
end;
$$;

-- public.b2b_retailers: latest was 0066_store_control.sql (only the gate is new).
create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'open' and public.ordering_open(),
         s.delivery_mode, s.order_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and s.gstin is not null and public.location_serves(s, p_lat, p_lng)
     -- Only after login and a GSTIN (0099); the read rule on stores says the same.
     and (select public.b2b_access())
   order by 12;
$$;
