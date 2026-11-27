-- 0118: the data behind the home rows (the customer redesign, build "discover").
--
-- Every row is built from real orders, prices and stock by fixed rules the owner sets in Console >
-- Settings > Home rows (not AI: counts and thresholds, nothing applied to money or stock). Each row
-- returns only products listed and in stock at the customer's store, with a photo, as product cards
-- (price, MRP, size, photos, slug: the same fields the apps' Product has), and returns nothing when it
-- has too few items to fill a row ("never empty": the row hides itself).
--
--  1. Because you bought X / People also bought   discover_pairs (nightly: products in the same
--     delivered orders at a store, last 90 days, at least "pair_min_orders" orders together);
--     because_you_bought(store), people_also_bought(store, product). X's own sizes are left out.
--  2. Combos people here buy together             discover_combos (nightly: sets of 2 to 4 products in
--     the same delivered orders, last 60 days, at least "combo_min_orders" orders; only the largest
--     sets; each item at its most common quantity; a name from combo_names, matched by categories,
--     else "Often bought together"); combos(store) with the total at today's prices. "Add all" is
--     the apps' own add-to-cart (the cart lives in the apps, not in the database).
--  3. Trending near you                           discover_trending (nightly: orders this week against
--     the weekly average of the 4 weeks before); trending(store) with the reason in plain words.
--  4. Deals today                                 deals_today(store): real discounts on MRP, biggest
--     first; "Lowest in 30 days" only when price_changes (0078) prove it (core.lowest_in_30_days).
--  5. Packed today / fresh                        fresh_today(store): fresh items (a freshness promise
--     category or a short shelf life) with what the data backs: loose items are packed for each
--     order, the date the batch sold first arrived, and its best before.
--  6. Brands you buy                              brands_you_buy(store).
--  7. Recently viewed                             product_views (latest 50 per customer),
--     record_product_view(slug), recently_viewed(store), clear_product_views(); in "What RationMart
--     remembers" (customer_memory) and cleared with the shopping history; erased with the account
--     (core.account_erase erases every table pointing to the person by user_id).
--  8. Request a product                           product_requests, request_product(words),
--     my_product_requests(); Console > Product requests: admin_product_requests,
--     admin_mark_product_requests (marked added with a product: "It's in" to each customer, once).
--  9. Your savings                                customer_savings(period), customer_summary().
-- 10. Today for you                               top_up_suggestions(store): the customer's usual items
--     that are due (basket_suggestions' rule, 0108).
-- 11. Notification preferences                    notification_prefs, notification_prefs_get / _set;
--     notify-order skips order-status pushes when order updates are off; core.offers_due for an
--     offers sender (none exists yet: see the report).
-- 12. One-tap rating of the last order            last_order_to_rate(), rate_last_order(good, note)
--     through customer_rate_order (0054: order_ratings); admin_order_feedback for the Console order page.
-- 13. Settings                                    home_row_settings, combo_names (Console > Settings >
--     Home rows), admin functions, the nightly job (run_discover_nightly, schedule_discover_job).
--
-- Replaced (from their latest definitions): public.customer_memory (0054), public.customer_clear_shopping_history (0038).
-- As in 0062, nothing here is open without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.home_row_settings (
  id boolean primary key default true check (id),
  -- Rows on or off (off: the row's function returns nothing).
  because_on boolean not null default true,
  combos_on boolean not null default true,
  trending_on boolean not null default true,
  deals_on boolean not null default true,
  fresh_on boolean not null default true,
  brands_on boolean not null default true,
  recent_on boolean not null default true,
  top_up_on boolean not null default true,
  -- Bought together (because you bought, people also bought): orders together, last 90 days.
  pair_min_orders integer not null default 3 check (pair_min_orders between 2 and 1000),
  -- Combos: orders with the whole set, last 60 days.
  combo_min_orders integer not null default 3 check (combo_min_orders between 2 and 1000),
  -- Trending: orders this week, and how many times the weekly average of the 4 weeks before.
  trend_min_orders integer not null default 5 check (trend_min_orders between 1 and 1000),
  trend_ratio numeric(4,1) not null default 2.0 check (trend_ratio between 1.2 and 20),
  -- "Morning favourite here": this share of the week's orders placed 6 to 11 am India time.
  morning_share_pct integer not null default 60 check (morning_share_pct between 50 and 100),
  -- Deals: at least this % off MRP.
  deal_min_pct integer not null default 5 check (deal_min_pct between 1 and 90),
  -- Fresh: a freshness promise category, or a shelf life of at most this many days.
  fresh_shelf_days integer not null default 7 check (fresh_shelf_days between 1 and 60),
  -- Items per row, and the fewest that make a row worth showing.
  row_items integer not null default 10 check (row_items between 3 and 30),
  row_min_items integer not null default 3 check (row_min_items between 1 and 10),
  refreshed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (row_min_items <= row_items)
);
insert into public.home_row_settings default values;
alter table public.home_row_settings enable row level security;  -- read through the functions below
revoke all on table public.home_row_settings from public, anon, authenticated;
grant select on table public.home_row_settings to service_role;
comment on table public.home_row_settings is 'Owner''s settings for the home rows (0118): rows on or off, minimum orders, the trending ratio, items per row.';

-- Combo names: a combo whose every item sits under one of the listed categories (or their shelves)
-- takes the first matching name; otherwise "Often bought together".
create table public.combo_names (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(name) between 2 and 40),
  category_slugs text[] not null check (cardinality(category_slugs) between 1 and 30),
  sort_order integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.combo_names enable row level security;
revoke all on table public.combo_names from public, anon, authenticated;
grant select on table public.combo_names to service_role;
insert into public.combo_names (name, category_slugs, sort_order) values
  ('Breakfast basket', array['dairy-bread-eggs', 'dry-fruits-cereals', 'sauces-spreads', 'bakery-biscuits-rusks-wafers'], 10),
  ('Chai time', array['tea-coffee-milk-drinks', 'bakery-biscuits', 'dairy-bread-eggs-milk'], 20),
  ('Fresh veggies', array['vegetables-fruits'], 30),
  ('Kitchen staples', array['atta-rice-dal', 'oil-ghee-masala'], 40),
  ('Snack time', array['chips-namkeen', 'drinks-juices', 'sweets-chocolates'], 50),
  ('Cleaning kit', array['cleaners-repellents'], 60),
  ('Bath and care', array['bath-body', 'hair', 'skin-face'], 70);

create trigger log_setting_change after update on public.home_row_settings
  for each row execute function core.log_setting_change('home_rows');
create trigger log_setting_change after insert or update or delete on public.combo_names
  for each row execute function core.log_setting_change('combo_names', 'name');

create or replace function core.home_rows()
returns public.home_row_settings language sql stable security definer set search_path = public as $$
  select s from public.home_row_settings s where s.id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Product cards: what a customer may see and buy at the store now
-- ---------------------------------------------------------------------------------------------
-- The ids in the given order, kept only when listed and in stock at the store, active, orderable,
-- with a photo (0108), not a basin, and the store is one the caller may see (0099). The card has
-- the apps' Product fields (catalog.ts), so the screens show it as any product card.
create or replace function core.discover_cards(p_store_id uuid, p_ids uuid[])
returns table (product_id uuid, n integer, price bigint, available integer, card jsonb)
language sql stable security definer set search_path = public as $$
  select p.id, u.n::integer, coalesce(i.price_override, p.price), least(public.available(i), 50),
         jsonb_build_object(
           'id', p.id, 'slug', p.slug, 'name', p.name, 'description', p.description, 'unit_label', p.unit_label,
           'mrp', p.mrp, 'price', coalesce(i.price_override, p.price), 'images', to_jsonb(p.images), 'is_veg', p.is_veg,
           'category_id', p.category_id, 'brand_name', b.name, 'available', least(public.available(i), 50), 'listed', true,
           'orderable', p.orderable, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count)
    from unnest(coalesce(p_ids, '{}')) with ordinality u(id, n)
    join public.products p on p.id = u.id
    join public.inventory i on i.store_id = p_store_id and i.product_id = p.id
    left join public.brands b on b.id = p.brand_id
   where p_store_id is not null and public.can_see_store(p_store_id)
     and i.listed and public.available(i) > 0
     and p.is_active and p.orderable and not p.is_basin and not p.admin_hidden and core.has_photo(p.images);
$$;

-- The first p_limit cards of the ids (in their order), one per id.
create or replace function core.discover_row(p_store_id uuid, p_ids uuid[], p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(y.card order by y.n), '[]'::jsonb)
    from (select x.n, x.card
            from (select distinct on (c.product_id) c.n, c.card from core.discover_cards(p_store_id, p_ids) c order by c.product_id, c.n) x
           order by x.n
           limit greatest(coalesce(p_limit, 0), 0)) y;
$$;

-- A logged-in customer asking about a store they may see.
create or replace function core.discover_caller(p_store_id uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return auth.uid();
end;
$$;

-- Suggestions from the customer's own orders (Account > What RationMart remembers: off = only general ones).
create or replace function core.discover_personal(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_uid is not null and coalesce((select personal_suggestions from public.customer_preferences where user_id = p_uid), true);
$$;

-- What the screens need to know: which rows are on, items per row.
create or replace function public.home_row_switches()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('because', s.because_on, 'combos', s.combos_on, 'trending', s.trending_on, 'deals', s.deals_on,
                            'fresh', s.fresh_on, 'brands', s.brands_on, 'recent', s.recent_on, 'top_up', s.top_up_on,
                            'row_items', s.row_items, 'row_min_items', s.row_min_items)
    from public.home_row_settings s where s.id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The prepared tables (nightly) and their refresh
-- ---------------------------------------------------------------------------------------------
create table public.discover_pairs (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  other_id uuid not null references public.products (id) on delete cascade,
  orders integer not null check (orders > 0),
  primary key (store_id, product_id, other_id)
);
create index discover_pairs_rank on public.discover_pairs (store_id, product_id, orders desc);

create table public.discover_combos (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_ids uuid[] not null check (cardinality(product_ids) between 2 and 4),
  quantities integer[] not null,
  orders integer not null check (orders > 0),
  name text not null,
  check (cardinality(quantities) = cardinality(product_ids))
);
create index discover_combos_store on public.discover_combos (store_id, orders desc);

create table public.discover_trending (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  week_orders integer not null,
  base_orders integer not null,           -- orders in the 4 weeks before
  ratio numeric,                          -- null: none in the 4 weeks before
  morning boolean not null default false,
  reason text not null,
  primary key (store_id, product_id)
);

alter table public.discover_pairs enable row level security;     -- read through the row functions
alter table public.discover_combos enable row level security;
alter table public.discover_trending enable row level security;
revoke all on table public.discover_pairs, public.discover_combos, public.discover_trending from public, anon, authenticated;
grant select on table public.discover_pairs, public.discover_combos, public.discover_trending to service_role;

-- A combo's name: the first active combo name whose categories hold every item (its own category or
-- any shelf it is on, and their parents); otherwise "Often bought together".
create or replace function core.combo_name(p_ids uuid[])
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id as start, c.id, c.parent_id, c.slug, 0 as depth from public.categories c
    union all
    select up.start, c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  ), cats as (
    select p.id as pid, p.category_id as cid from public.products p where p.id = any (p_ids)
    union
    select pc.product_id, pc.category_id from public.product_categories pc where pc.product_id = any (p_ids)
  ), slugs as (
    select cats.pid, up.slug from cats join up on up.start = cats.cid
  )
  select coalesce((select n.name from public.combo_names n
                    where n.active
                      and not exists (select 1 from unnest(p_ids) x(pid)
                                       where not exists (select 1 from slugs s where s.pid = x.pid and s.slug = any (n.category_slugs)))
                    order by n.sort_order, n.id limit 1),
                  'Often bought together');
$$;

-- The rhythm behind the trending reason: "3× more this week" (whole times from 2 up, else one
-- decimal, always rounded down so it never says more than the data); without orders in the 4 weeks
-- before, "Morning favourite here" when most orders came in the morning, else "Popular here this week".
create or replace function core.trend_reason(p_ratio numeric, p_morning boolean)
returns text language sql immutable as $$
  select case
    when p_ratio is null then case when p_morning then 'Morning favourite here' else 'Popular here this week' end
    when p_ratio >= 2 then floor(p_ratio)::int || '× more this week'
    else trim(to_char(floor(p_ratio * 10) / 10, 'FM90.0')) || '× more this week'
  end;
$$;

-- Builds the three tables for one store (or every store). Serves only: nothing in money, stock,
-- orders or prices changes. Run nightly, after a threshold changes, and from Console > Settings >
-- Home rows ("Refresh now").
create or replace function core.discover_refresh(p_store_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  k integer;
  v_pairs integer;
  v_combos integer;
  v_trending integer;
begin
  -- 1. Bought together: last 90 days.
  delete from public.discover_pairs where p_store_id is null or store_id = p_store_id;
  insert into public.discover_pairs (store_id, product_id, other_id, orders)
  with base as (
    select distinct o.store_id, o.id as order_id, oi.product_id
      from public.real_delivered_orders(now() - interval '90 days') o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where p_store_id is null or o.store_id = p_store_id
  )
  select a.store_id, a.product_id, b.product_id, count(*)::integer
    from base a join base b on b.order_id = a.order_id and b.product_id <> a.product_id
   group by a.store_id, a.product_id, b.product_id
  having count(*) >= s.pair_min_orders;
  get diagnostics v_pairs = row_count;

  -- 2. Combos: last 60 days, orders of 2 to 40 different products (bigger ones are stock-ups, not sets).
  if to_regclass('pg_temp.discover_lines') is not null then drop table pg_temp.discover_lines; end if;
  if to_regclass('pg_temp.discover_orders') is not null then drop table pg_temp.discover_orders; end if;
  if to_regclass('pg_temp.discover_sets') is not null then drop table pg_temp.discover_sets; end if;
  create temp table discover_lines on commit drop as
    select o.store_id, o.id as order_id, oi.product_id, sum(oi.quantity)::integer as quantity
      from public.real_delivered_orders(now() - interval '60 days') o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where p_store_id is null or o.store_id = p_store_id
     group by o.store_id, o.id, oi.product_id;
  create temp table discover_orders on commit drop as
    select store_id, order_id, array_agg(product_id order by product_id) as items
      from pg_temp.discover_lines group by store_id, order_id
    having count(*) between 2 and 40;
  create temp table discover_sets (store_id uuid, items uuid[], orders integer) on commit drop;
  insert into pg_temp.discover_sets
  select a.store_id, array[a.product_id, b.product_id], count(*)::integer
    from pg_temp.discover_lines a
    join pg_temp.discover_lines b on b.order_id = a.order_id and b.product_id > a.product_id
    join public.products pa on pa.id = a.product_id
    join public.products pb on pb.id = b.product_id
   where a.order_id in (select order_id from pg_temp.discover_orders)
     -- Never two sizes of one product in a combo.
     and (pa.group_id is null or pb.group_id is distinct from pa.group_id)
   group by a.store_id, a.product_id, b.product_id
  having count(*) >= s.combo_min_orders;
  for k in 2..3 loop
    insert into pg_temp.discover_sets
    select x.store_id, x.items || c, count(*)::integer
      from pg_temp.discover_sets x
      join pg_temp.discover_orders o on o.store_id = x.store_id and o.items @> x.items
      cross join lateral unnest(o.items) c
     where cardinality(x.items) = k and c > x.items[k]
       and not exists (select 1 from public.products p1 join public.products p2 on p2.group_id = p1.group_id
                        where p1.id = c and p1.group_id is not null and p2.id = any (x.items))
     group by x.store_id, x.items, c
    having count(*) >= s.combo_min_orders;
  end loop;
  delete from public.discover_combos where p_store_id is null or store_id = p_store_id;
  insert into public.discover_combos (store_id, product_ids, quantities, orders, name)
  with kept as (
    -- Only the largest sets (no frequent set holds them).
    select x.*, row_number() over (partition by x.store_id order by x.orders desc, cardinality(x.items) desc, x.items) as r
      from pg_temp.discover_sets x
     where not exists (select 1 from pg_temp.discover_sets y
                        where y.store_id = x.store_id and cardinality(y.items) > cardinality(x.items) and y.items @> x.items)
  ), usual as (
    -- Each item's most common quantity in the orders holding the whole set (ties: the smaller).
    select q.store_id, q.items, q.orders, t.n, t.pid, mode() within group (order by l.quantity) as quantity
      from kept q
      cross join lateral unnest(q.items) with ordinality t(pid, n)
      join pg_temp.discover_orders o on o.store_id = q.store_id and o.items @> q.items
      join pg_temp.discover_lines l on l.order_id = o.order_id and l.product_id = t.pid
     where q.r <= 30
     group by q.store_id, q.items, q.orders, t.n, t.pid
  )
  select u.store_id, array_agg(u.pid order by u.n), array_agg(u.quantity order by u.n), u.orders, core.combo_name(u.items)
    from usual u group by u.store_id, u.items, u.orders;
  get diagnostics v_combos = row_count;

  -- 3. Trending: orders this week against the weekly average of the 4 weeks before (orders that went
  --    through, delivered or on their way).
  delete from public.discover_trending where p_store_id is null or store_id = p_store_id;
  insert into public.discover_trending (store_id, product_id, week_orders, base_orders, ratio, morning, reason)
  with lines as (
    select distinct o.store_id, o.id, oi.product_id, o.created_at >= now() - interval '7 days' as this_week,
           extract(hour from o.created_at at time zone 'Asia/Kolkata') between 6 and 10 as morning
      from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.created_at >= now() - interval '35 days'
       and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery', 'delivered')
       and (p_store_id is null or o.store_id = p_store_id)
  ), counted as (
    select l.store_id, l.product_id,
           count(*) filter (where l.this_week)::integer as week_orders,
           count(*) filter (where not l.this_week)::integer as base_orders,
           count(*) filter (where l.this_week and l.morning)::integer as morning_orders
      from lines l group by l.store_id, l.product_id
  ), rated as (
    select c.*, case when c.base_orders > 0 then round(c.week_orders / (c.base_orders / 4.0), 2) end as ratio,
           c.week_orders > 0 and c.morning_orders * 100 >= s.morning_share_pct * c.week_orders as is_morning
      from counted c
     where c.week_orders >= s.trend_min_orders
  ), ranked as (
    select r.*, row_number() over (partition by r.store_id order by r.ratio desc nulls first, r.week_orders desc, r.product_id) as n
      from rated r
     where r.ratio is null or r.ratio >= s.trend_ratio
  )
  select r.store_id, r.product_id, r.week_orders, r.base_orders, r.ratio, r.is_morning, core.trend_reason(r.ratio, r.is_morning)
    from ranked r where r.n <= 40;
  get diagnostics v_trending = row_count;

  update public.home_row_settings set refreshed_at = now() where id;
  return jsonb_build_object('pairs', v_pairs, 'combos', v_combos, 'trending', v_trending);
end;
$$;

-- The nightly job (a fixed schedule: allowed automation; it only prepares rows to show).
create or replace function public.run_discover_nightly()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return core.discover_refresh(null);
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_discover_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-discover-nightly', '52 20 * * *', 'select public.run_discover_nightly()');  -- 02:22 India time
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-discover-nightly', '52 20 * * *', 'select public.run_discover_nightly()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Because you bought X, and People also bought (product page)
-- ---------------------------------------------------------------------------------------------
-- Products often in the same orders as X at this store, most orders first; never X or its sizes.
create or replace function core.bought_with(p_store_id uuid, p_product_id uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(d.other_id order by d.orders desc, d.other_id), '{}')
    from public.discover_pairs d
    join public.products me on me.id = d.product_id
    join public.products o on o.id = d.other_id
   where d.store_id = p_store_id and d.product_id = p_product_id
     and (me.group_id is null or o.group_id is distinct from me.group_id)
     and d.orders >= (core.home_rows()).pair_min_orders;
$$;

-- Product page: [card + together_orders], or [] when fewer than a row's worth are in stock.
create or replace function public.people_also_bought(p_store_id uuid, p_product_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
begin
  perform core.discover_caller(p_store_id);
  if not s.because_on then
    return '[]'::jsonb;
  end if;
  v_items := core.discover_row(p_store_id, core.bought_with(p_store_id, p_product_id), least(coalesce(p_limit, s.row_items), s.row_items));
  if jsonb_array_length(v_items) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return (select jsonb_agg(c || jsonb_build_object('together_orders', d.orders) order by n)
            from jsonb_array_elements(v_items) with ordinality e(c, n)
            join public.discover_pairs d on d.store_id = p_store_id and d.product_id = p_product_id and d.other_id = (c->>'id')::uuid);
end;
$$;

-- Home: the customer's most recent notable purchase (delivered in the last 60 days: the newest order
-- first, then the item with the most bought-together products here, then the bigger line) whose row
-- fills. {product: {id, name, slug, unit_label, image}, items: [...]} or null.
create or replace function public.because_you_bought(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
  r record;
begin
  if not s.because_on or not core.discover_personal(v_uid) then
    return null;
  end if;
  for r in
    select oi.product_id, max(o.delivered_at) as at, max(oi.line_total) as spent,
           (select count(*) from public.discover_pairs d where d.store_id = p_store_id and d.product_id = oi.product_id) as partners
      from public.real_delivered_orders(now() - interval '60 days') o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid
     group by oi.product_id
     order by max(o.delivered_at) desc, 4 desc, max(oi.line_total) desc
     limit 15
  loop
    continue when r.partners < s.row_min_items;
    v_items := core.discover_row(p_store_id, core.bought_with(p_store_id, r.product_id), s.row_items);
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
-- 5. Combos people here buy together
-- ---------------------------------------------------------------------------------------------
-- [{id, name, orders, total, mrp_total, items: [card + quantity]}]: only combos whose every item is
-- in stock here at its usual quantity; the total at today's prices (no combo discount: a discount
-- would be a price change, which only a person makes).
create or replace function public.combos(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_out jsonb := '[]'::jsonb;
  v_items jsonb;
  c record;
  v_limit integer;
begin
  perform core.discover_caller(p_store_id);
  if not s.combos_on then
    return v_out;
  end if;
  v_limit := least(coalesce(p_limit, 8), 8, s.row_items);
  for c in select * from public.discover_combos d where d.store_id = p_store_id and d.orders >= s.combo_min_orders order by d.orders desc, d.id loop
    select jsonb_agg(x.card || jsonb_build_object('quantity', c.quantities[x.n]) order by x.n) into v_items
      from core.discover_cards(p_store_id, c.product_ids) x
     where x.available >= c.quantities[x.n];
    continue when coalesce(jsonb_array_length(v_items), 0) <> cardinality(c.product_ids);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', c.id, 'name', c.name, 'orders', c.orders, 'items', v_items,
      'total', (select sum((i->>'price')::bigint * (i->>'quantity')::int) from jsonb_array_elements(v_items) i),
      'mrp_total', (select sum((i->>'mrp')::bigint * (i->>'quantity')::int) from jsonb_array_elements(v_items) i)));
    exit when jsonb_array_length(v_out) >= v_limit;
  end loop;
  -- A row of one combo is not a row.
  if jsonb_array_length(v_out) < least(2, s.row_min_items) then
    return '[]'::jsonb;
  end if;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Trending near you
-- ---------------------------------------------------------------------------------------------
-- [card + reason, morning, week_orders]
create or replace function public.trending(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
begin
  perform core.discover_caller(p_store_id);
  if not s.trending_on then
    return '[]'::jsonb;
  end if;
  v_items := core.discover_row(p_store_id,
               (select array_agg(t.product_id order by t.ratio desc nulls first, t.week_orders desc, t.product_id)
                  from public.discover_trending t where t.store_id = p_store_id and t.week_orders >= s.trend_min_orders),
               least(coalesce(p_limit, s.row_items), s.row_items));
  if jsonb_array_length(v_items) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return (select jsonb_agg(c || jsonb_build_object('reason', t.reason, 'morning', t.morning, 'week_orders', t.week_orders) order by n)
            from jsonb_array_elements(v_items) with ordinality e(c, n)
            join public.discover_trending t on t.store_id = p_store_id and t.product_id = (c->>'id')::uuid);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Deals today and "Lowest in 30 days"
-- ---------------------------------------------------------------------------------------------
-- Whether today's price at the store is proved the lowest of the last 30 days by the price history
-- (0078 price_changes): the product is at least 30 days old; the history shows a higher price in
-- the 30 days (a real drop, not a price that never moved); and no price in the 30 days was lower.
-- A store's own price change is certain. RATION's price applies to the store only while it has no
-- price of its own: certain when the store has none now and has not changed it since, ruled out when
-- it has one now and has not changed it since, otherwise unsure. Unsure prices can only stop the
-- claim, never make it.
create or replace function core.lowest_in_30_days(p_store_id uuid, p_product_id uuid, p_price bigint)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := now() - interval '30 days';
  v_override bigint;
  v_last_store timestamptz;
  v_certain bigint[];
  v_all bigint[];
begin
  if p_price is null or coalesce((select created_at from public.products where id = p_product_id), now()) > v_since then
    return false;
  end if;
  select i.price_override into v_override from public.inventory i where i.store_id = p_store_id and i.product_id = p_product_id;
  if not found then
    return false;
  end if;
  select max(c.changed_at) into v_last_store from public.price_changes c
   where c.target = 'store' and c.store_id = p_store_id and c.product_id = p_product_id;
  with ev as (
    select c.price_before, c.price_after,
           case when c.target = 'store' then 'certain'
                when v_override is null and (v_last_store is null or c.changed_at > v_last_store) then 'certain'
                when v_override is not null and v_last_store is not null and c.changed_at > v_last_store then 'no'
                else 'unsure' end as kind
      from public.price_changes c
     where c.product_id = p_product_id and c.changed_at >= v_since
       and ((c.target = 'store' and c.store_id = p_store_id)
            or (c.target = 'ration_price' and (c.store_id is null or c.store_id = p_store_id)))
  ), prices as (
    select e.kind, x as price from ev e cross join lateral unnest(array[e.price_before, e.price_after]) x where x is not null and e.kind <> 'no'
  )
  select array_agg(price) filter (where kind = 'certain'), array_agg(price) into v_certain, v_all from prices;
  if v_certain is null then
    return false;
  end if;
  return p_price < (select max(x) from unnest(v_certain) x) and p_price <= (select min(x) from unnest(v_all) x);
end;
$$;

-- [card + off_pct, saving, lowest_in_30_days]: at least deal_min_pct off MRP, biggest first; one size
-- per product.
create or replace function public.deals_today(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_ids uuid[];
  v_items jsonb;
begin
  perform core.discover_caller(p_store_id);
  if not s.deals_on then
    return '[]'::jsonb;
  end if;
  select array_agg(x.id order by x.pct desc, x.saving desc, x.id) into v_ids from (select * from (
    select distinct on (coalesce(p.group_id, p.id)) p.id, (p.mrp - coalesce(i.price_override, p.price)) * 100.0 / p.mrp as pct,
           p.mrp - coalesce(i.price_override, p.price) as saving
      from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and i.listed and p.is_active and p.orderable and not p.is_basin
       and p.mrp > coalesce(i.price_override, p.price)
       and (p.mrp - coalesce(i.price_override, p.price)) * 100 >= s.deal_min_pct * p.mrp
       and public.available(i) > 0 and core.has_photo(p.images)
     order by coalesce(p.group_id, p.id), (p.mrp - coalesce(i.price_override, p.price)) * 100.0 / p.mrp desc, p.id) z
   order by z.pct desc, z.saving desc, z.id limit 120) x;
  v_items := core.discover_row(p_store_id, v_ids, least(coalesce(p_limit, s.row_items), s.row_items));
  if jsonb_array_length(v_items) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return (select jsonb_agg(c || jsonb_build_object(
                    'off_pct', floor(((c->>'mrp')::bigint - (c->>'price')::bigint) * 100.0 / (c->>'mrp')::bigint)::int,
                    'saving', (c->>'mrp')::bigint - (c->>'price')::bigint,
                    'lowest_in_30_days', core.lowest_in_30_days(p_store_id, (c->>'id')::uuid, (c->>'price')::bigint)) order by n)
            from jsonb_array_elements(v_items) with ordinality e(c, n));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Packed today / fresh
-- ---------------------------------------------------------------------------------------------
-- Fresh items in stock here: in a freshness promise category (0041) or with a shelf life of at most
-- fresh_shelf_days (the product's own, else its kind's, 0109). What the data backs, per item:
--   packed_for_order  a loose item, weighed and packed by the store for each order (true every day);
--   arrived_on        the day the batch sold first (earliest best before) reached the store, and
--   arrived_today     whether that is today (India time);
--   best_before       that batch's best before, when it has one;
--   shelf_life        "2 days from packing" from the shelf life.
-- Packed items carry no packing date in our data, so nothing here claims "packed today" for them.
create or replace function public.fresh_today(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
begin
  perform core.discover_caller(p_store_id);
  if not s.fresh_on then
    return '[]'::jsonb;
  end if;
  with recursive up as (
    select c.id as start, c.id, c.parent_id, c.slug, 0 as depth from public.categories c
    union all
    select up.start, c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  ), kinds as (
    select distinct on (up.start) up.start as category_id, r.days
      from up join public.shelf_life_rules r on r.category_slug = up.slug order by up.start, up.depth
  ), promised as (
    select distinct up.start as category_id from up join public.freshness_rules r on r.category_slug = up.slug
  ), cand as (
    select p.id, p.name, coalesce(p.shelf_life_days, k.days) as days, coalesce(g.kind = 'loose', false) as loose,
           case when g.kind = 'loose' then g.basin_product_id else p.id end as stock_id
      from public.inventory i
      join public.products p on p.id = i.product_id
      left join public.product_groups g on g.id = p.group_id
      left join kinds k on k.category_id = p.category_id
     where i.store_id = p_store_id and i.listed and p.is_active and p.orderable and not p.is_basin and core.has_photo(p.images)
       and public.available(i) > 0
       and (p.category_id in (select category_id from promised)
            or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id in (select category_id from promised))
            or coalesce(p.shelf_life_days, k.days) <= s.fresh_shelf_days)
  ), dated as (
    select c.*, b.received_at, b.expiry_date
      from cand c
      left join lateral (select sb.received_at, sb.expiry_date from public.stock_batches sb
                          where sb.store_id = p_store_id and sb.product_id = c.stock_id and sb.status = 'active' and sb.quantity_left > 0
                            and (sb.expiry_date is null or sb.expiry_date >= core.ist_today())
                          order by sb.expiry_date nulls last, sb.received_at limit 1) b on true
  ), facts as (
    select d.id, d.loose, d.days, d.expiry_date, (d.received_at at time zone 'Asia/Kolkata')::date as arrived_on, d.name
      from dated d
  ), card_rows as (
    select c.n, c.card, f.*
      from core.discover_cards(p_store_id, (select array_agg(f.id order by (f.arrived_on = core.ist_today()) desc nulls last, f.loose desc,
                                                                             f.expiry_date desc nulls last, f.name)
                                              from facts f)) c
      join facts f on f.id = c.product_id
     order by c.n
     limit least(coalesce(p_limit, s.row_items), s.row_items)
  )
  select jsonb_agg(r.card || jsonb_build_object('packed_for_order', r.loose, 'arrived_on', r.arrived_on,
                                                'arrived_today', coalesce(r.arrived_on = core.ist_today(), false),
                                                'best_before', r.expiry_date, 'shelf_life', core.shelf_life_text(r.days)) order by r.n)
    into v_items from card_rows r;
  if coalesce(jsonb_array_length(v_items), 0) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return v_items;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Brands you buy
-- ---------------------------------------------------------------------------------------------
-- [{id, name, slug, logo_url, orders, products: [two cards]}]: the customer's most bought brands
-- (delivered orders, last 180 days), each with two of its products in stock here (what they bought
-- first, then what sells most here). Brands with fewer than two in stock are left out.
create or replace function public.brands_you_buy(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_out jsonb := '[]'::jsonb;
  v_cards jsonb;
  v_limit integer := least(coalesce(p_limit, 6), 6, s.row_items);
  r record;
begin
  if not s.brands_on or not core.discover_personal(v_uid) then
    return v_out;
  end if;
  for r in
    select b.id, b.name, b.slug, b.logo_url, count(distinct o.id) as orders, max(o.delivered_at) as last_at
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
      join public.products p on p.id = oi.product_id
      join public.brands b on b.id = p.brand_id
     where o.user_id = v_uid
     group by b.id, b.name, b.slug, b.logo_url
     order by count(distinct o.id) desc, max(o.delivered_at) desc
     limit 15
  loop
    v_cards := core.discover_row(p_store_id,
                 (select array_agg(p.id order by
                            (select count(*) from public.real_delivered_orders(now() - interval '180 days') o
                               join public.order_items oi on oi.order_id = o.id
                              where o.user_id = v_uid and oi.product_id = p.id) desc,
                            (select count(*) from public.discover_pairs d where d.store_id = p_store_id and d.product_id = p.id) desc,
                            p.name)
                    from public.products p
                    join public.inventory i on i.store_id = p_store_id and i.product_id = p.id and i.listed
                   where p.brand_id = r.id and p.is_active),
                 2);
    continue when jsonb_array_length(v_cards) < 2;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'slug', r.slug, 'logo_url', r.logo_url,
                                                           'orders', r.orders, 'products', v_cards));
    exit when jsonb_array_length(v_out) >= v_limit;
  end loop;
  if jsonb_array_length(v_out) < 2 then
    return '[]'::jsonb;
  end if;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Recently viewed
-- ---------------------------------------------------------------------------------------------
create table public.product_views (
  user_id uuid not null references public.profiles (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index product_views_latest on public.product_views (user_id, viewed_at desc);
alter table public.product_views enable row level security;  -- through the functions below
revoke all on table public.product_views from public, anon, authenticated;
grant select on table public.product_views to service_role;
comment on table public.product_views is 'Products each customer opened, the latest 50 (0118): "Recently viewed" on Home. Cleared with the shopping history; erased with the account.';

-- A product page opened: remembered (newest first, the latest 50). Nothing is kept while the row is off.
create or replace function public.record_product_view(p_slug text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not (core.home_rows()).recent_on then
    return false;
  end if;
  select id into v_id from public.products where slug = trim(coalesce(p_slug, '')) and is_active and not is_basin;
  if v_id is null then
    return false;
  end if;
  insert into public.product_views (user_id, product_id, viewed_at) values (v_uid, v_id, clock_timestamp())
  on conflict (user_id, product_id) do update set viewed_at = excluded.viewed_at;
  delete from public.product_views v
   where v.user_id = v_uid
     and v.product_id in (select x.product_id from public.product_views x where x.user_id = v_uid order by x.viewed_at desc, x.product_id offset 50);
  return true;
end;
$$;

-- Newest first, in stock here.
create or replace function public.recently_viewed(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
begin
  if not s.recent_on then
    return '[]'::jsonb;
  end if;
  v_items := core.discover_row(p_store_id,
               (select array_agg(v.product_id order by v.viewed_at desc, v.product_id) from public.product_views v where v.user_id = v_uid),
               least(coalesce(p_limit, s.row_items), s.row_items));
  if jsonb_array_length(v_items) < s.row_min_items then
    return '[]'::jsonb;
  end if;
  return v_items;
end;
$$;

create or replace function public.clear_product_views()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.product_views where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- public.customer_clear_shopping_history: latest was 0038_substitutions_memory.sql. Recently viewed goes too.
create or replace function public.customer_clear_shopping_history()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.analytics_events where user_id = auth.uid();
  get diagnostics n = row_count;
  delete from public.product_views where user_id = auth.uid();
  return n;
end;
$$;

-- public.customer_memory: latest was 0054_assistant_intents.sql. history.recently_viewed: how many
-- products "Recently viewed" remembers.
create or replace function public.customer_memory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'preferences', (select to_jsonb(p) - 'user_id' from public.customer_preferences p where p.user_id = v_uid),
    'never_substitute', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', pr.name, 'unit_label', pr.unit_label) order by pr.name)
                                    from public.customer_product_prefs c join public.products pr on pr.id = c.product_id where c.user_id = v_uid and c.never_substitute), '[]'::jsonb),
    'pairings', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', a.name, 'unit_label', a.unit_label,
                                                              'suggest_id', c.suggest_id, 'suggest_name', b.name, 'suggest_unit_label', b.unit_label)
                                           order by a.name, b.name)
                            from public.customer_pairings c join public.products a on a.id = c.product_id join public.products b on b.id = c.suggest_id
                           where c.user_id = v_uid), '[]'::jsonb),
    'stock_alerts', public.customer_stock_alerts(),
    'history', jsonb_build_object(
      'searches', (select count(*) from public.analytics_events where user_id = v_uid and event = 'search'),
      'views', (select count(*) from public.analytics_events where user_id = v_uid and event = 'product_view'),
      'cart_changes', (select count(*) from public.analytics_events where user_id = v_uid and event in ('add_to_cart', 'remove_from_cart')),
      'recent_searches', coalesce((select jsonb_agg(q) from (select query as q from public.analytics_events
                                     where user_id = v_uid and event = 'search' and query is not null group by query order by max(created_at) desc limit 10) x), '[]'::jsonb),
      'since', (select min(created_at) from public.analytics_events where user_id = v_uid),
      'recently_viewed', (select count(*) from public.product_views where user_id = v_uid))
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. Request a product
-- ---------------------------------------------------------------------------------------------
create table public.product_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  words text not null check (char_length(words) between 2 and 120),
  -- The words as one group: lower case, single spaces.
  words_key text not null,
  store_id uuid references public.stores (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'added', 'declined')),
  product_id uuid references public.products (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  notified_at timestamptz
);
create index product_requests_open on public.product_requests (words_key) where status = 'open';
create index product_requests_user on public.product_requests (user_id, created_at desc);
alter table public.product_requests enable row level security;  -- through the functions below
revoke all on table public.product_requests from public, anon, authenticated;
grant select on table public.product_requests to service_role;
comment on table public.product_requests is 'Products customers asked for (0118): Console > Product requests marks them added (with the product: the customer is told) or declined.';

create or replace function core.request_key(p_words text)
returns text language sql immutable as $$
  select lower(regexp_replace(trim(coalesce(p_words, '')), '\s+', ' ', 'g'));
$$;

-- "Request a product": the customer's words (2 to 120 characters), the store they shop at. The same
-- words still open are not asked twice; at most 10 a day.
create or replace function public.request_product(p_words text, p_store_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_words text := regexp_replace(trim(coalesce(p_words, '')), '\s+', ' ', 'g');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if char_length(v_words) not between 2 and 120 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_store_id is not null and not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select id into v_id from public.product_requests where user_id = v_uid and words_key = core.request_key(v_words) and status = 'open';
  if v_id is not null then
    return v_id;
  end if;
  if (select count(*) from public.product_requests where user_id = v_uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = 'P0001';
  end if;
  insert into public.product_requests (user_id, words, words_key, store_id) values (v_uid, v_words, core.request_key(v_words), p_store_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- The customer's own requests, newest first: [{id, words, status, created_at, product: {id, name, slug} | null}]
create or replace function public.my_product_requests()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'words', r.words, 'status', r.status, 'created_at', r.created_at,
                                                       'product', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug) end)
                                    order by r.created_at desc)
                     from (select * from public.product_requests where user_id = auth.uid() order by created_at desc limit 50) r
                     left join public.products p on p.id = r.product_id and r.status = 'added'), '[]'::jsonb);
end;
$$;

-- Console > Product requests (admins, as the catalogue pages): requests grouped by their words, most
-- asked first, with the stores they came from (no names or phones: not needed to decide), and the
-- words asked most across open requests (demand).
create or replace function public.admin_product_requests(p_status text default 'open')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(p_status, 'open') not in ('open', 'added', 'declined') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(g.j order by g.n desc, g.last_at desc)
        from (select r.words_key, count(*) as n, max(r.created_at) as last_at,
                     jsonb_build_object(
                       'key', r.words_key,
                       'words', (select x.words from public.product_requests x where x.words_key = r.words_key and x.status = coalesce(p_status, 'open')
                                  group by x.words order by count(*) desc, x.words limit 1),
                       'requests', count(*), 'customers', count(distinct r.user_id),
                       'stores', coalesce((select jsonb_agg(distinct st.name) from public.product_requests x join public.stores st on st.id = x.store_id
                                            where x.words_key = r.words_key and x.status = coalesce(p_status, 'open')), '[]'::jsonb),
                       'first_at', min(r.created_at), 'last_at', max(r.created_at),
                       'product', (select jsonb_build_object('id', p.id, 'name', p.name, 'unit_label', p.unit_label)
                                     from public.product_requests x join public.products p on p.id = x.product_id
                                    where x.words_key = r.words_key and x.status = coalesce(p_status, 'open') order by x.decided_at desc nulls last limit 1),
                       'decided_at', max(r.decided_at)) as j
                from public.product_requests r
               where r.status = coalesce(p_status, 'open')
               group by r.words_key
               order by count(*) desc, max(r.created_at) desc
               limit 300) g), '[]'::jsonb),
    'words', coalesce((
      select jsonb_agg(jsonb_build_object('word', w.word, 'requests', w.n) order by w.n desc, w.word)
        from (select x.word, count(*) as n
                from public.product_requests r cross join lateral regexp_split_to_table(r.words_key, '[^a-z0-9]+') x(word)
               where r.status = 'open' and char_length(x.word) >= 3
               group by x.word order by count(*) desc, x.word limit 30) w), '[]'::jsonb),
    'open', (select count(*) from public.product_requests where status = 'open'));
end;
$$;

-- Marks every open request with these words (one group) added or declined (or back to open). Added
-- needs the product; each customer who asked is told once ("It's in"), by the same push as "Back in
-- stock". Returns how many requests changed.
create or replace function public.admin_mark_product_requests(p_key text, p_status text, p_product_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
  v_name text;
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('added', 'declined', 'open') or nullif(trim(coalesce(p_key, '')), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_status = 'added' then
    select name into v_name from public.products where id = p_product_id and not is_basin;
    if v_name is null then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end if;
  update public.product_requests
     set status = p_status, product_id = case when p_status = 'added' then p_product_id end,
         decided_by = case when p_status = 'open' then null else auth.uid() end,
         decided_at = case when p_status = 'open' then null else now() end
   where words_key = core.request_key(p_key)
     and case when p_status = 'open' then status <> 'open' else status = 'open' end;
  get diagnostics v_n = row_count;
  if p_status = 'added' then
    for r in select id, user_id, store_id from public.product_requests
              where words_key = core.request_key(p_key) and status = 'added' and product_id = p_product_id and notified_at is null loop
      perform core.notify_post(jsonb_build_object('type', 'PRODUCT_ADDED', 'table', 'product_requests',
                                                  'record', jsonb_build_object('user_id', r.user_id, 'product_id', p_product_id, 'name', v_name, 'store_id', r.store_id)));
      update public.product_requests set notified_at = now() where id = r.id;
    end loop;
  end if;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. Your savings, and the Account header
-- ---------------------------------------------------------------------------------------------
-- From the customer's delivered orders (India dates): on MRP (MRP minus the price paid, per unit),
-- from coupons (the orders' discounts), from combos (no combo discount exists: combos sell at their
-- items' normal prices, so 0 until a person sets one).
create or replace function public.customer_savings(p_period text default 'month')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_from date;
  v_mrp bigint;
  v_coupons bigint;
  v_orders integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if coalesce(p_period, '') not in ('month', 'year') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_from := date_trunc(p_period, core.ist_today())::date;
  select count(*), coalesce(sum(o.discount), 0) into v_orders, v_coupons
    from public.orders o
   where o.user_id = v_uid and o.status = 'delivered' and (coalesce(o.delivered_at, o.created_at) at time zone 'Asia/Kolkata')::date >= v_from;
  select coalesce(sum(greatest(oi.mrp - oi.unit_price, 0) * oi.quantity), 0) into v_mrp
    from public.orders o join public.order_items oi on oi.order_id = o.id
   where o.user_id = v_uid and o.status = 'delivered' and (coalesce(o.delivered_at, o.created_at) at time zone 'Asia/Kolkata')::date >= v_from;
  return jsonb_build_object('period', p_period, 'from', v_from, 'orders', v_orders,
                            'on_mrp', v_mrp, 'coupons', v_coupons, 'combos', 0, 'total', v_mrp + v_coupons);
end;
$$;

-- The Account header: orders and savings this year, the first order (with us since), and the monthly
-- list when a ration plan is saved (items, ready for the 1st of next month).
create or replace function public.customer_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_year jsonb;
  v_plan public.ration_plans%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  v_year := public.customer_savings('year');
  select * into v_plan from public.ration_plans where user_id = v_uid order by updated_at desc limit 1;
  return jsonb_build_object(
    'orders_this_year', (v_year->>'orders')::int,
    'saved_this_year', (v_year->>'total')::bigint,
    'first_order_at', (select min(coalesce(o.delivered_at, o.created_at)) from public.orders o where o.user_id = v_uid and o.status = 'delivered'),
    'plan', case when v_plan.user_id is not null then jsonb_build_object(
              'section', v_plan.section, 'items', jsonb_array_length(coalesce(v_plan.items, '[]'::jsonb)),
              'next_date', (date_trunc('month', core.ist_today()) + interval '1 month')::date) end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 13. Today for you: time to top up
-- ---------------------------------------------------------------------------------------------
-- The customer's usual items that are due (basket_suggestions' rule, 0108: bought in 2 or more
-- delivered orders in 120 days, and about their usual gap has passed since the last time), in stock
-- here, each with their most common quantity. [card + quantity]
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
    select oi.product_id, count(distinct o.id) as times, max(o.delivered_at) as last_at,
           extract(epoch from max(o.delivered_at) - min(o.delivered_at)) / 86400 / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.real_delivered_orders(now() - interval '120 days') o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid
     group by oi.product_id having count(distinct o.id) >= 2
  )
  select array_agg(m.product_id order by m.times desc, m.last_at) into v_ids
    from mine m
   where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8);
  return coalesce((
    select jsonb_agg(c.card || jsonb_build_object('quantity', least(q.quantity, c.available)) order by c.n)
      from (select * from core.discover_cards(p_store_id, v_ids) order by n limit least(greatest(coalesce(p_limit, 6), 1), 12)) c
      cross join lateral (select mode() within group (order by oi.quantity) as quantity
                            from public.real_delivered_orders(now() - interval '120 days') o
                            join public.order_items oi on oi.order_id = o.id and oi.product_id = c.product_id and oi.quantity > 0
                           where o.user_id = v_uid) q), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 14. Notification preferences
-- ---------------------------------------------------------------------------------------------
create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  order_updates boolean not null default true,
  offers text not null default 'weekly' check (offers in ('off', 'weekly', 'daily')),
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;  -- through the functions below
revoke all on table public.notification_prefs from public, anon, authenticated;
grant select on table public.notification_prefs to service_role;  -- notify-order reads order_updates
comment on table public.notification_prefs is 'Customer notification choices (0118): order updates (on unless they turn them off) and offers (off, weekly, daily).';

create or replace function public.notification_prefs_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_build_object('order_updates', n.order_updates, 'offers', n.offers, 'updated_at', n.updated_at)
                     from public.notification_prefs n where n.user_id = auth.uid()),
                  jsonb_build_object('order_updates', true, 'offers', 'weekly', 'updated_at', null));
end;
$$;

-- Null leaves a choice as it is.
create or replace function public.notification_prefs_set(p_order_updates boolean default null, p_offers text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_offers is not null and p_offers not in ('off', 'weekly', 'daily') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.notification_prefs (user_id, order_updates, offers)
  values (auth.uid(), coalesce(p_order_updates, true), coalesce(p_offers, 'weekly'))
  on conflict (user_id) do update
    set order_updates = coalesce(p_order_updates, notification_prefs.order_updates),
        offers = coalesce(p_offers, notification_prefs.offers), updated_at = now();
  return public.notification_prefs_get();
end;
$$;

-- For any sender of offers: whether this customer may get one now, given when they last got one
-- (off: never; weekly: 7 days apart; daily: 1 day apart). No offers sender exists yet (0118).
create or replace function core.offers_due(p_user uuid, p_last_sent timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select case coalesce((select offers from public.notification_prefs where user_id = p_user), 'weekly')
           when 'off' then false
           when 'daily' then p_last_sent is null or p_last_sent <= now() - interval '1 day'
           else p_last_sent is null or p_last_sent <= now() - interval '7 days' end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 15. One-tap rating of the last order (Account)
-- ---------------------------------------------------------------------------------------------
-- The customer's last delivered order still open for rating (14 days, as customer_rate_order),
-- with the minutes from placing to delivery (10-minute orders) and the rating given, if any.
create or replace function public.last_order_to_rate()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders
   where user_id = v_uid and status = 'delivered' and delivered_at >= now() - interval '14 days'
   order by delivered_at desc limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'delivered_at', o.delivered_at,
    'minutes', case when coalesce(o.channel, 'ten_min') = 'ten_min' then greatest(1, round(extract(epoch from o.delivered_at - o.created_at) / 60))::int end,
    'rating', (select r.rating from public.order_ratings r where r.order_id = o.id),
    'good', (select r.rating >= 4 from public.order_ratings r where r.order_id = o.id));
end;
$$;

-- Good: 5 stars; Not great: 2 stars (the same order_ratings the order page's stars write).
create or replace function public.rate_last_order(p_good boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_last jsonb := public.last_order_to_rate();
begin
  if p_good is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_last is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  perform public.customer_rate_order((v_last->>'order_id')::uuid, case when p_good then 5 else 2 end, p_note);
  return public.last_order_to_rate();
end;
$$;

-- The Console order page: the customer's rating of the order and of the delivery.
create or replace function public.admin_order_feedback(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid := (select store_id from public.orders where id = p_order_id);
begin
  if v_store is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_support() or public.is_location_staff(v_store)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'order', (select jsonb_build_object('rating', r.rating, 'note', r.note, 'at', coalesce(r.updated_at, r.created_at))
                from public.order_ratings r where r.order_id = p_order_id),
    'delivery', (select jsonb_build_object('stars', d.stars, 'tags', to_jsonb(d.tags), 'at', coalesce(d.updated_at, d.created_at))
                   from public.delivery_ratings d where d.order_id = p_order_id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 16. Console > Settings > Home rows
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_home_row_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.home_row_settings s where s.id)
      || jsonb_build_object(
           'counts', jsonb_build_object('pairs', (select count(*) from public.discover_pairs),
                                        'combos', (select count(*) from public.discover_combos),
                                        'trending', (select count(*) from public.discover_trending)),
           'combo_names', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'category_slugs', to_jsonb(n.category_slugs),
                                                                        'sort_order', n.sort_order, 'active', n.active) order by n.sort_order, n.id)
                                      from public.combo_names n), '[]'::jsonb));
end;
$$;

-- A threshold that changes what the nightly tables hold refreshes them at once.
create or replace function public.admin_set_home_row_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_before public.home_row_settings := core.home_rows();
  v_after public.home_row_settings;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.home_row_settings set
      because_on = coalesce((p_patch->>'because_on')::boolean, because_on),
      combos_on = coalesce((p_patch->>'combos_on')::boolean, combos_on),
      trending_on = coalesce((p_patch->>'trending_on')::boolean, trending_on),
      deals_on = coalesce((p_patch->>'deals_on')::boolean, deals_on),
      fresh_on = coalesce((p_patch->>'fresh_on')::boolean, fresh_on),
      brands_on = coalesce((p_patch->>'brands_on')::boolean, brands_on),
      recent_on = coalesce((p_patch->>'recent_on')::boolean, recent_on),
      top_up_on = coalesce((p_patch->>'top_up_on')::boolean, top_up_on),
      pair_min_orders = coalesce((p_patch->>'pair_min_orders')::int, pair_min_orders),
      combo_min_orders = coalesce((p_patch->>'combo_min_orders')::int, combo_min_orders),
      trend_min_orders = coalesce((p_patch->>'trend_min_orders')::int, trend_min_orders),
      trend_ratio = coalesce((p_patch->>'trend_ratio')::numeric, trend_ratio),
      morning_share_pct = coalesce((p_patch->>'morning_share_pct')::int, morning_share_pct),
      deal_min_pct = coalesce((p_patch->>'deal_min_pct')::int, deal_min_pct),
      fresh_shelf_days = coalesce((p_patch->>'fresh_shelf_days')::int, fresh_shelf_days),
      row_items = coalesce((p_patch->>'row_items')::int, row_items),
      row_min_items = coalesce((p_patch->>'row_min_items')::int, row_min_items),
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  v_after := core.home_rows();
  if (v_before.pair_min_orders, v_before.combo_min_orders, v_before.trend_min_orders, v_before.trend_ratio, v_before.morning_share_pct)
     is distinct from (v_after.pair_min_orders, v_after.combo_min_orders, v_after.trend_min_orders, v_after.trend_ratio, v_after.morning_share_pct) then
    perform core.discover_refresh(null);
  end if;
  return public.admin_home_row_settings();
end;
$$;

create or replace function public.admin_refresh_discover()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.discover_refresh(null);
end;
$$;

-- Add (p_id null) or change a combo name; the combos are renamed at once.
create or replace function public.admin_save_combo_name(p_id bigint, p_name text, p_category_slugs text[], p_sort_order integer default 100, p_active boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_slugs text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct lower(trim(x))) filter (where nullif(trim(x), '') is not null), '{}') into v_slugs from unnest(coalesce(p_category_slugs, '{}')) x;
  if char_length(v_name) not between 2 and 40 or cardinality(v_slugs) = 0
     or exists (select 1 from unnest(v_slugs) x where not exists (select 1 from public.categories c where c.slug = x)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      insert into public.combo_names (name, category_slugs, sort_order, active, updated_by)
      values (v_name, v_slugs, coalesce(p_sort_order, 100), coalesce(p_active, true), auth.uid());
    else
      update public.combo_names set name = v_name, category_slugs = v_slugs, sort_order = coalesce(p_sort_order, sort_order),
                                    active = coalesce(p_active, active), updated_at = now(), updated_by = auth.uid()
       where id = p_id;
      if not found then
        raise exception 'NOT_FOUND' using errcode = 'P0001';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'NAME_TAKEN' using errcode = 'P0001';
  end;
  update public.discover_combos set name = core.combo_name(product_ids);
  return public.admin_home_row_settings();
end;
$$;

create or replace function public.admin_remove_combo_name(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.combo_names where id = p_id;
  update public.discover_combos set name = core.combo_name(product_ids);
  return public.admin_home_row_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 17. Who may call what (0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.home_rows(), core.discover_cards(uuid, uuid[]), core.discover_row(uuid, uuid[], integer),
  core.discover_caller(uuid), core.discover_personal(uuid), core.combo_name(uuid[]), core.trend_reason(numeric, boolean),
  core.discover_refresh(uuid), core.bought_with(uuid, uuid), core.lowest_in_30_days(uuid, uuid, bigint),
  core.request_key(text), core.offers_due(uuid, timestamptz) from public, anon, authenticated;
grant execute on function core.offers_due(uuid, timestamptz) to service_role;

revoke execute on function public.home_row_switches(), public.people_also_bought(uuid, uuid, integer), public.because_you_bought(uuid),
  public.combos(uuid, integer), public.trending(uuid, integer), public.deals_today(uuid, integer), public.fresh_today(uuid, integer),
  public.brands_you_buy(uuid, integer), public.record_product_view(text), public.recently_viewed(uuid, integer), public.clear_product_views(),
  public.request_product(text, uuid), public.my_product_requests(), public.customer_savings(text), public.customer_summary(),
  public.top_up_suggestions(uuid, integer), public.notification_prefs_get(), public.notification_prefs_set(boolean, text),
  public.last_order_to_rate(), public.rate_last_order(boolean, text),
  public.admin_product_requests(text), public.admin_mark_product_requests(text, text, uuid), public.admin_order_feedback(uuid),
  public.admin_home_row_settings(), public.admin_set_home_row_settings(jsonb), public.admin_refresh_discover(),
  public.admin_save_combo_name(bigint, text, text[], integer, boolean), public.admin_remove_combo_name(bigint)
  from public, anon;
grant execute on function public.home_row_switches(), public.people_also_bought(uuid, uuid, integer), public.because_you_bought(uuid),
  public.combos(uuid, integer), public.trending(uuid, integer), public.deals_today(uuid, integer), public.fresh_today(uuid, integer),
  public.brands_you_buy(uuid, integer), public.record_product_view(text), public.recently_viewed(uuid, integer), public.clear_product_views(),
  public.request_product(text, uuid), public.my_product_requests(), public.customer_savings(text), public.customer_summary(),
  public.top_up_suggestions(uuid, integer), public.notification_prefs_get(), public.notification_prefs_set(boolean, text),
  public.last_order_to_rate(), public.rate_last_order(boolean, text),
  public.admin_product_requests(text), public.admin_mark_product_requests(text, text, uuid), public.admin_order_feedback(uuid),
  public.admin_home_row_settings(), public.admin_set_home_row_settings(jsonb), public.admin_refresh_discover(),
  public.admin_save_combo_name(bigint, text, text[], integer, boolean), public.admin_remove_combo_name(bigint)
  to authenticated, service_role;

-- The nightly job and its scheduling: the database and the runner only.
revoke execute on function public.run_discover_nightly(), public.schedule_discover_job() from public, anon, authenticated;
grant execute on function public.run_discover_nightly(), public.schedule_discover_job() to service_role;
