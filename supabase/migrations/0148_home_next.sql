-- 0148: the intelligent Home, in one prepared answer per store (build "home", 3 Dec 2026).
--
-- Decisions: docs/TODO.md "The intelligent Home", "Home in one prepared answer per store", the Home part of
-- "Nothing sensitive on the phone, and the app remembers between launches" and of "\"Nothing changed\"
-- answers"; docs/next-level-review.md "Features for the identity", points 20, 21, 22 and 25. Boards:
-- WhatChanged-Home, HomeFinal(Dark), WebHome(Dark).
--
-- Home (household: 10-minute and 2-day; the B2B Home is a later build that reuses these two packages)
-- is two prepared answers instead of 14 calls (app) and 6 (website):
--
--  1. The store's package (shared by every customer of a store; nothing personal in it):
--     home_store(source, have). Prepared per store (or per default list before a location is set) in
--     home_store_packages, rebuilt when the store's prices, stock, banners, categories, festivals,
--     fees or the Home settings change (at most once a minute: the change only marks it, the next
--     read or the minute job rebuilds it), and at least every package_backstop_minutes (the timed
--     backstop). It is built with no caller (the login is set aside while building), so it can never
--     hold anyone's data, and it is open without a login (no-login.sql): the store's public
--     shelves, as the catalogue is.
--  2. The customer's package (personal, never stored on the phone): home_personal(source, have). The
--     arrangement (the order of the category groups and tiles, the order of the rows, which rows,
--     and the order of the items in the store's rows) is prepared once a day per customer (India
--     day) in home_personal_packages, from what they buy (delivered orders, 180 days), view
--     (product_views, 0118) and search (analytics_events, 60 days) on RationMart; a new customer's is
--     made on demand at the first open. The customer's own rows (kitchen basics, still on the
--     shelf, cook tonight, ...) are read live at every call (prices and stock as now).
--
-- "Nothing changed" answers (point 25): each package has a version (a hash of what it holds). The
-- phone sends the version it has; when nothing changed the answer is one line:
-- {"unchanged": true, "version": "..."}.
--
-- The package format (general, for the B2B Home too; documented in packages/api/src/home.ts):
--   {format: 1, kind: "store" | "personal", version, ..., places: [{kind, title, subtitle, items, ...}]}
--
-- Not AI: every choice is a fixed rule over counts the owner can see and change in Console >
-- Settings > Home rows (no model ranks anything, so the places carry no AI label). Nothing here
-- changes money, stock, orders, prices, accounts or people: prices are read, never set. The cart,
-- checkout and the order always read the live record (place_order), never the package.
--
-- The scoring rules (fixed, documented):
--   * A category's weight for a customer: 3 per delivered order holding a product under it (180 days)
--     + 1 per product viewed under it (the latest 50) + 1 per product a search found under it (the
--     top 5 per search, 60 days). The category groups and their tiles go by weight, then the
--     store's own order. With the personal suggestions off (Account > What RationMart remembers),
--     no weights: the store's order.
--   * The rows marked "per customer" keep the boards' order; a row with none of its items under the
--     customer's weighted categories moves below the rows that have some (stable). Ours stay put.
--   * Inside a store row the items under the customer's weighted categories come first (by weight),
--     the rest keep the store's order.
--   * Something different: products in stock whose name or tags match the Settings words (millets
--     and new tastes), never bought by the customer, nearest their weighted categories first, then
--     a weekly turn (so it changes each week).
--   * The hero card by the day (India time): festival week (a festival within festival_week_days
--     days), then new month (the 1st to the 5th), then mornings (7 to 10 am), then weekends, then
--     other days. The words and tiles are the owner's (home_hero_days, Console > Settings > Home rows).
--
-- Replaced (from their latest definitions, all in 0118): public.admin_set_home_row_settings (new
-- settings; a change also marks the packages for a rebuild), public.admin_refresh_discover (marks the
-- packages too), public.run_discover_nightly (marks the packages after the nightly tables).
-- Altered: public.home_row_settings (new columns). New triggers on public.inventory, products,
-- banners, categories, store_category_overrides, product_categories, festivals, festival_dates,
-- pricing_values, morning_settings, product_views and analytics_events (each only marks or clears a
-- package; none changes the row).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings: the new places (Console > Settings > Home rows)
-- ---------------------------------------------------------------------------------------------
alter table public.home_row_settings
  add column new_on boolean not null default true,
  add column big_packs_on boolean not null default true,
  add column regional_on boolean not null default true,
  add column different_on boolean not null default true,
  -- New on the shelves: added to the catalogue, or first in at the store, within these days.
  add column new_days integer not null default 7 check (new_days between 1 and 60),
  -- Big packs: a pack of at least this many grams (or millilitres), in these departments.
  add column big_pack_min_g integer not null default 2000 check (big_pack_min_g between 500 and 100000),
  add column big_pack_departments text[] not null default array['grocery-kitchen', 'household-essentials']
    check (cardinality(big_pack_departments) between 1 and 20),
  -- The city's kitchen favourites: names or tags holding one of these words.
  add column regional_words text[] not null default array['gongura', 'avakaya', 'andhra', 'telangana', 'hyderabadi', 'sona masoori',
    'tamarind', 'pesarattu', 'guntur', 'idli', 'dosa', 'pulihora', 'karam', 'pachadi', 'biyyam']
    check (cardinality(regional_words) between 1 and 60),
  -- Something different: millets and new tastes.
  add column different_words text[] not null default array['millet', 'ragi', 'jowar', 'bajra', 'foxtail', 'kodo', 'little millet',
    'barnyard', 'quinoa', 'moringa', 'kokum', 'chia', 'flax', 'makhana', 'amaranth', 'nachni']
    check (cardinality(different_words) between 1 and 60),
  -- A festival this many days away (or nearer) gives the hero card its festival words.
  add column festival_week_days integer not null default 7 check (festival_week_days between 1 and 21),
  -- The timed backstop: a store's package is rebuilt at least this often, changed or not.
  add column package_backstop_minutes integer not null default 30 check (package_backstop_minutes between 5 and 1440);

comment on column public.home_row_settings.package_backstop_minutes is 'Home (0148): a store''s Home package is rebuilt at least this often, besides at most once a minute after a change.';

-- The hero card's words by the day (the owner's sentences; the tiles' links and pictures). Festival
-- words take the festival's name ({festival}) and its first items ({items}); its tiles are the
-- festival's own items when there are some.
create table public.home_hero_days (
  kind text primary key check (kind in ('festival', 'new_month', 'morning', 'weekend', 'other')),
  title text not null check (char_length(title) between 2 and 80),
  line text check (line is null or char_length(line) <= 120),
  -- [{label, link, image}]: link a path in both apps ("/category/<slug>", "/monthly", "/row/<kind>",
  -- "/search?q=..."); image the category whose picture the tile shows (its short name).
  tiles jsonb not null default '[]'::jsonb check (jsonb_typeof(tiles) = 'array' and jsonb_array_length(tiles) <= 4),
  action_label text not null default 'Take a look' check (char_length(action_label) between 2 and 30),
  action_link text not null default '/monthly' check (action_link ~ '^/'),
  sort_order integer not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.home_hero_days enable row level security;  -- read through the functions below
revoke all on table public.home_hero_days from public, anon, authenticated;
grant select on table public.home_hero_days to service_role;
insert into public.home_hero_days (kind, title, line, tiles, action_label, action_link, sort_order) values
  ('festival', '{festival} is near.', '{items} are in.',
   '[{"label": "Til", "link": "/search?q=til", "image": "oil-ghee-masala-whole-spices"},
     {"label": "Jaggery", "link": "/search?q=jaggery", "image": "oil-ghee-masala-salt-sugar-jaggery"},
     {"label": "Oils", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
     {"label": "Pooja needs", "link": "/search?q=pooja", "image": "oil-ghee-masala-desi-ghee"}]', 'Take a look', '/festival', 10),
  ('new_month', 'New month, fresh shelves.', 'Monthly essentials are ready to deliver.',
   '[{"label": "Monthly essentials", "link": "/monthly", "image": "atta-rice-dal-rice"},
     {"label": "Big packs", "link": "/row/big_packs", "image": "oil-ghee-masala-oil"},
     {"label": "Atta, rice and dal", "link": "/category/atta-rice-dal", "image": "atta-rice-dal"},
     {"label": "Oils and ghee", "link": "/category/oil-ghee-masala", "image": "oil-ghee-masala"}]', 'Take a look', '/monthly', 20),
  ('morning', 'Good morning. Milk, bread and eggs are in.', null,
   '[{"label": "Milk", "link": "/category/dairy-bread-eggs-milk", "image": "dairy-bread-eggs-milk"},
     {"label": "Bread", "link": "/category/dairy-bread-eggs-bread-pav", "image": "dairy-bread-eggs-bread-pav"},
     {"label": "Eggs", "link": "/category/dairy-bread-eggs-eggs", "image": "dairy-bread-eggs-eggs"},
     {"label": "Curd", "link": "/category/dairy-bread-eggs-curd-yogurt", "image": "dairy-bread-eggs-curd-yogurt"}]', 'Take a look', '/category/dairy-bread-eggs', 30),
  ('weekend', 'Weekend cooking plans? Fresh vegetables and basics are in.', null,
   '[{"label": "Vegetables", "link": "/category/vegetables-fruits-fresh-vegetables", "image": "vegetables-fruits-fresh-vegetables"},
     {"label": "Paneer", "link": "/category/dairy-bread-eggs-paneer-tofu", "image": "dairy-bread-eggs-paneer-tofu"},
     {"label": "Masalas", "link": "/category/oil-ghee-masala-powdered-spices", "image": "oil-ghee-masala-powdered-spices"},
     {"label": "Rice", "link": "/category/atta-rice-dal-rice", "image": "atta-rice-dal-rice"}]', 'Take a look', '/category/vegetables-fruits', 40),
  ('other', 'Kitchen basics, a tap away.', null,
   '[{"label": "Atta, rice and dal", "link": "/category/atta-rice-dal", "image": "atta-rice-dal"},
     {"label": "Oils and ghee", "link": "/category/oil-ghee-masala", "image": "oil-ghee-masala"},
     {"label": "Dairy", "link": "/category/dairy-bread-eggs", "image": "dairy-bread-eggs"},
     {"label": "Snacks", "link": "/category/chips-namkeen", "image": "chips-namkeen"}]', 'Take a look', '/monthly', 50);
create trigger log_setting_change after insert or update or delete on public.home_hero_days
  for each row execute function core.log_setting_change('home_hero_days', 'kind');

-- ---------------------------------------------------------------------------------------------
-- 2. The prepared packages
-- ---------------------------------------------------------------------------------------------
-- One per store (its id as text) or default list ("list:dark_store", "list:godown"). Public shelves only.
create table public.home_store_packages (
  source text primary key check (source ~ '^(list:(dark_store|godown)|[0-9a-f-]{36})$'),
  body jsonb not null,
  version text not null,
  built_at timestamptz not null default now(),
  -- Set by a change (prices, stock, banners, ...); the next build clears it.
  dirty_at timestamptz,
  build_ms integer
);
alter table public.home_store_packages enable row level security;  -- through home_store()
revoke all on table public.home_store_packages from public, anon, authenticated;
grant select on table public.home_store_packages to service_role;
comment on table public.home_store_packages is 'Home (0148): the store''s prepared Home package (public shelves, prices and stock; nothing personal), rebuilt at most once a minute after a change and at least every package_backstop_minutes.';

-- One per customer and store: the day's arrangement (ids and orders, never prices). Erased with the
-- account (account_erase removes every table pointing to the person); cleared with the shopping history.
create table public.home_personal_packages (
  user_id uuid not null references public.profiles (id) on delete cascade,
  source text not null,
  arrangement jsonb not null,
  built_on date not null,
  built_at timestamptz not null default now(),
  primary key (user_id, source)
);
alter table public.home_personal_packages enable row level security;  -- through home_personal()
revoke all on table public.home_personal_packages from public, anon, authenticated;
grant select on table public.home_personal_packages to service_role;
comment on table public.home_personal_packages is 'Home (0148): each customer''s Home arrangement for a store, made once a day (India) from what they buy, view and search on RationMart. Erased with the account; cleared with the shopping history.';

-- ---------------------------------------------------------------------------------------------
-- 3. Small rules
-- ---------------------------------------------------------------------------------------------
-- Which hero words a moment takes (India time): festival week, then new month (1st to 5th), then
-- mornings (7:00 to 9:59), then weekends (Saturday, Sunday), then other days. The apps run the same
-- rule (packages/api/src/home.ts, homeDayKind) on the package's festival day, so a package kept on
-- the phone still shows the right words in the morning.
create or replace function core.home_day_kind(p_at timestamptz, p_festival_day date, p_week_days integer)
returns text language sql immutable as $$
  select case
    when p_festival_day is not null and p_festival_day between (p_at at time zone 'Asia/Kolkata')::date
                                                           and (p_at at time zone 'Asia/Kolkata')::date + coalesce(p_week_days, 7) then 'festival'
    when extract(day from p_at at time zone 'Asia/Kolkata') between 1 and 5 then 'new_month'
    when extract(hour from p_at at time zone 'Asia/Kolkata') between 7 and 9 then 'morning'
    when extract(isodow from p_at at time zone 'Asia/Kolkata') in (6, 7) then 'weekend'
    else 'other'
  end;
$$;

-- A pack's size in grams (millilitres count as grams) from its label ("26 kg", "5 L", "4 x 100 g",
-- "500 ml"), else its weight; null when neither says.
create or replace function core.home_pack_grams(p_unit text, p_weight_g integer)
returns integer language plpgsql immutable as $$
declare
  m text[];
  n numeric := 1;
  v numeric;
begin
  m := regexp_match(lower(coalesce(p_unit, '')), '^\s*(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)\y');
  if m is not null then
    n := m[1]::numeric;
    m := array[m[2], m[3]];
  else
    m := regexp_match(lower(coalesce(p_unit, '')), '(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)\y');
  end if;
  if m is null then
    return p_weight_g;
  end if;
  v := m[1]::numeric * n * case when m[2] in ('kg', 'kgs', 'l', 'ltr', 'litre', 'litres', 'liter', 'liters') then 1000 else 1 end;
  return least(round(v), 10000000)::integer;
end;
$$;

-- Whether a product's name or tags hold one of the words.
create or replace function core.home_words_match(p_name text, p_tags text[], p_words text[])
returns boolean language sql immutable as $$
  select exists (select 1 from unnest(coalesce(p_words, '{}')) w
                  where nullif(trim(w), '') is not null
                    and (lower(p_name) like '%' || lower(trim(w)) || '%'
                         or exists (select 1 from unnest(coalesce(p_tags, '{}')) t where lower(t) like '%' || lower(trim(w)) || '%')));
$$;

-- "Til, jaggery and fresh oil" from labels (the first capitalised, the rest as they read).
create or replace function core.home_join_labels(p_labels text[])
returns text language sql immutable as $$
  select case when cardinality(x) = 0 then ''
              when cardinality(x) = 1 then x[1]
              else array_to_string(x[1:cardinality(x) - 1], ', ') || ' and ' || x[cardinality(x)] end
    from (select array(select case when n = 1 then upper(left(l, 1)) || lower(substr(l, 2)) else lower(l) end
                         from unnest(coalesce(p_labels, '{}')) with ordinality u(l, n) where nullif(trim(l), '') is not null order by n) as x) z;
$$;

-- The department (top category) slug of each category, and every category's slug path up.
create or replace function core.home_category_up(p_category_id uuid)
returns text[] language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, c.slug, 0 as depth from public.categories c where c.id = p_category_id
    union all
    select c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  )
  select coalesce(array_agg(slug order by depth), '{}') from up;
$$;

-- In-stock product ids at the store that a customer may see and buy (the cards' own rule, 0118).
create or replace function core.home_shelf(p_store_id uuid)
returns table (product_id uuid, group_key uuid, name text, tags text[], unit_label text, weight_g integer, category_id uuid,
               created_at timestamptz, brand_id uuid, price bigint, mrp bigint)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(p.group_id, p.id), p.name, p.tags, p.unit_label, p.weight_g, p.category_id, p.created_at, p.brand_id,
         coalesce(i.price_override, p.price), p.mrp
    from public.inventory i
    join public.products p on p.id = i.product_id
   where i.store_id = p_store_id and i.listed and public.available(i) > 0
     and p.is_active and p.orderable and not p.is_basin and not p.admin_hidden and core.has_photo(p.images);
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The store's places (no caller: never anything personal)
-- ---------------------------------------------------------------------------------------------
-- Fresh on the shelves today: 0118's fresh_today without the caller (the same truthful lines).
create or replace function core.home_fresh(p_store_id uuid, p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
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
            or coalesce(p.shelf_life_days, k.days) <= (core.home_rows()).fresh_shelf_days)
  ), facts as (
    select c.id, c.loose, c.days, b.expiry_date, (b.received_at at time zone 'Asia/Kolkata')::date as arrived_on, c.name
      from cand c
      left join lateral (select sb.received_at, sb.expiry_date from public.stock_batches sb
                          where sb.store_id = p_store_id and sb.product_id = c.stock_id and sb.status = 'active' and sb.quantity_left > 0
                            and (sb.expiry_date is null or sb.expiry_date >= core.ist_today())
                          order by sb.expiry_date nulls last, sb.received_at limit 1) b on true
  ), card_rows as (
    select c.n, c.card, f.*
      from core.discover_cards(p_store_id, (select array_agg(f.id order by (f.arrived_on = core.ist_today()) desc nulls last, f.loose desc,
                                                                             f.expiry_date desc nulls last, f.name)
                                              from facts f)) c
      join facts f on f.id = c.product_id
     order by c.n
     limit greatest(coalesce(p_limit, 10), 0)
  )
  select coalesce(jsonb_agg(r.card || jsonb_build_object('packed_for_order', r.loose, 'arrived_on', r.arrived_on,
                                                         'arrived_today', coalesce(r.arrived_on = core.ist_today(), false),
                                                         'best_before', r.expiry_date, 'shelf_life', core.shelf_life_text(r.days)) order by r.n), '[]'::jsonb)
    from card_rows r;
$$;

-- Good value this week: 0118's deals_today without the caller.
create or replace function core.home_deals(p_store_id uuid, p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
  with ids as (
    select array_agg(x.id order by x.pct desc, x.saving desc, x.id) as ids from (select * from (
      select distinct on (coalesce(p.group_id, p.id)) p.id, (p.mrp - coalesce(i.price_override, p.price)) * 100.0 / p.mrp as pct,
             p.mrp - coalesce(i.price_override, p.price) as saving
        from public.inventory i join public.products p on p.id = i.product_id
       where i.store_id = p_store_id and i.listed and p.is_active and p.orderable and not p.is_basin
         and p.mrp > coalesce(i.price_override, p.price)
         and (p.mrp - coalesce(i.price_override, p.price)) * 100 >= (core.home_rows()).deal_min_pct * p.mrp
         and public.available(i) > 0 and core.has_photo(p.images)
       order by coalesce(p.group_id, p.id), (p.mrp - coalesce(i.price_override, p.price)) * 100.0 / p.mrp desc, p.id) z
     order by z.pct desc, z.saving desc, z.id limit 120) x
  )
  select coalesce(jsonb_agg(c || jsonb_build_object(
                    'off_pct', floor(((c->>'mrp')::bigint - (c->>'price')::bigint) * 100.0 / (c->>'mrp')::bigint)::int,
                    'saving', (c->>'mrp')::bigint - (c->>'price')::bigint,
                    'lowest_in_30_days', core.lowest_in_30_days(p_store_id, (c->>'id')::uuid, (c->>'price')::bigint)) order by n), '[]'::jsonb)
    from jsonb_array_elements(core.discover_row(p_store_id, (select ids from ids), p_limit)) with ordinality e(c, n);
$$;

-- Goes well together: 0118's combos without the caller (each item at its usual quantity, today's prices).
create or replace function core.home_combos(p_store_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_out jsonb := '[]'::jsonb;
  v_items jsonb;
  c record;
begin
  for c in select * from public.discover_combos d where d.store_id = p_store_id and d.orders >= s.combo_min_orders order by d.orders desc, d.id loop
    select jsonb_agg(x.card || jsonb_build_object('quantity', c.quantities[x.n]) order by x.n) into v_items
      from core.discover_cards(p_store_id, c.product_ids) x
     where x.available >= c.quantities[x.n];
    continue when coalesce(jsonb_array_length(v_items), 0) <> cardinality(c.product_ids);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', c.id, 'name', c.name, 'orders', c.orders, 'items', v_items,
      'total', (select sum((i->>'price')::bigint * (i->>'quantity')::int) from jsonb_array_elements(v_items) i),
      'mrp_total', (select sum((i->>'mrp')::bigint * (i->>'quantity')::int) from jsonb_array_elements(v_items) i)));
    exit when jsonb_array_length(v_out) >= least(coalesce(p_limit, 8), 8);
  end loop;
  return v_out;
end;
$$;

-- A place: {kind, title, subtitle, items, link}; null when it has fewer items than a row needs.
create or replace function core.home_place(p_kind text, p_title text, p_subtitle text, p_items jsonb, p_link text, p_min integer)
returns jsonb language sql immutable as $$
  select case when coalesce(jsonb_array_length(p_items), 0) >= greatest(coalesce(p_min, 1), 1)
              then jsonb_build_object('kind', p_kind, 'title', p_title, 'subtitle', p_subtitle, 'items', p_items, 'link', p_link) end;
$$;

-- The store's package body (built with no caller). Places, top to bottom as the boards (only the
-- store's places; the customer's own rows come in their package).
create or replace function core.home_store_body(p_source text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  v_store public.stores%rowtype;
  v_list text := case when p_source like 'list:%' then substr(p_source, 6) end;
  v_section text;
  v_city text;
  v_cats jsonb;
  v_fest jsonb;
  v_hero jsonb;
  v_places jsonb := '[]'::jsonb;
  v_sales jsonb;
  v_ids uuid[];
  v_n integer := s.row_items;
  v_morning jsonb;
  v_fees jsonb;
  v_two_day text;
  v_banners jsonb;
  v_big jsonb;
  v_chips jsonb := '[]'::jsonb;
  v_fresh_slug text;
begin
  if v_list is null then
    select * into v_store from public.stores where id = p_source::uuid;
    if not found then
      return null;
    end if;
    v_section := core.store_section(v_store.kind);
    v_city := initcap(replace(v_store.price_area, '_', ' '));
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'slug', c.slug, 'image_url', c.image_url,
                                                 'sort_order', c.sort_order, 'icon', c.icon, 'description', null) order by c.sort_order, c.name), '[]'::jsonb)
      into v_cats from public.store_categories(v_store.id) c where not c.hidden;
  else
    v_section := case v_list when 'dark_store' then 'ten_min' else 'two_day' end;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'slug', c.slug, 'image_url', c.image_url,
                                                 'sort_order', c.sort_order, 'icon', c.icon, 'description', null) order by c.sort_order, c.name), '[]'::jsonb)
      into v_cats from public.default_list_categories(v_list) c where not c.hidden;
  end if;

  -- The coming festival (Settings > Dishes: within festival_days), as the season card and the hero's festival week.
  v_fest := public.upcoming_festival(v_store.id);

  -- The hero's words for every kind of day (the apps pick by the moment): each tile with its picture.
  select jsonb_object_agg(h.kind, jsonb_build_object(
           'title', case when h.kind = 'festival' then replace(h.title, '{festival}', coalesce(v_fest->>'name', '')) else h.title end,
           'line', case when h.kind = 'festival' and h.line is not null then
                          case when jsonb_array_length(coalesce(v_fest->'preview', '[]')) >= 2 then
                                 replace(h.line, '{items}', core.home_join_labels(array(select e->>'label' from jsonb_array_elements(v_fest->'preview') with ordinality t(e, n)
                                                                                         where n <= 3 order by n)))
                               else nullif(coalesce(v_fest->>'short_line', ''), '') end
                        else h.line end,
           'action_label', h.action_label,
           'action_link', case when h.kind = 'festival' and v_fest is not null then '/festival?id=' || (v_fest->>'festival_id') else h.action_link end,
           'tiles', case when h.kind = 'festival' and jsonb_array_length(coalesce(v_fest->'preview', '[]')) >= 2 then
                           (select jsonb_agg(jsonb_build_object('label', e->>'label', 'link', '/festival?id=' || (v_fest->>'festival_id'),
                                                                'image', e->>'image') order by n)
                              from jsonb_array_elements(v_fest->'preview') with ordinality t(e, n) where n <= 4)
                         else (select coalesce(jsonb_agg(jsonb_build_object('label', t->>'label', 'link', t->>'link',
                                                                            'image', (select c->>'image_url' from jsonb_array_elements(v_cats) c where c->>'slug' = t->>'image' limit 1))
                                                         order by n), '[]'::jsonb)
                                 from jsonb_array_elements(h.tiles) with ordinality x(t, n)) end))
    into v_hero from public.home_hero_days h where h.kind <> 'festival' or v_fest is not null;

  v_fresh_slug := (select c->>'slug' from jsonb_array_elements(v_cats) c where c->>'parent_id' is not null and c->>'slug' ~ 'vegetable|fruit'
                    and (select p->>'parent_id' from jsonb_array_elements(v_cats) p where p->>'id' = c->>'parent_id') is null limit 1);

  if v_list is null then
    -- What sells here (delivered orders, 60 days): the store's own order for its rows.
    if to_regclass('pg_temp.home_sales') is not null then drop table pg_temp.home_sales; end if;
    create temp table home_sales on commit drop as
      select oi.product_id, count(distinct o.id)::integer as orders
        from public.real_delivered_orders(now() - interval '60 days') o
        join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
       where o.store_id = v_store.id
       group by oi.product_id;
    if to_regclass('pg_temp.home_city_sales') is not null then drop table pg_temp.home_city_sales; end if;
    create temp table home_city_sales on commit drop as
      select oi.product_id, count(distinct o.id)::integer as orders
        from public.real_delivered_orders(now() - interval '60 days') o
        join public.stores st on st.id = o.store_id and st.price_area = v_store.price_area
        join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
       group by oi.product_id;
    if to_regclass('pg_temp.home_shelf_now') is not null then drop table pg_temp.home_shelf_now; end if;
    create temp table home_shelf_now on commit drop as
      select x.*, core.home_category_up(x.category_id) as up from core.home_shelf(v_store.id) x;

    -- 3. Fresh on the shelves today (the side card).
    if s.fresh_on then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('fresh', 'Fresh on the shelves today.', null, core.home_fresh(v_store.id, v_n),
                                                                        case when v_fresh_slug is not null then '/category/' || v_fresh_slug end, 3)), '[]');
    end if;

    -- 6. Kitchen basics: the store's best sellers in the kitchen's departments (a customer's own
    --    regulars take their place in the personal package).
    select array_agg(x.product_id order by coalesce(hs.orders, 0) desc, x.name) into v_ids
      from (select distinct on (h.group_key) h.* from pg_temp.home_shelf_now h
             where h.up && array['atta-rice-dal', 'oil-ghee-masala', 'dairy-bread-eggs', 'vegetables-fruits']
             order by h.group_key, (select orders from pg_temp.home_sales hs where hs.product_id = h.product_id) desc nulls last, h.price) x
      left join pg_temp.home_sales hs on hs.product_id = x.product_id;
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('kitchen', 'Kitchen basics, a tap away.', null,
                                                                      core.discover_row(v_store.id, v_ids[1:60], 30), null, s.row_min_items)), '[]');

    -- 7. Popular in the area this week (0118's trending, a fixed rule).
    if s.trending_on then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('popular', 'Popular in {area} this week.', 'Ordered more this week than usual',
        (select coalesce(jsonb_agg(c || jsonb_build_object('reason', t.reason, 'morning', t.morning) order by n), '[]'::jsonb)
           from jsonb_array_elements(core.discover_row(v_store.id,
                  (select array_agg(t.product_id order by t.ratio desc nulls first, t.week_orders desc, t.product_id)
                     from public.discover_trending t where t.store_id = v_store.id and t.week_orders >= s.trend_min_orders), v_n)) with ordinality e(c, n)
           join public.discover_trending t on t.store_id = v_store.id and t.product_id = (c->>'id')::uuid), '/row/popular', s.row_min_items)), '[]');
    end if;

    -- 8. Big packs for the month: the biggest pack of each product, at least big_pack_min_g.
    if s.big_packs_on then
      select array_agg(x.product_id order by coalesce(x.orders, 0) desc, x.grams desc, x.name) into v_ids
        from (select distinct on (h.group_key) h.product_id, h.name, core.home_pack_grams(h.unit_label, h.weight_g) as grams,
                     (select orders from pg_temp.home_sales hs where hs.product_id = h.product_id) as orders
                from pg_temp.home_shelf_now h
               where h.up && s.big_pack_departments and coalesce(core.home_pack_grams(h.unit_label, h.weight_g), 0) >= s.big_pack_min_g
               order by h.group_key, core.home_pack_grams(h.unit_label, h.weight_g) desc nulls last, h.product_id) x;
      select coalesce(jsonb_agg(c || jsonb_build_object('pack_g', core.home_pack_grams(c->>'unit_label', null)) order by n), '[]'::jsonb) into v_big
        from jsonb_array_elements(core.discover_row(v_store.id, v_ids, v_n)) with ordinality e(c, n);
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('big_packs', 'Big packs for the month.',
                    case when v_section = 'two_day' then 'Sizes for a family''s month, by 2-day delivery' else 'Sizes for a family''s month' end,
                    v_big, '/row/big_packs', s.row_min_items)), '[]');
    end if;

    -- 10. Goes well together (combos people here buy together).
    if s.combos_on then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('combos', 'Goes well together.', 'Combos people here buy together',
                                                                        core.home_combos(v_store.id, 8), '/row/combos', least(2, s.row_min_items))), '[]');
    end if;

    -- 11. New on the shelves: added to the catalogue, or first in at this store, within new_days.
    if s.new_on then
      select array_agg(x.product_id order by x.since desc, x.name) into v_ids
        from (select h.product_id, h.name,
                     greatest(h.created_at, coalesce((select min(b.received_at) from public.stock_batches b where b.store_id = v_store.id and b.product_id = h.product_id), h.created_at)) as since
                from pg_temp.home_shelf_now h) x
       where x.since >= now() - make_interval(days => s.new_days);
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('new', 'New on the shelves.', 'Arrived this week',
                                                                        core.discover_row(v_store.id, v_ids, v_n), '/row/new', s.row_min_items)), '[]');
    end if;

    -- 15. The city's kitchen favourites: the Settings words, most ordered in the city first.
    if s.regional_on then
      select array_agg(h.product_id order by coalesce(cs.orders, 0) desc, h.name) into v_ids
        from (select distinct on (h.group_key) h.* from pg_temp.home_shelf_now h where core.home_words_match(h.name, h.tags, s.regional_words)
               order by h.group_key, h.price) h
        left join pg_temp.home_city_sales cs on cs.product_id = h.product_id;
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('regional', v_city || ' kitchen favourites.', 'From kitchens across the city',
                                                                        core.discover_row(v_store.id, v_ids, v_n), '/row/regional', s.row_min_items)), '[]');
    end if;

    -- 16. Something different this week: the Settings words, a weekly turn (the customer's package
    --     leaves out what they bought and puts their tastes first).
    if s.different_on then
      select array_agg(h.product_id order by md5(h.product_id::text || to_char(now() at time zone 'Asia/Kolkata', 'IYYY-IW'))) into v_ids
        from (select distinct on (h.group_key) h.* from pg_temp.home_shelf_now h where core.home_words_match(h.name, h.tags, s.different_words)
               order by h.group_key, h.price) h;
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('different', 'Something different this week.', 'Millets and new tastes',
                                                                        core.discover_row(v_store.id, v_ids, v_n), '/row/different', s.row_min_items)), '[]');
    end if;

    -- 17. Good value this week.
    if s.deals_on then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('deals', 'Good value this week.', 'Real discounts on MRP',
                                                                        core.home_deals(v_store.id, v_n), '/row/deals', s.row_min_items)), '[]');
    end if;

    -- 18. Brands on the shelf: brands with two or more products in stock here, most ordered here first.
    if s.brands_on then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('brands', 'Brands on the shelf.', null,
        (select coalesce(jsonb_agg(b.j order by b.rank_orders desc, b.n desc, b.name), '[]'::jsonb) from (
           select br.name, count(*) as n, sum(coalesce(hs.orders, 0)) as rank_orders,
                  jsonb_build_object('id', br.id, 'name', br.name, 'slug', br.slug, 'logo_url', br.logo_url,
                                     'products', core.discover_row(v_store.id, array_agg(h.product_id order by coalesce(hs.orders, 0) desc, h.name), 2)) as j
             from pg_temp.home_shelf_now h
             join public.brands br on br.id = h.brand_id
             left join pg_temp.home_sales hs on hs.product_id = h.product_id
            group by br.id, br.name, br.slug, br.logo_url
           having count(*) >= 2
            order by sum(coalesce(hs.orders, 0)) desc, count(*) desc, br.name
            limit 8) b), '/row/brands', 2)), '[]');
    end if;

    -- 9. Morning deliveries: where the store takes bookings (10-minute).
    select case when v_store.id = any (m.store_ids) then jsonb_build_object('from', to_char(m.window_from, 'HH24:MI'), 'to', to_char(m.window_to, 'HH24:MI')) end
      into v_morning from public.morning_settings m where m.id;

    v_fees := core.fee_rules(v_store.id);
    -- The banners that reach everyone at the store (targeted ones come in the customer's package).
    select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'image_url', b.image_url, 'target_type', b.target_type, 'target_id', b.target_id)
                              order by b.sort_order, b.id), '[]'::jsonb) into v_banners
      from public.banners b
     where b.is_active and (b.starts_at is null or b.starts_at <= now()) and (b.ends_at is null or b.ends_at >= now())
       and coalesce(cardinality(b.pincodes), 0) = 0 and not coalesce(b.new_customers, false) and b.inactive_days is null
       and public.promo_reaches(b.store_ids, b.pincodes, b.sections, b.new_customers, b.inactive_days, null, v_store.id, null);
  end if;

  -- 14. The 2-day banner's free-delivery line (Pricing and margins: city-wide values).
  v_two_day := case when coalesce(core.pricing_value('two_day.delivery_fee', null), 0) = 0 or coalesce(core.pricing_value('two_day.free_delivery_from', null), 0) = 0
                      then 'Delivery is free on every 2-day order.'
                    else 'Delivery is free from ' || '₹' || to_char(core.pricing_value('two_day.free_delivery_from', null) / 100, 'FM99,99,999') || '.' end;

  -- 4. The chips: ours, by date and place.
  v_chips := jsonb_build_array(jsonb_build_object('kind', 'monthly', 'label', 'Monthly essentials', 'link', '/monthly'));
  if exists (select 1 from jsonb_array_elements(v_places) p where p <> 'null'::jsonb and p->>'kind' = 'big_packs') then
    v_chips := v_chips || jsonb_build_object('kind', 'big_packs', 'label', 'Big packs', 'link', '/row/big_packs');
  end if;
  if v_fresh_slug is not null then
    v_chips := v_chips || jsonb_build_object('kind', 'fresh', 'label', 'Fresh', 'link', '/category/' || v_fresh_slug);
  end if;
  if v_morning is not null and v_section = 'ten_min' then
    v_chips := v_chips || jsonb_build_object('kind', 'morning', 'label', 'Morning milk', 'link', '/account/morning-book');
  end if;
  if v_fest is not null then
    v_chips := v_chips || jsonb_build_object('kind', 'festival', 'label', v_fest->>'name', 'link', '/festival?id=' || (v_fest->>'festival_id'));
  end if;

  return jsonb_build_object(
    'format', 1, 'kind', 'store', 'source', p_source, 'section', v_section, 'city', v_city,
    'store', case when v_store.id is not null then jsonb_build_object('id', v_store.id, 'name', v_store.name, 'kind', v_store.kind) end,
    'categories', v_cats,
    'hero', jsonb_build_object('days', coalesce(v_hero, '{}'::jsonb), 'festival_day', v_fest->>'day', 'week_days', s.festival_week_days),
    'festival', v_fest,
    'chips', v_chips,
    'banners', coalesce(v_banners, '[]'::jsonb),
    'morning', case when v_section = 'ten_min' then v_morning end,
    'two_day_line', v_two_day,
    'fees', case when v_fees is not null then jsonb_build_object('delivery_fee', (v_fees->>'delivery_fee')::bigint, 'free_delivery_from', (v_fees->>'free_delivery_from')::bigint) end,
    'row_min_items', s.row_min_items,
    -- Places too thin to fill a row come back as null: left out.
    'places', (select coalesce(jsonb_agg(p order by n), '[]'::jsonb) from jsonb_array_elements(v_places) with ordinality e(p, n) where p <> 'null'::jsonb));
end;
$$;

-- Builds a store's package now (as nobody: the login is set aside so nothing personal can enter it).
create or replace function core.home_store_build(p_source text)
returns public.home_store_packages language plpgsql security definer set search_path = public as $$
declare
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_claims text := current_setting('request.jwt.claims', true);
  v_start timestamptz := clock_timestamp();
  v_body jsonb;
  v_row public.home_store_packages;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  begin
    v_body := core.home_store_body(p_source);
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if v_body is null then
    return null;
  end if;
  insert into public.home_store_packages as h (source, body, version, built_at, dirty_at, build_ms)
  values (p_source, v_body, left(md5(v_body::text), 16), now(), null, (extract(epoch from clock_timestamp() - v_start) * 1000)::integer)
  on conflict (source) do update set body = excluded.body, version = excluded.version, built_at = excluded.built_at,
                                     dirty_at = null, build_ms = excluded.build_ms
  returning * into v_row;
  return v_row;
end;
$$;

-- Whether a package is due: none yet, changed and built over a minute ago, or past the backstop.
create or replace function core.home_store_due(p public.home_store_packages)
returns boolean language sql stable as $$
  select p.source is null
      or (p.dirty_at is not null and p.built_at <= now() - interval '1 minute')
      or p.built_at <= now() - make_interval(mins => (core.home_rows()).package_backstop_minutes);
$$;

-- The package, rebuilt first when due (one rebuild at a time per store: another caller meanwhile gets
-- the one there is).
create or replace function core.home_store_current(p_source text)
returns public.home_store_packages language plpgsql security definer set search_path = public as $$
declare
  v public.home_store_packages;
begin
  select * into v from public.home_store_packages where source = p_source;
  if core.home_store_due(v) and pg_try_advisory_xact_lock(hashtext('home_store:' || p_source)) then
    v := coalesce(core.home_store_build(p_source), v);
  end if;
  return v;
end;
$$;

-- The source a caller may read: a store they may see (household stores for everyone; a B2B shop
-- only with its gate passed, 0099), or a default list.
create or replace function core.home_source_ok(p_source text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_source in ('list:dark_store', 'list:godown') then true
    when p_source ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      exists (select 1 from public.stores st where st.id = p_source::uuid) and public.can_see_store(p_source::uuid)
    else false
  end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The store's package for the apps and the website ("nothing changed" when the version matches)
-- ---------------------------------------------------------------------------------------------
-- Open without a login on purpose (no-login.sql): the store's public shelves, prices and words.
create or replace function public.home_store(p_source text, p_have text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.home_store_packages;
begin
  if not core.home_source_ok(p_source) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  -- A B2B shop's package is built as nobody, who may not see its shelves: the B2B Home (a later
  -- build) reads its own; here it stays empty rather than wrong.
  v := core.home_store_current(p_source);
  if v.source is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_have is not null and p_have = v.version then
    return jsonb_build_object('unchanged', true, 'version', v.version);
  end if;
  return v.body || jsonb_build_object('version', v.version, 'built_at', v.built_at);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Marking packages for a rebuild (each trigger only marks; the next read or the minute job builds)
-- ---------------------------------------------------------------------------------------------
create or replace function core.home_mark_all()
returns void language sql security definer set search_path = public as $$
  update public.home_store_packages set dirty_at = now() where dirty_at is null;
$$;

create or replace function core.home_mark_stores(p_stores uuid[])
returns void language sql security definer set search_path = public as $$
  update public.home_store_packages set dirty_at = now()
   where dirty_at is null and source in (select distinct x::text from unnest(coalesce(p_stores, '{}')) x);
$$;

-- Stock and prices at a store (statement level: one mark per change, however many rows).
create or replace function core.home_inventory_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform core.home_mark_stores((select array_agg(distinct store_id) from new_rows));
  elsif tg_op = 'DELETE' then
    perform core.home_mark_stores((select array_agg(distinct store_id) from old_rows));
  else
    -- Only what Home shows: the price, whether it is listed, and the free stock.
    perform core.home_mark_stores((select array_agg(distinct n.store_id) from new_rows n join old_rows o on o.store_id = n.store_id and o.product_id = n.product_id
                                    where n.price_override is distinct from o.price_override or n.listed is distinct from o.listed
                                       or (n.quantity - n.reserved) is distinct from (o.quantity - o.reserved)));
  end if;
  return null;
end;
$$;
create trigger home_inventory_ins after insert on public.inventory referencing new table as new_rows for each statement execute function core.home_inventory_changed();
create trigger home_inventory_upd after update on public.inventory referencing new table as new_rows old table as old_rows for each statement execute function core.home_inventory_changed();
create trigger home_inventory_del after delete on public.inventory referencing old table as old_rows for each statement execute function core.home_inventory_changed();

-- The catalogue, banners, festivals, fees and morning stores: every store's package.
create or replace function core.home_catalogue_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.home_mark_all();
  return null;
end;
$$;
create trigger home_products_changed after insert or update or delete on public.products for each statement execute function core.home_catalogue_changed();
create trigger home_banners_changed after insert or update or delete on public.banners for each statement execute function core.home_catalogue_changed();
create trigger home_categories_changed after insert or update or delete on public.categories for each statement execute function core.home_catalogue_changed();
create trigger home_product_categories_changed after insert or update or delete on public.product_categories for each statement execute function core.home_catalogue_changed();
create trigger home_category_overrides_changed after insert or update or delete on public.store_category_overrides for each statement execute function core.home_catalogue_changed();
create trigger home_festivals_changed after insert or update or delete on public.festivals for each statement execute function core.home_catalogue_changed();
create trigger home_festival_dates_changed after insert or update or delete on public.festival_dates for each statement execute function core.home_catalogue_changed();
create trigger home_pricing_changed after insert or update or delete on public.pricing_values for each statement execute function core.home_catalogue_changed();
create trigger home_morning_changed after update on public.morning_settings for each statement execute function core.home_catalogue_changed();
create trigger home_hero_changed after insert or update or delete on public.home_hero_days for each statement execute function core.home_catalogue_changed();
create trigger home_settings_changed after update on public.home_row_settings for each statement execute function core.home_catalogue_changed();

-- A customer's views or searches cleared (Account > What RationMart remembers): their arrangement
-- goes too, and the next open makes a new one from what is left.
create or replace function core.home_history_cleared()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.home_personal_packages where user_id in (select distinct user_id from old_rows where user_id is not null);
  return null;
end;
$$;
create trigger home_views_cleared after delete on public.product_views referencing old table as old_rows for each statement execute function core.home_history_cleared();
create trigger home_events_cleared after delete on public.analytics_events referencing old table as old_rows for each statement execute function core.home_history_cleared();

-- ---------------------------------------------------------------------------------------------
-- 7. The minute job (a fixed schedule: allowed automation; it only prepares what Home shows)
-- ---------------------------------------------------------------------------------------------
create or replace function public.run_home_packages()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  for r in select p.source from public.home_store_packages p where core.home_store_due(p) order by p.dirty_at nulls last, p.built_at limit 200 loop
    if pg_try_advisory_xact_lock(hashtext('home_store:' || r.source)) then
      if core.home_source_ok(r.source) or r.source like 'list:%' then
        perform core.home_store_build(r.source);
        n := n + 1;
      end if;
    end if;
  end loop;
  -- Arrangements older than a week are made again at the next open anyway.
  delete from public.home_personal_packages where built_on < core.ist_today() - 7;
  return n;
end;
$$;

create or replace function public.schedule_home_packages_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-home-packages', '* * * * *', 'select public.run_home_packages()');
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-home-packages', '* * * * *', 'select public.run_home_packages()');
  end if;
end $$;

-- The nightly rows (0118) and "Refresh now" mark the packages too (from 0118's definitions).
create or replace function public.run_discover_nightly()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb := core.discover_refresh(null);
begin
  perform core.home_mark_all();
  return v;
end;
$$;

create or replace function public.admin_refresh_discover()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v := core.discover_refresh(null);
  perform core.home_mark_all();
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. The customer's arrangement (once a day) and package (live rows)
-- ---------------------------------------------------------------------------------------------
-- The default order of the rows a customer's day can move (the boards' numbers 6 to 18).
create or replace function core.home_row_kinds()
returns text[] language sql immutable as $$
  select array['kitchen', 'popular', 'big_packs', 'combos', 'pairs', 'new', 'still', 'cook', 'regional', 'different', 'deals', 'brands'];
$$;

-- Makes the day's arrangement for a customer at a source (see the scoring rules at the top).
create or replace function core.home_arrange(p_uid uuid, p_source text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := case when p_source ~ '^[0-9a-f-]{36}$' then p_source::uuid end;
  v_personal boolean := core.discover_personal(p_uid);
  v_weights jsonb := '{}'::jsonb;
  v_bought uuid[];
  v_orders integer := 0;
  v_pkg jsonb;
  v_cats jsonb;
  v_groups jsonb := '[]'::jsonb;
  v_tiles jsonb := '{}'::jsonb;
  v_order jsonb := '{}'::jsonb;
  v_rows text[];
  v_scored jsonb := '{}'::jsonb;
  v_different uuid[];
  s public.home_row_settings := core.home_rows();
  k text;
  pl jsonb;
begin
  select count(*) into v_orders from public.orders o where o.user_id = p_uid and o.status not in ('cancelled', 'pending_payment');
  if v_personal then
    -- The weight of each category (and every category above it): orders 3, views 1, searches 1.
    with bought as (
      select oi.product_id, count(distinct o.id) as n
        from public.real_delivered_orders(now() - interval '180 days') o
        join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
       where o.user_id = p_uid group by oi.product_id
    ), viewed as (
      select v.product_id, 1 as n from public.product_views v where v.user_id = p_uid
    ), searched as (
      select f.product_id, count(*) as n
        from (select distinct e.query from public.analytics_events e
               where e.user_id = p_uid and e.event = 'search' and e.query is not null and e.created_at >= now() - interval '60 days'
               order by 1 limit 60) q
        cross join lateral (select p.id as product_id from public.products p
                             where p.is_active and p.search_text @@ plainto_tsquery('simple', q.query)
                             order by ts_rank(p.search_text, plainto_tsquery('simple', q.query)) desc, p.id limit 5) f
       group by f.product_id
    ), points as (
      select product_id, 3 * n as pts from bought union all select product_id, n from viewed union all select product_id, n from searched
    ), per_cat as (
      select u.slug, sum(pt.pts) as w
        from points pt
        join public.products p on p.id = pt.product_id
        cross join lateral unnest(core.home_category_up(p.category_id)) u(slug)
       group by u.slug
    )
    select coalesce(jsonb_object_agg(slug, w), '{}'::jsonb) into v_weights from per_cat;
    select coalesce(array_agg(x.product_id), '{}') into v_bought from (
      select distinct oi.product_id from public.real_delivered_orders(now() - interval '365 days') o
        join public.order_items oi on oi.order_id = o.id where o.user_id = p_uid) x;
  end if;

  v_pkg := (select body from public.home_store_packages where source = p_source);
  v_cats := coalesce(v_pkg->'categories', '[]'::jsonb);
  -- The category groups (departments) and the tiles in each, by weight, then the store's order.
  select coalesce(jsonb_agg(c->>'slug' order by coalesce((v_weights->>(c->>'slug'))::numeric, 0) desc, (c->>'sort_order')::int, c->>'name'), '[]'::jsonb)
    into v_groups from jsonb_array_elements(v_cats) c where c->>'parent_id' is null;
  select coalesce(jsonb_object_agg(g.slug, g.tiles), '{}'::jsonb) into v_tiles from (
    select d->>'slug' as slug,
           (select coalesce(jsonb_agg(c->>'slug' order by coalesce((v_weights->>(c->>'slug'))::numeric, 0) desc, (c->>'sort_order')::int, c->>'name'), '[]'::jsonb)
              from jsonb_array_elements(v_cats) c where c->>'parent_id' = d->>'id') as tiles
      from jsonb_array_elements(v_cats) d where d->>'parent_id' is null) g;

  -- The items of the store's rows: the customer's weighted categories first (by weight), then the store's order.
  for pl in select * from jsonb_array_elements(coalesce(v_pkg->'places', '[]'::jsonb)) loop
    k := pl->>'kind';
    continue when k not in ('fresh', 'kitchen', 'popular', 'big_packs', 'new', 'regional', 'deals', 'brands', 'combos', 'different');
    v_order := v_order || jsonb_build_object(k, (
      select coalesce(jsonb_agg(i->>'id' order by w desc, n), '[]'::jsonb) from (
        select i, n, case when k in ('brands', 'combos') then
                            coalesce((select max(coalesce((v_weights->>u)::numeric, 0))
                                        from jsonb_array_elements(case when k = 'brands' then i->'products' else i->'items' end) x
                                        cross join lateral unnest(core.home_category_up((x->>'category_id')::uuid)) u), 0)
                          else coalesce((select max(coalesce((v_weights->>u)::numeric, 0)) from unnest(core.home_category_up((i->>'category_id')::uuid)) u), 0) end as w
          from jsonb_array_elements(pl->'items') with ordinality e(i, n)) z));
    -- A row scores by how many of its items sit under the customer's weighted categories.
    v_scored := v_scored || jsonb_build_object(k, (
      select count(*) from jsonb_array_elements(pl->'items') i
       where exists (select 1 from unnest(core.home_category_up(coalesce((i->>'category_id'), (i->'products'->0->>'category_id'), (i->'items'->0->>'category_id'))::uuid)) u
                      where coalesce((v_weights->>u)::numeric, 0) > 0)));
  end loop;
  -- The customer's own rows score by their own items (kitchen basics, still on the shelf, cook tonight, pairs) when they have orders.
  if v_orders > 0 then
    v_scored := v_scored || jsonb_build_object('kitchen', 99, 'pairs', 1, 'cook', 1, 'still', 1);
  end if;

  -- The rows in the boards' order; a row with nothing of the customer's moves below those with something.
  select array_agg(r order by (coalesce((v_scored->>r)::int, 0) > 0 or not v_personal) desc, n) into v_rows
    from unnest(core.home_row_kinds()) with ordinality t(r, n);

  -- Something different: the Settings words, never bought, nearest the customer's categories first, then the week's turn.
  if v_store is not null then
    select array_agg(h.product_id order by w desc, md5(h.product_id::text || to_char(now() at time zone 'Asia/Kolkata', 'IYYY-IW'))) into v_different
      from (select x.product_id,
                   coalesce((select max(coalesce((v_weights->>u)::numeric, 0)) from unnest(core.home_category_up(x.category_id)) u), 0) as w
              from core.home_shelf(v_store) x
             where core.home_words_match(x.name, x.tags, s.different_words) and not (x.product_id = any (coalesce(v_bought, '{}')))) h;
  end if;

  return jsonb_build_object(
    'new_customer', v_orders = 0,
    'category_order', v_groups, 'tile_order', v_tiles,
    'place_order', to_jsonb(coalesce(v_rows, core.home_row_kinds())),
    'order', v_order,
    'different', to_jsonb(coalesce(v_different[1:60], '{}')),
    'bought', to_jsonb(coalesce(v_bought[1:400], '{}')),
    'store_version', v_pkg->>'version');
end;
$$;

-- The customer's package: the day's arrangement (made now when there is none for today) and their
-- own rows, read live. Login required; "nothing changed" when the version matches.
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
      v_items := core.discover_row(v_store, array(select c.product_id from public.customer_buy_again(200) c), 30);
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
    v_items := (select coalesce(jsonb_agg(c order by n), '[]'::jsonb) from jsonb_array_elements(public.recently_viewed(v_store, 30)) with ordinality e(c, n)
                 where not ((c->>'id')::uuid = any (v_bought)));
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('still', 'Still on the shelf.', 'Things looked at lately, still in stock', v_items, '/row/still', s.row_min_items)), '[]');
    -- 13. Cook tonight: the dishes they are closest to (0119).
    v_items := public.dishes_close_to(v_store, 6);
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('cook', 'Cook tonight: ' || lower(coalesce(v_items->0->>'name', '')) || '.',
                                                                      'Simple dishes, with what they need in one tap', v_items, '/cook', 1)), '[]');
    -- 16. Something different, for this customer.
    if s.different_on then
      v_items := core.discover_row(v_store, (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(a->'different', '[]')) x), v_n);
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
    'savings_month', coalesce((public.customer_savings('month')->>'total')::bigint, 0));
  v_version := left(md5(v_body::text), 16);
  if p_have is not null and p_have = v_version then
    return jsonb_build_object('unchanged', true, 'version', v_version);
  end if;
  return v_body || jsonb_build_object('version', v_version);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Console > Settings > Home rows (Console 1 = Console 2)
-- ---------------------------------------------------------------------------------------------
-- From 0118: the new switches, numbers and word lists; a change also marks every package.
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
      new_on = coalesce((p_patch->>'new_on')::boolean, new_on),
      big_packs_on = coalesce((p_patch->>'big_packs_on')::boolean, big_packs_on),
      regional_on = coalesce((p_patch->>'regional_on')::boolean, regional_on),
      different_on = coalesce((p_patch->>'different_on')::boolean, different_on),
      pair_min_orders = coalesce((p_patch->>'pair_min_orders')::int, pair_min_orders),
      combo_min_orders = coalesce((p_patch->>'combo_min_orders')::int, combo_min_orders),
      trend_min_orders = coalesce((p_patch->>'trend_min_orders')::int, trend_min_orders),
      trend_ratio = coalesce((p_patch->>'trend_ratio')::numeric, trend_ratio),
      morning_share_pct = coalesce((p_patch->>'morning_share_pct')::int, morning_share_pct),
      deal_min_pct = coalesce((p_patch->>'deal_min_pct')::int, deal_min_pct),
      fresh_shelf_days = coalesce((p_patch->>'fresh_shelf_days')::int, fresh_shelf_days),
      row_items = coalesce((p_patch->>'row_items')::int, row_items),
      row_min_items = coalesce((p_patch->>'row_min_items')::int, row_min_items),
      new_days = coalesce((p_patch->>'new_days')::int, new_days),
      big_pack_min_g = coalesce((p_patch->>'big_pack_min_g')::int, big_pack_min_g),
      festival_week_days = coalesce((p_patch->>'festival_week_days')::int, festival_week_days),
      package_backstop_minutes = coalesce((p_patch->>'package_backstop_minutes')::int, package_backstop_minutes),
      updated_at = now(), updated_by = auth.uid()
     where id;
    -- Word lists: a JSON array of words (2 to 40 letters each).
    if p_patch ? 'regional_words' or p_patch ? 'different_words' or p_patch ? 'big_pack_departments' then
      if (p_patch ? 'regional_words' and jsonb_typeof(p_patch->'regional_words') <> 'array')
         or (p_patch ? 'different_words' and jsonb_typeof(p_patch->'different_words') <> 'array')
         or (p_patch ? 'big_pack_departments' and jsonb_typeof(p_patch->'big_pack_departments') <> 'array') then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements_text(coalesce(p_patch->'regional_words', '[]') || coalesce(p_patch->'different_words', '[]')) w
                  where char_length(trim(w)) not between 2 and 40) then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements_text(coalesce(p_patch->'big_pack_departments', '[]')) d
                  where not exists (select 1 from public.categories c where c.slug = lower(trim(d)) and c.parent_id is null)) then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      update public.home_row_settings set
        regional_words = case when p_patch ? 'regional_words'
                              then (select array_agg(distinct lower(trim(w))) from jsonb_array_elements_text(p_patch->'regional_words') w) else regional_words end,
        different_words = case when p_patch ? 'different_words'
                               then (select array_agg(distinct lower(trim(w))) from jsonb_array_elements_text(p_patch->'different_words') w) else different_words end,
        big_pack_departments = case when p_patch ? 'big_pack_departments'
                                    then (select array_agg(distinct lower(trim(d))) from jsonb_array_elements_text(p_patch->'big_pack_departments') d) else big_pack_departments end
       where id;
    end if;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or not_null_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  v_after := core.home_rows();
  if (v_before.pair_min_orders, v_before.combo_min_orders, v_before.trend_min_orders, v_before.trend_ratio, v_before.morning_share_pct)
     is distinct from (v_after.pair_min_orders, v_after.combo_min_orders, v_after.trend_min_orders, v_after.trend_ratio, v_after.morning_share_pct) then
    perform core.discover_refresh(null);
  end if;
  -- Customers' arrangements follow the new rules from the next open.
  delete from public.home_personal_packages;
  return public.admin_home_row_settings();
end;
$$;

-- The hero card's words by the day, and how the packages stand.
create or replace function public.admin_home_packages()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'hero_days', coalesce((select jsonb_agg(jsonb_build_object('kind', h.kind, 'title', h.title, 'line', h.line, 'tiles', h.tiles,
                                                               'action_label', h.action_label, 'action_link', h.action_link) order by h.sort_order)
                             from public.home_hero_days h), '[]'::jsonb),
    'stores', (select count(*) from public.home_store_packages),
    'waiting', (select count(*) from public.home_store_packages where dirty_at is not null),
    'last_built_at', (select max(built_at) from public.home_store_packages),
    'slowest_ms', (select max(build_ms) from public.home_store_packages),
    'customers_today', (select count(*) from public.home_personal_packages where built_on = core.ist_today()));
end;
$$;

-- Change one day's words and tiles ([{label, link, image}], up to 4; links start with "/").
create or replace function public.admin_set_home_hero_day(p_kind text, p_title text, p_line text, p_tiles jsonb, p_action_label text, p_action_link text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_tiles is null or jsonb_typeof(p_tiles) <> 'array' or jsonb_array_length(p_tiles) > 4
     or exists (select 1 from jsonb_array_elements(p_tiles) t
                 where jsonb_typeof(t) <> 'object' or char_length(trim(coalesce(t->>'label', ''))) not between 2 and 30
                    or coalesce(t->>'link', '') !~ '^/' or char_length(t->>'link') > 200) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.home_hero_days set
      title = trim(p_title), line = nullif(trim(coalesce(p_line, '')), ''),
      tiles = (select coalesce(jsonb_agg(jsonb_build_object('label', trim(t->>'label'), 'link', trim(t->>'link'), 'image', nullif(trim(coalesce(t->>'image', '')), '')) order by n), '[]'::jsonb)
                 from jsonb_array_elements(p_tiles) with ordinality x(t, n)),
      action_label = coalesce(nullif(trim(coalesce(p_action_label, '')), ''), action_label),
      action_link = coalesce(nullif(trim(coalesce(p_action_link, '')), ''), action_link),
      updated_at = now(), updated_by = auth.uid()
     where kind = p_kind;
    if not found then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  exception when check_violation or not_null_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return public.admin_home_packages();
end;
$$;

-- "Rebuild now": every store's package on the next open or minute.
create or replace function public.admin_rebuild_home_packages()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.home_store_packages set dirty_at = now(), built_at = least(built_at, now() - interval '1 minute');
  delete from public.home_personal_packages;
  return public.admin_home_packages();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Who may call what (0062: nothing without a login unless on purpose)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.home_day_kind(timestamptz, date, integer), core.home_pack_grams(text, integer), core.home_words_match(text, text[], text[]), core.home_join_labels(text[]),
  core.home_category_up(uuid), core.home_shelf(uuid), core.home_fresh(uuid, integer), core.home_deals(uuid, integer), core.home_combos(uuid, integer),
  core.home_place(text, text, text, jsonb, text, integer), core.home_store_body(text), core.home_store_build(text), core.home_store_due(public.home_store_packages),
  core.home_store_current(text), core.home_source_ok(text), core.home_mark_all(), core.home_mark_stores(uuid[]), core.home_inventory_changed(),
  core.home_catalogue_changed(), core.home_history_cleared(), core.home_row_kinds(), core.home_arrange(uuid, text)
  from public, anon, authenticated;

-- The store's package: open to visitors on purpose (public shelves; nothing personal).
revoke execute on function public.home_store(text, text) from public;
grant execute on function public.home_store(text, text) to anon, authenticated, service_role;

revoke execute on function public.home_personal(text, text), public.admin_home_packages(), public.admin_set_home_hero_day(text, text, text, jsonb, text, text),
  public.admin_rebuild_home_packages(), public.admin_set_home_row_settings(jsonb), public.admin_refresh_discover() from public, anon;
grant execute on function public.home_personal(text, text), public.admin_home_packages(), public.admin_set_home_hero_day(text, text, text, jsonb, text, text),
  public.admin_rebuild_home_packages(), public.admin_set_home_row_settings(jsonb), public.admin_refresh_discover() to authenticated, service_role;

revoke execute on function public.run_home_packages(), public.schedule_home_packages_job(), public.run_discover_nightly() from public, anon, authenticated;
grant execute on function public.run_home_packages(), public.schedule_home_packages_job(), public.run_discover_nightly() to service_role;
