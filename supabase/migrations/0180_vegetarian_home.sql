-- 0180: "Vegetarian home" (veg build, wave 2 of the 5 Dec 2026 evening pause; next-level review point 136).
--
-- The owner: yes to a "Vegetarian home" choice; the customer chooses whether non-veg is moved to the bottom or
-- hidden completely. Account > What RationMart remembers (app and website): "My home is vegetarian", then
-- "Show non-veg at the bottom" or "Hide non-veg completely". Saved on the server with the customer's other
-- choices (customer_preferences.veg_home: off, bottom or hide; nothing on the phone).
--
-- It applies where the customer shops for the home, in the server functions the app and the website both call,
-- so both behave the same:
--   - Home: the customer's own rows (kitchen basics, top-up, pairs, still on the shelf, cook tonight, something
--     different) in home_personal; the store's rows come in the shared store package (the same for every
--     customer, kept on the phone and at Cloudflare), so home_personal also sends the choice ("veg": the mode,
--     the shelves without food and the shelves with only non-veg here) and the shared packages/api code
--     (arrangeHome, arrangeCategories, vegPlace) moves or hides those items and tiles the same way in both;
--   - categories: browse_products and default_list_browse (a page of a category, brands counted the same way;
--     "veg_hidden" says how many were hidden, so the screen can say so);
--   - search: search_products and default_list_search;
--   - suggestions: basket_suggestions (the cart), assistant_related (after adding), top_up_suggestions,
--     because_you_bought, people_also_bought (product page), dishes_close_to (cook tonight), and the monthly
--     plan's suggestions (ration_plan_suggest, hide only: the plan asks its own veg question);
--   - reminders: core.notify_plan (household reminders name and open veg items first, or only veg items; no
--     non-veg dish as a cooking idea when hidden);
--   - the smart monthly list: monthly_list_smart.
-- Moved to the bottom: after every other item of the list (out of stock ones too); hidden: left out. Not at a
-- B2B shop (the Business section buys for a business, not the home): there the choice is off.
--
-- A product with no veg mark counts as non-veg (safe for a vegetarian home), except on the shelves the team
-- lists in Settings > Vegetarian home as having no food (soap, cleaners, kitchenware, pooja flowers): things
-- that are not food carry no veg mark at all, and a vegetarian home still buys them. The list starts with every
-- shelf whose items have no mark in the catalogue today (424 of 1,499 products, all of them on those shelves).
-- A fixed rule the team controls, not AI.
--
-- New: column customer_preferences.veg_home; table veg_home_settings (Console > Settings > Vegetarian home,
-- logged as "veg_home"); functions core.veg_mode, core.veg_no_food, core.veg_not, core.veg_ids, core.veg_items,
-- core.veg_shelves, public.veg_home_for (no login: search_products runs with the caller's rights and reads the
-- choice through it), public.admin_veg_home_settings, public.admin_set_veg_home_settings.
-- Replaced (from their latest definitions): public.browse_products (0108), public.default_list_browse (0098),
-- public.search_products (0087), public.default_list_search (0098), public.home_personal (0148),
-- public.basket_suggestions (0108), public.assistant_related (0108), public.top_up_suggestions (0127),
-- public.because_you_bought (0127), public.people_also_bought (0118), public.dishes_close_to (0119),
-- public.monthly_list_smart (0143), public.ration_plan_suggest (0149), core.notify_plan (0154).

-- ---------------------------------------------------------------------------------------------
-- 1. The customer's choice, and the team's shelves without food
-- ---------------------------------------------------------------------------------------------
alter table public.customer_preferences
  add column veg_home text not null default 'off' check (veg_home in ('off', 'bottom', 'hide'));
comment on column public.customer_preferences.veg_home is
  'Vegetarian home (0180, point 136): off; bottom (non-veg after everything else); hide (non-veg left out). Home, categories, search, suggestions, reminders and the smart monthly list. Not at B2B shops.';

create table public.veg_home_settings (
  id boolean primary key default true check (id),
  -- Shelves (category slugs, with every shelf under them) whose items are not food: no veg mark there is not non-veg.
  no_food_slugs text[] not null default array['beauty-personal-care', 'household-essentials', 'kitchenware-appliances',
                                              'vegetables-fruits-flowers-leaves', 'paan-corner-lighters'],
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (cardinality(no_food_slugs) <= 100)
);
insert into public.veg_home_settings default values;
alter table public.veg_home_settings enable row level security;
-- Anyone may read the list (search reads it with the caller's rights); only the admin function changes it.
create policy "veg_home_settings public read" on public.veg_home_settings for select using (true);
revoke all on table public.veg_home_settings from public, anon, authenticated, service_role;
grant select (id, no_food_slugs) on table public.veg_home_settings to anon, authenticated;
grant select on table public.veg_home_settings to service_role;
create trigger log_setting_change after update on public.veg_home_settings
  for each row execute function core.log_setting_change('veg_home');
comment on table public.veg_home_settings is 'Vegetarian home (0180): the shelves without food, where an item with no veg mark is shown as usual to a vegetarian home. A fixed rule the team sets, not AI.';

-- ---------------------------------------------------------------------------------------------
-- 2. The rule
-- ---------------------------------------------------------------------------------------------
-- The customer's choice where they shop: off without a login, at a B2B shop, or when they chose nothing.
create or replace function core.veg_mode(p_uid uuid, p_store_id uuid default null)
returns text language sql stable security definer set search_path = public as $$
  select case when p_uid is null then 'off'
              when p_store_id is not null and exists (select 1 from public.stores s where s.id = p_store_id and s.kind = 'retailer') then 'off'
              else coalesce((select cp.veg_home from public.customer_preferences cp where cp.user_id = p_uid), 'off') end;
$$;

-- Every category under the shelves without food.
create or replace function core.veg_no_food()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct t.id), '{}')
    from public.veg_home_settings s
    cross join lateral unnest(s.no_food_slugs) sl
    cross join lateral core.category_subtree(sl) t(id);
$$;

-- Non-veg for a vegetarian home: marked non-veg, or no mark on a shelf with food (an unknown product too).
create or replace function core.veg_not(p_is_veg boolean, p_category_id uuid, p_no_food uuid[])
returns boolean language sql immutable as $$
  select p_is_veg is not true
     and not (p_is_veg is null and p_category_id is not null and p_category_id = any (coalesce(p_no_food, '{}')));
$$;

-- Product ids in their order, the non-veg ones moved after the rest (bottom) or left out (hide).
create or replace function core.veg_ids(p_mode text, p_ids uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when coalesce(p_mode, 'off') = 'off' or p_ids is null then p_ids
              else coalesce((select array_agg(u.id order by v.nv, u.n)
                               from unnest(p_ids) with ordinality u(id, n)
                               left join public.products p on p.id = u.id
                               cross join (select core.veg_no_food() as free) f
                               cross join lateral (select core.veg_not(p.is_veg, p.category_id, f.free) as nv) v
                              where p_mode <> 'hide' or not v.nv), '{}') end;
$$;

-- The same for a list of product cards (their "id", or "product_id").
create or replace function core.veg_items(p_mode text, p_items jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(p_mode, 'off') = 'off' or p_items is null or jsonb_typeof(p_items) <> 'array' then p_items
              else coalesce((select jsonb_agg(e.x order by v.nv, e.n)
                               from jsonb_array_elements(p_items) with ordinality e(x, n)
                               cross join lateral (select coalesce(e.x->>'id', e.x->>'product_id') as id) k
                               left join public.products p on p.id = case when k.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then k.id::uuid end
                               cross join (select core.veg_no_food() as free) f
                               cross join lateral (select core.veg_not(p.is_veg, p.category_id, f.free) as nv) v
                              where p_mode <> 'hide' or not v.nv), '[]'::jsonb) end;
$$;

-- The shelves (category slugs at every level) whose items listed at a store are all non-veg: Home's
-- category tiles move them last or leave them out.
create or replace function core.veg_shelves(p_store_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.slug as anc, c.parent_id, 0 as depth from public.categories c
    union all
    select up.id, pc.slug, pc.parent_id, up.depth + 1 from up join public.categories pc on pc.id = up.parent_id where up.depth < 6
  ), f as (select core.veg_no_food() as free)
  select coalesce(jsonb_agg(z.anc order by z.anc), '[]'::jsonb)
    from (select up.anc
            from public.inventory i
            join public.products p on p.id = i.product_id
            join up on up.id = p.category_id
            cross join f
           where p_store_id is not null and i.store_id = p_store_id and i.listed and p.is_active and not p.is_basin and core.has_photo(p.images)
           group by up.anc
          having bool_and(core.veg_not(p.is_veg, p.category_id, f.free))) z;
$$;

-- For search_products, which runs with the caller's rights (its row rules decide what a visitor sees): the
-- caller's own choice at the store and the categories without food (a public setting). Nothing else; open
-- without a login (a visitor's answer is always off), listed in no-login.sql. One row: estimated as 1000 rows, it
-- made search's plan look costly enough for the JIT compiler (+0.6 s a search).
create or replace function public.veg_home_for(p_store_id uuid default null)
returns table (mode text, no_food uuid[]) language sql stable security definer rows 1 set search_path = public as $$
  with m as (select core.veg_mode(auth.uid(), p_store_id) as mode)
  select m.mode, case when m.mode = 'off' then '{}'::uuid[] else core.veg_no_food() end from m;
$$;
revoke execute on function public.veg_home_for(uuid) from public;
grant execute on function public.veg_home_for(uuid) to anon, authenticated, service_role;
revoke execute on function core.veg_mode(uuid, uuid), core.veg_no_food(), core.veg_not(boolean, uuid, uuid[]), core.veg_ids(text, uuid[]),
  core.veg_items(text, jsonb), core.veg_shelves(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Console > Settings > Vegetarian home (Console 1 = Console 2)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_veg_home_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_free uuid[] := core.veg_no_food();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object(
    'no_food', coalesce((select jsonb_agg(jsonb_build_object('slug', sl, 'name', c.name, 'found', c.id is not null) order by n)
                           from unnest(s.no_food_slugs) with ordinality u(sl, n) left join public.categories c on c.slug = u.sl), '[]'::jsonb),
    'updated_at', s.updated_at,
    -- The catalogue's products without a veg mark, and those of them a vegetarian home treats as non-veg.
    'products', (select count(*) from public.products p where p.is_active),
    'no_mark', (select count(*) from public.products p where p.is_active and p.is_veg is null),
    'no_mark_food', (select count(*) from public.products p where p.is_active and p.is_veg is null and core.veg_not(p.is_veg, p.category_id, v_free)),
    'non_veg', (select count(*) from public.products p where p.is_active and p.is_veg is false),
    'customers', jsonb_build_object('bottom', (select count(*) from public.customer_preferences cp where cp.veg_home = 'bottom'),
                                    'hide', (select count(*) from public.customer_preferences cp where cp.veg_home = 'hide')))
    from public.veg_home_settings s where s.id);
end;
$$;

create or replace function public.admin_set_veg_home_settings(p_no_food_slugs text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_slugs text[] := array(select distinct trim(x) from unnest(coalesce(p_no_food_slugs, '{}')) x where nullif(trim(x), '') is not null order by 1);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if cardinality(v_slugs) > 100 or exists (select 1 from unnest(v_slugs) x where not exists (select 1 from public.categories c where c.slug = x)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.veg_home_settings set no_food_slugs = v_slugs, updated_at = now(), updated_by = auth.uid() where id;
  return public.admin_veg_home_settings();
end;
$$;
revoke execute on function public.admin_veg_home_settings(), public.admin_set_veg_home_settings(text[]) from public, anon;
grant execute on function public.admin_veg_home_settings(), public.admin_set_veg_home_settings(text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Categories: a page of a category (browse_products, latest 0108)
-- ---------------------------------------------------------------------------------------------
-- The same page, with the customer's choice: non-veg after everything else, or left out (and counted).
create or replace function public.browse_products(
  p_store_id uuid, p_category_ids uuid[] default null, p_sort text default 'shelf', p_veg boolean default null,
  p_brand text default null, p_offset integer default 0, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_result jsonb;
  -- veg build (0180): the customer's Vegetarian home choice here.
  v_veg text := core.veg_mode(auth.uid(), p_store_id);
  v_free uuid[] := core.veg_no_food();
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
           v_veg <> 'off' and core.veg_not(p.is_veg, p.category_id, v_free) as not_veg,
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
       and (v_veg <> 'hide' or not c.not_veg)
  ),
  sold as (
    select oi.product_id, sum(oi.quantity) as units
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where p_sort = 'popular' and o.store_id = p_store_id and o.status <> 'cancelled' and o.created_at >= now() - interval '30 days'
     group by oi.product_id
  ),
  ranked as (
    select f.id, f.any_in_stock, f.card_price, f.card_order, f.name, f.not_veg,
           coalesce((select sum(s.units) from sold s where s.product_id = any (f.members)), 0) as units
      from filtered f
  ),
  ordered as (
    select r.id, row_number() over (order by (v_veg = 'bottom' and r.not_veg), r.any_in_stock desc,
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
                                   and (v_veg <> 'hide' or not c.not_veg)
                                 group by c.brand order by count(*) desc, c.brand limit 30) x), '[]'::jsonb),
    'has_veg', exists (select 1 from cards c where c.is_veg is not null),
    -- veg build (0180): how many the choice hid here (the screen says so), and the choice.
    'veg_hidden', case when v_veg = 'hide' then (select count(*) from cards c where c.not_veg and (p_veg is null or c.is_veg = p_veg)
                                                   and (nullif(trim(p_brand), '') is null or c.brand = trim(p_brand))) else 0 end,
    'veg', v_veg
  ) into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Categories before a location is chosen (default_list_browse, latest 0098)
-- ---------------------------------------------------------------------------------------------
-- The same as browse_products.
create or replace function public.default_list_browse(
  p_section text, p_category_ids uuid[] default null, p_sort text default 'shelf', p_veg boolean default null,
  p_brand text default null, p_offset integer default 0, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_result jsonb;
  -- veg build (0180).
  v_veg text := core.veg_mode(auth.uid(), null);
  v_free uuid[] := core.veg_no_food();
begin
  perform public.default_list_browsable(p_section);
  if coalesce(p_sort, 'shelf') not in ('shelf', 'price_asc', 'price_desc', 'popular') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  with offered as (
    select p.id, p.name, p.is_veg, b.name as brand, l.price, p.orderable as in_stock,
           v_veg <> 'off' and core.veg_not(p.is_veg, p.category_id, v_free) as not_veg,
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
       and (v_veg <> 'hide' or not c.not_veg)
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
    select f.id, f.any_in_stock, f.card_price, f.card_order, f.name, f.not_veg,
           coalesce((select sum(s.units) from sold s where s.product_id = any (f.members)), 0) as units
      from filtered f
  ),
  ordered as (
    select r.id, row_number() over (order by (v_veg = 'bottom' and r.not_veg), r.any_in_stock desc,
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
                                   and (v_veg <> 'hide' or not c.not_veg)
                                 group by c.brand order by count(*) desc, c.brand limit 30) x), '[]'::jsonb),
    'has_veg', exists (select 1 from cards c where c.is_veg is not null),
    'veg_hidden', case when v_veg = 'hide' then (select count(*) from cards c where c.not_veg and (p_veg is null or c.is_veg = p_veg)
                                                   and (nullif(trim(p_brand), '') is null or c.brand = trim(p_brand))) else 0 end,
    'veg', v_veg
  ) into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Search (search_products, latest 0087)
-- ---------------------------------------------------------------------------------------------
-- Still with the caller's rights (the row rules decide what a visitor sees); the choice comes from veg_home_for.
-- Non-veg after every other result, or left out. Without the JIT compiler: its plan looks costly (the
-- lateral scores per product) so every search was compiled first, longer than the search itself (measured
-- on the test catalogue: about 60 ms a search with it, 25 ms without, the same results).
create or replace function public.search_products(p_store_id uuid, p_query text, p_limit integer default 40)
returns table (id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean,
               category_id uuid, brand_name text, available integer, orderable boolean, rank real)
language sql stable set search_path = public set jit = off as $$
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(p_query) as raw),
  -- veg build (0180): the caller's Vegetarian home choice here (read once).
  v as (select * from public.veg_home_for(p_store_id))
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         i.available,
         p.orderable,
         (r.rank + case when n.hit then 0.8 else 0 end)::real as rank
  from public.products p
  join public.store_stock i on i.product_id = p.id and i.store_id = p_store_id and i.listed
  left join public.brands b on b.id = p.brand_id
  cross join q
  cross join v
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
  cross join lateral (
    select v.mode <> 'off' and p.is_veg is not true
           and not (p.is_veg is null and p.category_id is not null and p.category_id = any (v.no_food)) as nv
  ) w
  where p.is_active and length(q.raw) > 0 and (r.hit or n.hit) and (v.mode <> 'hide' or not w.nv)
  order by (v.mode = 'bottom' and w.nv), i.available > 0 desc, 14 desc, p.name
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Search before a location is chosen (default_list_search, latest 0098)
-- ---------------------------------------------------------------------------------------------
-- The same as search_products.
create or replace function public.default_list_search(p_section text, p_query text, p_limit integer default 40)
returns table (id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean,
               category_id uuid, brand_name text, orderable boolean, rank real)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  -- veg build (0180).
  v_veg text := core.veg_mode(auth.uid(), null);
  v_free uuid[] := core.veg_no_food();
begin
  perform public.default_list_browsable(p_section);
  return query
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(coalesce(p_query, '')) as raw),
  found as (
    select p.id as pid, p.slug as pslug, p.name as pname, p.description as pdesc, p.unit_label as punit, p.mrp as pmrp,
           l.price as pprice, p.images as pimages, p.is_veg as pveg, p.category_id as pcat, b.name as pbrand, p.orderable as porderable,
           (r.score + case when n.hit then 0.8 else 0 end)::real as prank,
           v_veg <> 'off' and core.veg_not(p.is_veg, p.category_id, v_free) as pnv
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
       and (v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free))
  )
  select f.pid, f.pslug, f.pname, f.pdesc, f.punit, f.pmrp, f.pprice, f.pimages, f.pveg, f.pcat, f.pbrand, f.porderable, f.prank
    from found f
   order by (v_veg = 'bottom' and f.pnv), f.porderable desc, f.prank desc, f.pname
   limit greatest(1, least(coalesce(p_limit, 40), 100));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Home: the customer's package (home_personal, latest 0148)
-- ---------------------------------------------------------------------------------------------
-- Their own rows follow the choice (kitchen basics, still on the shelf, something different here; top-up, pairs
-- and cook tonight in their own functions); "veg" carries the choice for the store's rows and the tiles.
create or replace function public.home_personal(p_source text, p_have text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_store uuid := case when p_source ~ '^[0-9a-f-]{36}$' then p_source::uuid end;
  s public.home_row_settings := core.home_rows();
  a jsonb;
  v_places jsonb := '[]'::jsonb;
  v_bought uuid[];
  v_items jsonb;
  v_pairs jsonb;
  v_top jsonb;
  v_body jsonb;
  v_version text;
  v_banners jsonb;
  v_morning boolean := false;
  v_n integer := s.row_items;
  -- veg build (0180): the customer's Vegetarian home choice here.
  v_veg text := core.veg_mode(v_uid, v_store);
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not core.home_source_ok(p_source) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  -- The store's package first (the arrangement orders its rows).
  perform core.home_store_current(p_source);
  select arrangement into a from public.home_personal_packages where user_id = v_uid and source = p_source and built_on = core.ist_today();
  if a is null then
    a := core.home_arrange(v_uid, p_source);
    insert into public.home_personal_packages (user_id, source, arrangement, built_on, built_at)
    values (v_uid, p_source, a, core.ist_today(), now())
    on conflict (user_id, source) do update set arrangement = excluded.arrangement, built_on = excluded.built_on, built_at = excluded.built_at;
  end if;
  select coalesce(array_agg(x::uuid), '{}') into v_bought from jsonb_array_elements_text(coalesce(a->'bought', '[]')) x;

  if v_store is not null then
    -- 6. Kitchen basics: the customer's regulars in stock here (customer_buy_again, newest first),
    --    and the usual items that are due, in one tap.
    if core.discover_personal(v_uid) then
      v_items := core.discover_row(v_store, core.veg_ids(v_veg, array(select c.product_id from public.customer_buy_again(200) c)), 30);
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('kitchen', 'Kitchen basics, a tap away.', null, v_items, '/buy-again', 1)), '[]');
    end if;
    if s.top_up_on then
      v_top := public.top_up_suggestions(v_store, 6);
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('top_up', null, null, v_top, null, 1)), '[]');
    end if;
    -- 10. Pairs: what goes with the latest notable buy (0118); the title names the department, never the item.
    v_pairs := public.because_you_bought(v_store);
    if v_pairs is not null then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('pairs',
        coalesce((select case u[array_length(u, 1)] when 'snacks-drinks' then 'Snacks' when 'grocery-kitchen' then 'Kitchen things'
                                                      when 'beauty-personal-care' then 'Care things' when 'household-essentials' then 'Home things' end
                    from (select core.home_category_up(p.category_id) as u from public.products p where p.id = (v_pairs->'product'->>'id')::uuid) z), 'Things')
          || ' people here pick together', null, v_pairs->'items', '/product/' || (v_pairs->'product'->>'slug'), s.row_min_items)), '[]');
    end if;
    -- 12. Still on the shelf: looked at lately, not bought, still in stock.
    v_items := core.veg_items(v_veg, (select coalesce(jsonb_agg(c order by n), '[]'::jsonb) from jsonb_array_elements(public.recently_viewed(v_store, 30)) with ordinality e(c, n)
                                      where not ((c->>'id')::uuid = any (v_bought))));
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('still', 'Still on the shelf.', 'Things looked at lately, still in stock', v_items, '/row/still', s.row_min_items)), '[]');
    -- 13. Cook tonight: the dishes they are closest to (0119).
    v_items := public.dishes_close_to(v_store, 6);
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('cook', 'Cook tonight: ' || lower(coalesce(v_items->0->>'name', '')) || '.',
                                                                      'Simple dishes, with what they need in one tap', v_items, '/cook', 1)), '[]');
    -- 16. Something different, for this customer.
    if s.different_on then
      v_items := core.discover_row(v_store, core.veg_ids(v_veg, (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(a->'different', '[]')) x)), v_n);
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('different', 'Something different this week.', 'Millets and new tastes', v_items, '/row/different', s.row_min_items)), '[]');
    end if;
    -- Banners aimed at this customer (new customers, a pincode, a quiet while); the rest are in the store's package.
    v_banners := (select coalesce(jsonb_agg(b order by n), '[]'::jsonb) from jsonb_array_elements(public.customer_banners(v_store, null)) with ordinality e(b, n));
    -- 9. Morning deliveries: whether a booking is running (the Book button becomes the calendar).
    v_morning := exists (select 1 from public.morning_bookings mb where mb.user_id = v_uid and mb.status = 'active');
  end if;

  v_body := jsonb_build_object(
    'format', 1, 'kind', 'personal', 'source', p_source, 'day', core.ist_today(),
    'new_customer', coalesce((a->>'new_customer')::boolean, true),
    'category_order', coalesce(a->'category_order', '[]'::jsonb), 'tile_order', coalesce(a->'tile_order', '{}'::jsonb),
    'place_order', coalesce(a->'place_order', to_jsonb(core.home_row_kinds())), 'order', coalesce(a->'order', '{}'::jsonb),
    'places', (select coalesce(jsonb_agg(p order by n), '[]'::jsonb) from jsonb_array_elements(v_places) with ordinality e(p, n) where p <> 'null'::jsonb),
    'banners', coalesce(v_banners, '[]'::jsonb), 'morning_active', v_morning,
    'savings_month', coalesce((public.customer_savings('month')->>'total')::bigint, 0),
    -- veg build (0180): the choice for the store's rows and the category tiles (packages/api vegPlace and
    -- arrangeCategories): the mode, the shelves without food (no veg mark there is not non-veg) and the
    -- shelves with only non-veg here. Null when the choice is off.
    'veg', case when v_veg <> 'off' then jsonb_build_object(
             'mode', v_veg,
             'no_food', to_jsonb(coalesce((select vs.no_food_slugs from public.veg_home_settings vs where vs.id), '{}')),
             'shelves', case when v_store is not null then core.veg_shelves(v_store) else '[]'::jsonb end) end);
  v_version := left(md5(v_body::text), 16);
  if p_have is not null and p_have = v_version then
    return jsonb_build_object('unchanged', true, 'version', v_version);
  end if;
  return v_body || jsonb_build_object('version', v_version);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Suggestions: top-up (top_up_suggestions, latest 0127)
-- ---------------------------------------------------------------------------------------------
-- Non-veg after the rest, or left out.
create or replace function public.top_up_suggestions(p_store_id uuid, p_limit integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_ids uuid[];
begin
  if not s.top_up_on or not core.discover_personal(v_uid) then
    return '[]'::jsonb;
  end if;
  with mine as (
    select oi.product_id, count(distinct o.id) as times, max(coalesce(o.delivered_at, o.created_at)) as last_at,
           extract(epoch from max(coalesce(o.delivered_at, o.created_at)) - min(coalesce(o.delivered_at, o.created_at))) / 86400
             / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '120 days'
     group by oi.product_id having count(distinct o.id) >= 2
  )
  select array_agg(m.product_id order by m.times desc, m.last_at) into v_ids
    from mine m
   where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8);
  -- veg build (0180): the customer's Vegetarian home choice.
  v_ids := core.veg_ids(core.veg_mode(v_uid, p_store_id), v_ids);
  return coalesce((
    select jsonb_agg(c.card || jsonb_build_object('quantity', least(q.quantity, c.available)) order by c.n)
      from (select * from core.discover_cards(p_store_id, v_ids) order by n limit least(greatest(coalesce(p_limit, 6), 1), 12)) c
      cross join lateral (select mode() within group (order by oi.quantity) as quantity
                            from public.orders o
                            join public.order_items oi on oi.order_id = o.id and oi.product_id = c.product_id and oi.quantity > 0
                           where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '120 days') q), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Suggestions: what goes with a recent buy (because_you_bought, latest 0127)
-- ---------------------------------------------------------------------------------------------
create or replace function public.because_you_bought(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  -- veg build (0180).
  v_veg text := core.veg_mode(v_uid, p_store_id);
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
  r record;
begin
  if not s.because_on or not core.discover_personal(v_uid) then
    return null;
  end if;
  for r in
    select oi.product_id, max(coalesce(o.delivered_at, o.created_at)) as at, max(oi.line_total) as spent,
           (select count(*) from public.discover_pairs d where d.store_id = p_store_id and d.product_id = oi.product_id) as partners
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '60 days'
     group by oi.product_id
     order by max(coalesce(o.delivered_at, o.created_at)) desc, 4 desc, max(oi.line_total) desc
     limit 15
  loop
    continue when r.partners < s.row_min_items;
    -- Hidden: never a row about a non-veg buy.
    continue when v_veg = 'hide' and (select core.veg_not(p.is_veg, p.category_id, core.veg_no_food()) from public.products p where p.id = r.product_id);
    v_items := core.discover_row(p_store_id, core.veg_ids(v_veg, core.bought_with(p_store_id, r.product_id)), s.row_items);
    if jsonb_array_length(v_items) >= s.row_min_items then
      return (select jsonb_build_object('product', jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'unit_label', p.unit_label,
                                                                     'image', (select x from unnest(p.images) x where nullif(trim(x), '') is not null limit 1)),
                                        'items', v_items)
                from public.products p where p.id = r.product_id);
    end if;
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. Suggestions: the product page's "people also bought" (people_also_bought, latest 0118)
-- ---------------------------------------------------------------------------------------------
create or replace function public.people_also_bought(p_store_id uuid, p_product_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
  -- veg build (0180).
  v_veg text := core.veg_mode(auth.uid(), p_store_id);
begin
  perform core.discover_caller(p_store_id);
  if not s.because_on then
    return '[]'::jsonb;
  end if;
  v_items := core.discover_row(p_store_id, core.veg_ids(v_veg, core.bought_with(p_store_id, p_product_id)), least(coalesce(p_limit, s.row_items), s.row_items));
  if jsonb_array_length(v_items) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return (select jsonb_agg(c || jsonb_build_object('together_orders', d.orders) order by n)
            from jsonb_array_elements(v_items) with ordinality e(c, n)
            join public.discover_pairs d on d.store_id = p_store_id and d.product_id = p_product_id and d.other_id = (c->>'id')::uuid);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. Suggestions: the cart (basket_suggestions, latest 0108)
-- ---------------------------------------------------------------------------------------------
create or replace function public.basket_suggestions(p_store_id uuid, p_product_ids uuid[], p_limit integer default 8)
returns table (product_id uuid, kind text, reason text) language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_personal boolean := v_uid is not null and coalesce((select personal_suggestions from public.customer_preferences where user_id = v_uid), true);
  v_cart uuid[] := coalesce(p_product_ids, '{}');
  -- veg build (0180).
  v_veg text := core.veg_mode(v_uid, p_store_id);
  v_free uuid[] := core.veg_no_food();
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
    join public.products vp on vp.id = x.product_id
   where v_veg <> 'hide' or not core.veg_not(vp.is_veg, vp.category_id, v_free)
   order by (v_veg = 'bottom' and core.veg_not(vp.is_veg, vp.category_id, v_free)), (x.kind = 'usual') desc, x.score desc
   limit least(coalesce(p_limit, 8), 20);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 13. Suggestions: after adding an item (assistant_related, latest 0108)
-- ---------------------------------------------------------------------------------------------
create or replace function public.assistant_related(p_store_id uuid, p_product_ids uuid[], p_limit integer default 3)
returns table (product_id uuid, for_product_id uuid, kind text, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_product_ids[1:10], '{}');
  -- veg build (0180).
  v_veg text := core.veg_mode(v_uid, p_store_id);
  v_free uuid[] := core.veg_no_food();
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
    join public.products vp on vp.id = x.pid
   where v_veg <> 'hide' or not core.veg_not(vp.is_veg, vp.category_id, v_free)
   order by (v_veg = 'bottom' and core.veg_not(vp.is_veg, vp.category_id, v_free)), x.score desc, x.reason
   limit greatest(1, least(coalesce(p_limit, 3), 10));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 14. Suggestions: cook tonight (dishes_close_to, latest 0119)
-- ---------------------------------------------------------------------------------------------
create or replace function public.dishes_close_to(p_store_id uuid, p_limit integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_set public.dish_settings%rowtype;
  v_specs core.dish_spec[];
  v_out jsonb;
  -- veg build (0180): a vegetarian home's cook tonight: veg dishes first, or only veg dishes.
  v_veg text := core.veg_mode(v_uid, p_store_id);
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null or not public.can_see_store(p_store_id)
     or exists (select 1 from public.customer_preferences cp where cp.user_id = v_uid and not cp.personal_suggestions) then
    return '[]'::jsonb;
  end if;
  select * into v_set from public.dish_settings where id;
  -- Only the main ingredients count: garnish and kitchen basics are never "missing".
  select array_agg(row(i.id::text, i.words, i.category_slug, i.not_words, i.per_person * d.serves, i.unit, i.keeps_days, true)::core.dish_spec)
    into v_specs
    from public.dish_ingredients i join public.dishes d on d.id = i.dish_id
   where d.active and not i.optional and not i.basic;
  if v_specs is null then
    return '[]'::jsonb;
  end if;
  with l as (select * from core.dish_lines(v_specs, p_store_id, v_uid)),
  x as (
    select d.id as dish_id, i.label, i.sort_order, l.*,
           rank() over (partition by d.id order by i.sort_order, i.id) as nth
      from l join public.dish_ingredients i on i.id::text = l.key join public.dishes d on d.id = i.dish_id
  ),
  per as (
    select x.dish_id,
           count(*) filter (where x.have) as have_n,
           count(*) filter (where not x.have) as need_n,
           count(*) filter (where not x.have and x.product_id is null) as missing_n,
           coalesce(sum(x.price * x.packs) filter (where not x.have), 0) as total,
           (array_agg(x.label order by x.sort_order) filter (where x.have and x.often))[1] as often_label,
           (array_agg(x.label) filter (where x.have and x.nth = 1))[1] as first_label,
           coalesce(jsonb_agg(x.label order by x.sort_order) filter (where x.have), '[]'::jsonb) as have,
           coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'product_id', x.product_id, 'name', x.name, 'unit_label', x.unit_label,
                                                 'image', x.image, 'price', x.price, 'mrp', x.mrp, 'quantity', x.packs, 'line_total', x.price * x.packs)
                              order by x.sort_order) filter (where not x.have), '[]'::jsonb) as need
      from x group by x.dish_id
  )
  select coalesce(jsonb_agg(core.dish_card(d) || jsonb_build_object(
           'why', case when per.often_label is not null then 'You often buy ' || lower(per.often_label)
                       when per.first_label is not null then 'Goes with your ' || lower(per.first_label)
                       else 'You have most of it already' end,
           'have', per.have, 'need', per.need, 'items_to_add', per.need_n, 'total', per.total)
         order by (v_veg = 'bottom' and not d.is_veg), per.need_n, per.have_n desc, per.total, d.sort_order, d.name), '[]'::jsonb)
    into v_out
    from (select per.* from per join public.dishes d on d.id = per.dish_id
           where per.need_n between 1 and v_set.max_to_add and per.missing_n = 0
             and per.have_n >= v_set.min_have and per.have_n > per.need_n
             and (v_veg <> 'hide' or d.is_veg)
           order by (v_veg = 'bottom' and not d.is_veg), per.need_n, per.have_n desc, per.total, d.sort_order, d.name
           limit greatest(1, least(coalesce(p_limit, 6), 20))) per
    join public.dishes d on d.id = per.dish_id;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 15. The smart monthly list (monthly_list_smart, latest 0143)
-- ---------------------------------------------------------------------------------------------
-- The list's items (saved or usual), the similar item for one not in stock and the seasonal extras.
create or replace function public.monthly_list_smart(p_store_id uuid, p_section text default 'ten_min')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.notify_settings%rowtype;
  v_plan public.ration_plans%rowtype;
  v_section text := coalesce(nullif(p_section, ''), 'ten_min');
  v_budget bigint;
  r record;
  v_key text;
  v_last timestamptz;
  v_open boolean;
  v_pick uuid;
  v_price bigint;
  v_total bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  v_left jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_missing jsonb := '[]'::jsonb;
  v_extras jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  w record;
  v_extra uuid;
  -- veg build (0180).
  v_veg text := core.veg_mode(auth.uid(), p_store_id);
  v_free uuid[] := core.veg_no_food();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into s from public.notify_settings where id;
  if p_store_id is null or not public.can_see_store(p_store_id) then
    return jsonb_build_object('lines', '[]'::jsonb, 'left_out', '[]'::jsonb, 'over_budget', '[]'::jsonb, 'unavailable', '[]'::jsonb,
                              'extras', '[]'::jsonb, 'total', 0, 'budget', null, 'saved', false, 'section', v_section);
  end if;
  select * into v_plan from public.ration_plans where user_id = v_uid and section = v_section;
  v_budget := v_plan.monthly_budget;
  for r in
    with base as (
      select (x->>'product_id')::uuid as product_id, greatest(1, coalesce((x->>'quantity')::integer, 1)) as quantity, t.n as n, 'list' as src
        from jsonb_array_elements(case when v_plan.user_id is null then '[]'::jsonb else v_plan.items end) with ordinality t(x, n)
      union all
      select q.product_id, q.quantity, 1000 + q.n, 'usual'
        from (select oi.product_id,
                     least(20, ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', coalesce(o.delivered_at, o.created_at) at time zone 'Asia/Kolkata')))))::integer as quantity,
                     row_number() over (order by count(distinct date_trunc('month', coalesce(o.delivered_at, o.created_at) at time zone 'Asia/Kolkata')) desc, sum(oi.quantity) desc) as n
                from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
               where o.user_id = v_uid and o.status = 'delivered' and o.created_at > now() - interval '100 days' and coalesce(o.channel, 'ten_min') <> 'b2b'
               group by oi.product_id
              having count(distinct date_trunc('month', coalesce(o.delivered_at, o.created_at) at time zone 'Asia/Kolkata')) >= 2) q
       where v_plan.user_id is null or jsonb_array_length(v_plan.items) = 0
    )
    select b.product_id, b.quantity, b.src, p.name, p.unit_label, p.group_id, p.category_id,
           case when g.id is not null then 'g:' || g.id::text else 'p:' || p.id::text end as item_key
      from base b join public.products p on p.id = b.product_id
      left join public.product_groups g on g.id = p.group_id and g.status = 'ok'
     -- veg build (0180): non-veg after the rest (the budget reaches them last), or left out.
     where v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free)
     order by (v_veg = 'bottom' and core.veg_not(p.is_veg, p.category_id, v_free)), b.n
     limit 40
  loop
    -- Bought recently (and its window not open): left out this month, with the day it was bought.
    select max(coalesce(o.delivered_at, o.created_at)) into v_last
      from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0 join public.products p on p.id = oi.product_id
     where o.user_id = v_uid and o.status not in ('pending_payment', 'cancelled')
       and case when left(r.item_key, 2) = 'g:' then p.group_id = substr(r.item_key, 3)::uuid else p.id = r.product_id end;
    v_open := exists (select 1 from public.notify_habits h where h.user_id = v_uid and h.item_key = r.item_key
                        and h.status in ('waiting', 'open') and h.window_opens_at <= now());
    if v_last is not null and v_last > now() - make_interval(days => s.monthly_recent_days) and not v_open then
      v_left := v_left || jsonb_build_object('product_id', r.product_id, 'name', r.name, 'unit_label', r.unit_label, 'bought_at', v_last, 'quantity', r.quantity);
      continue;
    end if;
    -- In stock here, or a similar item: another size first, then the same shelf (the nearest price).
    v_pick := null;
    v_price := core.notify_price_here(p_store_id, r.product_id);
    if v_price is not null then
      v_pick := r.product_id;
    else
      v_pick := core.notify_item_product(p_store_id, r.item_key, r.product_id);
      if v_pick is not null and v_veg = 'hide' and (select core.veg_not(p.is_veg, p.category_id, v_free) from public.products p where p.id = v_pick) then
        v_pick := null;
      end if;
      if v_pick is null then
        select p.id into v_pick
          from public.inventory i join public.products p on p.id = i.product_id
         where i.store_id = p_store_id and p.category_id = r.category_id and p.id <> r.product_id and not (p.id = any (v_used))
           and i.listed and public.available(i) > 0 and p.is_active and p.orderable and not p.is_basin and core.has_photo(p.images)
           and (v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free))
         order by (v_veg = 'bottom' and core.veg_not(p.is_veg, p.category_id, v_free)), (p.unit_label = r.unit_label) desc,
                  abs(coalesce(i.price_override, p.price) - coalesce((select pp.price from public.products pp where pp.id = r.product_id), 0))
         limit 1;
      end if;
      v_price := core.notify_price_here(p_store_id, v_pick);
    end if;
    if v_pick is null or v_price is null or v_pick = any (v_used) then
      v_missing := v_missing || jsonb_build_object('product_id', r.product_id, 'name', r.name, 'unit_label', r.unit_label);
      continue;
    end if;
    if v_budget is not null and v_total + v_price * r.quantity > v_budget then
      v_over := v_over || jsonb_build_object('product_id', v_pick, 'name', r.name, 'unit_label', r.unit_label, 'quantity', r.quantity);
      continue;
    end if;
    v_lines := v_lines || jsonb_strip_nulls(jsonb_build_object(
                 'product_id', v_pick, 'quantity', r.quantity, 'from', r.src,
                 'similar_for', case when v_pick <> r.product_id then jsonb_build_object('product_id', r.product_id, 'name', r.name, 'unit_label', r.unit_label) end));
    v_used := v_used || v_pick;
    v_total := v_total + v_price * r.quantity;
  end loop;
  -- Seasonal extras (not in the total): a dated topic that is on today, and a festival coming.
  for w in
    select x.word, t.name as why
      from public.notify_topics t cross join lateral unnest(t.extra_words) x(word)
     where t.status = 'on' and t.occasion = 'dates' and core.notify_in_dates(v_day, t.date_from, t.date_to)
    union all
    select y.word, f.name
      from (select f2.id, f2.name from public.festivals f2 join public.festival_dates fd on fd.festival_id = f2.id
             where f2.active and fd.day between v_day and v_day + s.festival_days order by fd.day limit 1) f
      cross join lateral (select fi.words[1] as word from public.festival_items fi
                           where fi.festival_id = f.id and not fi.optional and cardinality(fi.words) > 0 order by fi.sort_order limit 4) y
  loop
    exit when jsonb_array_length(v_extras) >= 4;
    select p.id into v_extra
      from public.products p join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where core.dish_product_words(p.name, p.tags) @@ core.dish_tsquery(core.dish_words(w.word))
       and i.listed and public.available(i) > 0 and p.is_active and p.orderable and not p.is_basin and core.has_photo(p.images)
       and not (p.id = any (v_used))
       and (v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free))
     order by (v_veg = 'bottom' and core.veg_not(p.is_veg, p.category_id, v_free)), coalesce(i.price_override, p.price), p.name limit 1;
    continue when v_extra is null;
    v_extras := v_extras || jsonb_build_object('product_id', v_extra, 'quantity', 1, 'why', w.why);
    v_used := v_used || v_extra;
  end loop;
  return jsonb_build_object('lines', v_lines, 'left_out', v_left, 'over_budget', v_over, 'unavailable', v_missing, 'extras', v_extras,
                            'total', v_total, 'budget', v_budget, 'people', v_plan.people, 'saved', v_plan.user_id is not null,
                            'section', v_section, 'month', to_char(v_day, 'FMMonth YYYY'));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 16. The monthly plan's suggestions (ration_plan_suggest, latest 0149)
-- ---------------------------------------------------------------------------------------------
create or replace function public.ration_plan_suggest(p_store_id uuid, p_budget bigint, p_people integer,
                                                      p_grain text default null, p_food text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_budget bigint := nullif(greatest(coalesce(p_budget, 0), 0), 0);
  v_left bigint := coalesce(nullif(greatest(coalesce(p_budget, 0), 0), 0), 9000000000000000000);
  v_people integer := least(greatest(coalesce(p_people, 1), 1), 20);
  v_grain text := case when p_grain in ('rice', 'wheat', 'both') then p_grain end;
  v_food text := case when p_food in ('veg', 'egg', 'non_veg') then p_food end;
  v_items jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  v_for text := ' for ' || v_people || case when v_people = 1 then ' person' else ' people' end;
  st public.ration_staples;
  c record;
  u record;
  v_amount numeric;
  v_packs integer;
  -- veg build (0180): hidden non-veg is never suggested (the plan's own question decides the staples otherwise).
  v_veg text := core.veg_mode(v_uid, p_store_id);
  v_free uuid[] := core.veg_no_food();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return jsonb_build_object('items', '[]'::jsonb, 'left_out', '[]'::jsonb, 'total', 0, 'budget', v_budget);
  end if;
  for st in select * from public.ration_staples s where s.active and core.staple_for_food(s.food, v_food) order by s.priority, s.label loop
    v_amount := core.staple_per_person(st, v_grain);
    -- Candidates in the staple's category (or its shelves), in stock here: the customer's usual first, then value.
    select x.* into c from (
      select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price, ua.amount,
             (select count(*) from public.real_delivered_orders(now() - interval '180 days') o join public.order_items oi on oi.order_id = o.id
               where o.user_id = v_uid and oi.product_id = p.id) as mine
        from public.products p
        join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
        cross join lateral public.unit_amount(p.unit_label) ua
       where p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
         and not (p.id = any (v_used))
         and exists (select 1 from public.categories cat
                      where cat.slug = st.category_slug
                        and (p.category_id = cat.id or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = cat.id)))
         and (st.name_like is null or p.name ilike '%' || st.name_like || '%')
         and (v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free))
    ) x
    order by (x.mine > 0) desc, x.mine desc, x.price::numeric / x.amount, x.price
    limit 1;
    if not found then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Not in stock here'));
      continue;
    end if;
    v_packs := greatest(1, ceil(v_amount * v_people / c.amount)::int);
    if c.price * v_packs > v_left then
      v_packs := (v_left / c.price)::int;
    end if;
    if v_packs < 1 then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Over the budget'));
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', c.id, 'name', c.name, 'unit', c.unit_label, 'price', c.price, 'quantity', v_packs,
                 'reason', st.label || v_for));
    v_used := v_used || c.id;
    v_left := v_left - c.price * v_packs;
  end loop;
  -- Other things the customer buys every month (the choice comes from their buying; the words do not say so).
  for u in
    select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price,
           ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata'))))::int as per_month,
           count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) as months
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where o.user_id = v_uid and p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and not (p.id = any (v_used))
       and (v_veg <> 'hide' or not core.veg_not(p.is_veg, p.category_id, v_free))
     group by p.id, p.name, p.unit_label, i.price_override, p.price
    having count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) >= 2
     order by months desc, sum(oi.quantity) desc
     limit 20
  loop
    continue when u.price * u.per_month > v_left;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', u.id, 'name', u.name, 'unit', u.unit_label, 'price', u.price, 'quantity', least(u.per_month, 20),
                 'reason', 'For the month'));
    v_left := v_left - u.price * least(u.per_month, 20);
  end loop;
  return jsonb_build_object('items', v_items, 'left_out', v_out,
                            'total', coalesce((select sum((x->>'price')::bigint * (x->>'quantity')::int) from jsonb_array_elements(v_items) x), 0),
                            'budget', v_budget);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 17. Reminders (core.notify_plan, latest 0154)
-- ---------------------------------------------------------------------------------------------
-- A household customer's items in the window: veg first, or only veg (Business buyers: as before).
create or replace function core.notify_plan(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_day date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_dow integer := extract(dow from p_now at time zone 'Asia/Kolkata')::integer;
  v_wk_start timestamp;
  v_wk_end timestamp;
  v_weekend boolean;
  v_fest record;
  v_cooking boolean := false;
  m public.notify_admin_messages%rowtype;
  c record;
  t public.notify_topics%rowtype;
  ph record;
  v_last public.notify_sends%rowtype;
  v_items jsonb;
  v_cand jsonb;
  v_groups text[];
  v_store_groups text[];
  v_occ text;
  v_extra jsonb;
  v_used timestamptz;
  v_best jsonb;
  v_best_used timestamptz;
  v_best_order integer;
  v_names text[];
  v_q text;
  v_n integer := 0;
  v_k integer;
  v_dish uuid;
  v_dish_name text;
  -- veg build (0180): each household customer's Vegetarian home choice.
  v_veg text;
  v_free uuid[] := core.veg_no_food();
begin
  select * into s from public.notify_settings where id;
  -- Queued and never delivered for two hours: its moment has passed.
  update public.notify_sends set status = 'dropped', error = coalesce(error, 'not delivered in time')
   where status = 'queued' and planned_at < p_now - interval '2 hours';
  if not s.is_on then
    return 0;
  end if;

  -- Admin messages: each customer once, when their store is open; finished after a day.
  for m in select * from public.notify_admin_messages where status in ('scheduled', 'sending') and send_at <= p_now order by send_at loop
    if p_now > m.send_at + interval '24 hours' then
      update public.notify_admin_messages set status = 'sent', finished_at = p_now where id = m.id;
      continue;
    end if;
    insert into public.notify_sends (user_id, store_id, admin_message_id, hook, occasion, title, body, opens, planned_at)
    select a.user_id, a.store_id, m.id, 'admin', 'admin:' || m.id, 'RationMart', m.body, m.opens, p_now
      from core.notify_message_audience(m.id) a
     where (not s.store_hours_only or core.notify_store_open(a.store_id, p_now))
       and not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id);
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
    update public.notify_admin_messages
       set status = case when exists (select 1 from core.notify_message_audience(m.id) a
                                        where not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id))
                         then 'sending' else 'sent' end,
           finished_at = case when exists (select 1 from core.notify_message_audience(m.id) a
                                             where not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id))
                              then null else p_now end
     where id = m.id;
  end loop;

  -- The occasions now.
  v_wk_start := (v_day - ((v_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_from;
  if v_wk_start > v_local then
    v_wk_start := v_wk_start - interval '7 days';
  end if;
  v_wk_end := (v_wk_start::date + ((s.weekend_to_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_to;
  if v_wk_end <= v_wk_start then
    v_wk_end := v_wk_end + interval '7 days';
  end if;
  v_weekend := v_local >= v_wk_start and v_local < v_wk_end;
  select f.id, f.name, fd.day into v_fest
    from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
   where f.active and fd.day between v_day and v_day + s.festival_days
   order by fd.day limit 1;
  select coalesce(bool_or(tp.time_from is null or (v_time >= tp.time_from and v_time < tp.time_to)), false) into v_cooking
    from public.notify_topics tp where tp.occasion = 'cooking' and tp.status = 'on';

  -- What each store has in stock, by item group (a phrase naming foods only where they are in).
  drop table if exists pg_temp.notify_tmp_store_groups;
  create temp table notify_tmp_store_groups on commit drop as
    select i.store_id, cg.group_key
      from public.inventory i
      join public.products p on p.id = i.product_id and p.is_active and p.orderable and not p.is_basin
      join core.notify_category_groups() cg on cg.category_id = p.category_id
     where i.listed and public.available(i) > 0
     group by i.store_id, cg.group_key;
  -- The recipe book's main ingredients as items (cooking ideas), only when a cooking topic applies now.
  drop table if exists pg_temp.notify_tmp_dishes;
  create temp table notify_tmp_dishes (dish_id uuid, name text, item_key text) on commit drop;
  if v_cooking then
    insert into notify_tmp_dishes
    select distinct d.id, d.name, case when g.id is not null then 'g:' || g.id::text else 'p:' || p.id::text end
      from core.dish_spec_matches(array(
             select row(di.id::text, di.words, di.category_slug, di.not_words, di.per_person, di.unit, di.keeps_days, false)::core.dish_spec
               from public.dish_ingredients di join public.dishes d2 on d2.id = di.dish_id
              where d2.active and not di.optional and not di.basic)) mt
      join public.dish_ingredients di on di.id::text = mt.key
      join public.dishes d on d.id = di.dish_id
      join public.products p on p.id = mt.product_id
      left join public.product_groups g on g.id = p.group_id and g.status = 'ok';
  end if;

  -- b2bhome build (0154): households from their household buying (as before), then business buyers from their
  -- own Business items, each with the topics written for them.
  for c in select a.user_id, a.store_id, 'household' as audience from core.notify_audience() a
           union all
           select b.user_id, b.store_id, 'business' from core.notify_b2b_audience() b where b.store_id is not null loop
    continue when s.store_hours_only and not core.notify_store_open(c.store_id, p_now);
    select * into v_last from public.notify_sends x
     where x.user_id = c.user_id and x.status in ('queued', 'sent') order by x.planned_at desc limit 1;
    continue when v_last.id is not null and v_last.planned_at > p_now - make_interval(hours => s.min_gap_hours);
    v_veg := case when c.audience = 'household' then core.veg_mode(c.user_id) else 'off' end;

    -- The open window items, in stock at the store, the soonest due first (a business: its own learnt
    -- Business items, never its type's estimate).
    if c.audience = 'business' then
      select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                   'opened', h.window_opens_at) order by h.due_at), '[]'::jsonb)
        into v_items
        from public.b2b_item_patterns h
        cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
       where h.user_id = c.user_id and h.source = 'own' and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
         and x.pid is not null;
    else
      -- veg build (0180): a vegetarian home's veg items first (named and opened first), or only veg items.
      select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                   'opened', h.window_opens_at)
                                order by (v_veg = 'bottom' and core.veg_not(vp.is_veg, vp.category_id, v_free)), h.due_at), '[]'::jsonb)
        into v_items
        from public.notify_habits h
        cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
        left join public.products vp on vp.id = x.pid
       where h.user_id = c.user_id and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
         and x.pid is not null
         and (v_veg <> 'hide' or not core.veg_not(vp.is_veg, vp.category_id, v_free));
    end if;
    v_store_groups := array(select g.group_key from notify_tmp_store_groups g where g.store_id = c.store_id);
    v_best := null;

    for t in select * from public.notify_topics tp where tp.status = 'on' and tp.audience = c.audience order by tp.sort_order, tp.key loop
      v_occ := null;
      v_cand := null;
      v_extra := '{}'::jsonb;
      case t.occasion
        when 'month' then
          if extract(day from v_day) <= s.month_days then
            v_occ := 'month:' || to_char(v_day, 'YYYY-MM');
            v_cand := '[]'::jsonb;
          end if;
        when 'morning' then
          if v_time >= s.morning_from and v_time < s.morning_to then
            v_occ := 'morning:' || v_day;
          end if;
        when 'weekend' then
          if v_weekend then
            v_occ := 'weekend:' || v_wk_start::date;
          end if;
        when 'dates' then
          if core.notify_in_dates(v_day, t.date_from, t.date_to) and (t.time_from is null or (v_time >= t.time_from and v_time < t.time_to)) then
            v_occ := t.key || ':' || to_char(v_day, 'IYYY-IW');
          end if;
        when 'festival' then
          if v_fest.id is not null then
            v_occ := 'festival:' || v_fest.id || ':' || v_fest.day;
            v_extra := jsonb_build_object('festival_id', v_fest.id, 'festival', v_fest.name);
          end if;
        when 'store_news' then
          -- New stock at the store since the window opened (today at most) for a window item.
          v_occ := 'store_news:' || v_day;
          select coalesce(jsonb_agg(x), '[]'::jsonb) into v_cand
            from jsonb_array_elements(v_items) x
           where exists (select 1 from public.stock_movements sm join public.products mp on mp.id = sm.product_id
                          where sm.store_id = c.store_id and sm.kind in ('intake', 'transfer_in') and sm.quantity > 0
                            and sm.created_at >= greatest((x->>'opened')::timestamptz, p_now - interval '24 hours') and sm.created_at <= p_now
                            and case when left(x->>'key', 2) = 'g:' then mp.group_id = substr(x->>'key', 3)::uuid
                                     else mp.id = substr(x->>'key', 3)::uuid end);
        when 'cooking' then
          if t.time_from is null or (v_time >= t.time_from and v_time < t.time_to) then
            select d.dish_id, d.name, jsonb_agg(x) as items into v_dish, v_dish_name, v_cand
              from notify_tmp_dishes d
              join jsonb_array_elements(v_items) x on x->>'key' = d.item_key
              join public.dishes dd on dd.id = d.dish_id
             where v_veg <> 'hide' or dd.is_veg
             group by d.dish_id, d.name, dd.is_veg
             order by (v_veg = 'bottom' and not dd.is_veg), count(*) desc, d.name limit 1;
            if v_cand is not null then
              v_occ := 'cooking:' || to_char(v_day, 'IYYY-IW');
              v_extra := jsonb_build_object('dish_id', v_dish, 'dish', v_dish_name);
            end if;
          end if;
      end case;
      continue when v_occ is null;
      if v_cand is null then
        v_cand := v_items;
      end if;
      -- Only the item groups the topic may mention.
      if cardinality(t.mentions) > 0 then
        select coalesce(jsonb_agg(x), '[]'::jsonb) into v_cand from jsonb_array_elements(v_cand) x where x->>'group' = any (t.mentions);
      end if;
      if not s.group_items and jsonb_array_length(v_cand) > 1 then
        v_cand := jsonb_build_array(v_cand->0);
      end if;
      -- A reason about this customer's items, except the month (for everyone).
      continue when t.occasion <> 'month' and jsonb_array_length(v_cand) = 0;
      continue when s.no_same_hook and v_last.hook = t.key;
      continue when (select count(*) from public.notify_sends x
                      where x.user_id = c.user_id and x.occasion = v_occ and x.status in ('queued', 'sent')) >= s.per_occasion;
      v_groups := array(select distinct x->>'group' from jsonb_array_elements(v_cand) x where x->>'group' is not null);
      -- An approved sentence that is true here: its words can be filled, and the foods it names are in
      -- (for store news: in today's new stock); the one this customer had least, never the last one.
      select p.* into ph
        from public.notify_phrases p
       where p.topic_id = t.id and p.status = 'approved'
         and (position('{festival}' in p.body) = 0 or v_extra ? 'festival')
         and (position('{dish}' in p.body) = 0 or v_extra ? 'dish')
         and (position('{items}' in p.body) = 0 or cardinality(v_groups) > 0)
         and (cardinality(p.names) = 0
              or (t.occasion = 'store_news' and p.names <@ v_groups)
              or (t.occasion <> 'store_news' and p.names <@ v_store_groups and (t.occasion = 'month' or p.names && v_groups)))
       order by (select count(*) from public.notify_sends x where x.user_id = c.user_id and x.phrase_id = p.id),
                (p.id is not distinct from v_last.phrase_id), p.created_at, p.body
       limit 1;
      continue when not found;
      select max(x.planned_at) into v_used from public.notify_sends x where x.user_id = c.user_id and x.hook = t.key;
      if v_best is null or coalesce(v_used, '-infinity') < coalesce(v_best_used, '-infinity')
         or (coalesce(v_used, '-infinity') = coalesce(v_best_used, '-infinity') and t.sort_order < v_best_order) then
        v_best := jsonb_build_object('topic', t.id, 'hook', t.key, 'opens', t.opens, 'occasion', v_occ, 'items', v_cand, 'groups', to_jsonb(v_groups),
                                     'extra', v_extra, 'phrase', ph.id, 'body', ph.body, 'names', to_jsonb(ph.names));
        v_best_used := v_used;
        v_best_order := t.sort_order;
      end if;
    end loop;
    continue when v_best is null;

    -- The words for {items}: the groups of the items, the soonest due first (three at most).
    v_names := array(select g.phrase
                       from (select x->>'group' as gk, min(o) as o from jsonb_array_elements(v_best->'items') with ordinality e(x, o)
                              where x->>'group' is not null group by x->>'group') q
                       join public.notify_item_groups g on g.key = q.gk
                      order by q.o limit 3);
    -- The word a tap searches for: the first food the sentence names, else the first item's group.
    select g.search_word into v_q
      from public.notify_item_groups g
     where g.key = coalesce((select n from jsonb_array_elements_text(v_best->'names') n limit 1),
                            (select x->>'group' from jsonb_array_elements(v_best->'items') x where x->>'group' is not null limit 1));
    insert into public.notify_sends (user_id, store_id, topic_id, phrase_id, hook, occasion, item_keys, product_ids, title, body, opens, planned_at)
    values (c.user_id, c.store_id, (v_best->>'topic')::uuid, (v_best->>'phrase')::uuid, v_best->>'hook', v_best->>'occasion',
            array(select x->>'key' from jsonb_array_elements(v_best->'items') x),
            array(select (x->>'product')::uuid from jsonb_array_elements(v_best->'items') x limit 8),
            'RationMart',
            core.notify_fill(v_best->>'body', core.notify_join(v_names), v_best->'extra'->>'festival', v_best->'extra'->>'dish'),
            case v_best->>'opens'
              when 'monthly' then jsonb_build_object('kind', 'monthly')
              when 'festival' then jsonb_build_object('kind', 'festival', 'festival_id', v_best->'extra'->>'festival_id')
              when 'dish' then jsonb_build_object('kind', 'dish', 'dish_id', v_best->'extra'->>'dish_id')
              else jsonb_strip_nulls(jsonb_build_object('kind', 'search', 'q', v_q,
                     'ready', to_jsonb(array(select x->>'product' from jsonb_array_elements(v_best->'items') x limit 8))))
            end
            -- A business's message opens the Business section at its shop.
            || case when c.audience = 'business' then jsonb_build_object('section', 'b2b') else '{}'::jsonb end,
            p_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
