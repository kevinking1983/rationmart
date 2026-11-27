-- 0119 (dishes build): recipes from what customers buy, Cook tonight and the festival planner
-- (the customer redesign of 28 Nov 2026: "You're close to these dishes", Cook tonight, Festival planner).
--
-- None of this is AI: every answer comes from fixed rules on the customer's own purchases and a
-- recipe book the team writes and reviews in the Console. Nothing is added to a cart here; the
-- customer reads the list and taps Add.
--
-- 1. The recipe book: dishes (name, short line, cuisine, meals, veg, the people it starts at, minutes,
--    photo, on/off) and dish_ingredients (what the customer reads, the product words and/or the shelf
--    that match it, the quantity per person in g, ml, pieces or bunches, garnish (optional), kitchen
--    basics such as salt and oil (never counted as missing), and how many days a fresh item is
--    likely still at home). Seeded with 40 everyday home dishes, Telangana and Andhra first.
--    Console > Catalogue > Dishes edits them and switches them on and off (admins). The seeded book
--    shows "To review" until a person presses Reviewed or saves a change (their name and the time).
-- 2. Matching (core.dish_spec_matches): an ingredient matches a product when every word of one of its
--    names starts a word of the product's name or tags (as a shopping list line is read: "toor dal"
--    finds Toor Dal and Tata Sampann Toor Dal; a customer word such as "kandi pappu" reads as the
--    catalogue word it means), on its shelf if it has one, and without any of its "not" words
--    ("tomato" without "cherry"). The product picked at a location: the one the customer bought before,
--    then a size that can be measured against the quantity, then the cheapest way to cover it, then
--    the plainest name. Pack sizes from the product's size (or its unit label).
-- 3. "Still at home" (core.dish_pantry): what the customer bought in their own 10-minute and 2-day
--    orders that went through (not cancelled, refunded or waiting) within the last recent_days
--    (Settings, 45), and for fresh items only within the least of the product's shelf life (its own,
--    else its kind's: 0109) and the ingredient's own keeps_days. Business (B2B) orders do not count.
--    Customers who turned personal suggestions off (0041) get no "you already have" and no dishes row.
-- 4. dishes_close_to(store): dishes where the customer has most of the main ingredients (at least
--    min_have, and more than they need) and needs 1 to max_to_add (Settings, 3) items, every one in
--    stock here; with why ("You often buy paneer", "Goes with your moong dal", "You have most of it
--    already"), what they have, what to add with quantity and price, and the total. Fewest to add first.
-- 5. cook_tonight(dish, people, store): the dish's list for that many people, pantry-aware, each line a
--    product in stock with its packs; plan_meals(dishes[], people, store): several dishes in one list,
--    quantities added up per product and rounded to whole packs. dishes_list: the recipe book.
-- 6. The festival planner: festivals (name, region, short line, on/off), festival_dates (one day per
--    year), festival_items (what, the quantity for a family of 4) and festival_dishes (its recipes).
--    Seeded with Hyderabad's main festivals, 2026 and 2027, only with dates from published calendars.
--    festival_plan(festival, people, store) (with last year's festival buying, the customer's own),
--    upcoming_festival(store) (the next within festival_days, Settings, 21, for the home "season"
--    row) and festivals_coming(). Console > Catalogue > Festivals.
-- 7. Settings (dish_settings, one row, in the settings log): recent_days, max_to_add, min_have,
--    festival_days. Console > Catalogue > Dishes.
--
-- Who sees what: every customer function returns only the caller's own purchases (auth.uid()); the
-- recipe book, Cook tonight, plan_meals and the festival planner also work before login (catalogue
-- and stock only, like search; no pantry), dishes_close_to needs a login. B2B shops only with
-- access (can_see_store, 0099); products without a photo are never offered (0108).
-- New tables and functions only; nothing existing is replaced. Added to an existing table: one index on
-- products (products_dish_words_idx, the words of name and tags). A setting-log trigger on the new
-- dish_settings table (core.log_setting_change, 0101).

-- ---------------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------------
create table public.dishes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  name text not null check (length(trim(name)) between 2 and 60),
  short_line text check (short_line is null or length(short_line) <= 140),
  -- "Telangana and Andhra", "South Indian", "North Indian", "Everyday".
  cuisine text not null check (length(trim(cuisine)) between 2 and 40),
  meals text[] not null check (cardinality(meals) > 0 and meals <@ array['breakfast', 'lunch', 'dinner', 'snack']),
  is_veg boolean not null default true,
  -- The number of people the dish starts at (its quantities are per person).
  serves integer not null default 4 check (serves between 1 and 20),
  minutes integer check (minutes is null or minutes between 5 and 300),
  photo_url text check (photo_url is null or length(photo_url) <= 1000),
  sort_order integer not null default 100,
  active boolean not null default true,
  -- A person checked the recipe (the seeded book waits for it: "To review" in the Console).
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
comment on table public.dishes is 'The recipe book (Console > Dishes): home dishes matched against customers'' own purchases by fixed rules (0119). Not AI.';

create table public.dish_ingredients (
  id uuid primary key default gen_random_uuid(),
  dish_id uuid not null references public.dishes (id) on delete cascade,
  sort_order integer not null default 0,
  -- What the customer reads ("Toor dal", "Curry leaves").
  label text not null check (length(trim(label)) between 2 and 60),
  -- Names of the product family: every word of one of them starts a word of the product's name or tags.
  words text[] not null default '{}' check (cardinality(words) <= 10),
  -- Only products on this shelf (or under it).
  category_slug text check (category_slug is null or length(category_slug) <= 120),
  -- Products with all the words of any of these are left out ("cherry" for tomatoes).
  not_words text[] not null default '{}' check (cardinality(not_words) <= 20),
  per_person numeric not null check (per_person > 0 and per_person <= 5000),
  unit text not null check (unit in ('g', 'ml', 'piece', 'bunch')),
  -- Garnish: listed, never counted as missing, not ticked.
  optional boolean not null default false,
  -- Kitchen basics most homes have (salt, oil, turmeric, mustard seeds): listed, not counted, not ticked.
  basic boolean not null default false,
  -- Fresh items: how many days after buying it is likely still at home (the product's shelf life,
  -- when shorter, wins). Staples: empty (the recent days in Settings).
  keeps_days integer check (keeps_days is null or keeps_days between 1 and 365),
  check (cardinality(words) > 0 or category_slug is not null)
);
create index dish_ingredients_dish_idx on public.dish_ingredients (dish_id, sort_order);

create table public.dish_settings (
  id boolean primary key default true check (id),
  -- Purchases this recent count as still at home (staples); fresh items only within their shelf life.
  recent_days integer not null default 45 check (recent_days between 14 and 90),
  -- "You're close to these dishes": at most this many items to add ...
  max_to_add integer not null default 3 check (max_to_add between 1 and 5),
  -- ... and at least this many main ingredients the customer has (and more than they need).
  min_have integer not null default 2 check (min_have between 1 and 6),
  -- The home "season" row shows a festival this many days before it.
  festival_days integer not null default 21 check (festival_days between 3 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.dish_settings (id) values (true) on conflict do nothing;
create trigger log_setting_change after update on public.dish_settings
  for each row execute function core.log_setting_change('dishes');

create table public.festivals (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  name text not null check (length(trim(name)) between 2 and 60),
  short_line text check (short_line is null or length(short_line) <= 160),
  region text not null default 'Hyderabad' check (length(trim(region)) between 2 and 60),
  sort_order integer not null default 100,
  active boolean not null default true,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

-- One main day per festival and year (a date the team is sure of; a moon-sighted day marked in the note).
create table public.festival_dates (
  festival_id uuid not null references public.festivals (id) on delete cascade,
  day date not null,
  note text check (note is null or length(note) <= 200),
  primary key (festival_id, day)
);
create unique index festival_dates_one_a_year on public.festival_dates (festival_id, (extract(year from day)));
create index festival_dates_day_idx on public.festival_dates (day);

create table public.festival_items (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete cascade,
  sort_order integer not null default 0,
  label text not null check (length(trim(label)) between 2 and 60),
  words text[] not null default '{}' check (cardinality(words) <= 10),
  category_slug text check (category_slug is null or length(category_slug) <= 120),
  not_words text[] not null default '{}' check (cardinality(not_words) <= 20),
  -- For a family of 4 (scaled to the people chosen).
  quantity numeric not null check (quantity > 0 and quantity <= 100000),
  unit text not null check (unit in ('g', 'ml', 'piece', 'bunch')),
  -- Not every home buys it (meat for Bonalu): listed, not ticked.
  optional boolean not null default false,
  check (cardinality(words) > 0 or category_slug is not null)
);
create index festival_items_festival_idx on public.festival_items (festival_id, sort_order);

create table public.festival_dishes (
  festival_id uuid not null references public.festivals (id) on delete cascade,
  dish_id uuid not null references public.dishes (id) on delete cascade,
  primary key (festival_id, dish_id)
);

-- Read and written only through the functions below (admins edit, customers read the answers).
do $$
declare
  t text;
begin
  foreach t in array array['dishes', 'dish_ingredients', 'dish_settings', 'festivals', 'festival_dates', 'festival_items', 'festival_dishes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%s admin read" on public.%I for select using (public.is_admin())', t, t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select on table public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Matching ingredients to products, pack sizes and what is still at home
-- ---------------------------------------------------------------------------------------------
-- One line to match: a key, the product words, the shelf, the "not" words, the quantity and unit,
-- how long a fresh item keeps, and whether to pick a product at the location.
create type core.dish_spec as (key text, words text[], category_slug text, not_words text[], qty numeric, unit text, keeps_days integer, pick boolean);

-- "Toor Dal (Loose)" -> {toor, dal, loose}.
create or replace function core.dish_words(p text)
returns text[] language sql immutable parallel safe as $$
  select coalesce(array_agg(t.m[1] order by t.o), '{}') from regexp_matches(lower(coalesce(p, '')), '([a-z0-9]+)', 'g') with ordinality as t(m, o);
$$;

-- The words of a product's name and tags, for "every word starts one of them" (a prefix search, as
-- "chilli" finds "Chillies"). Indexed on products so matching a whole recipe book takes milliseconds.
create or replace function core.dish_product_words(p_name text, p_tags text[])
returns tsvector language sql immutable parallel safe as $$
  select to_tsvector('simple', coalesce(p_name, '') || ' ' || public.immutable_array_to_text(p_tags));
$$;
create index products_dish_words_idx on public.products using gin (core.dish_product_words(name, tags));

-- The same words as a prefix search ("toor:* & dal:*"), so the product search index finds the candidates.
create or replace function core.dish_tsquery(p_ws text[])
returns tsquery language sql immutable parallel safe as $$
  select to_tsquery('simple', coalesce(nullif(regexp_replace(public.immutable_array_to_text(array(select w || ':*' from unnest(p_ws) w)::text[]), ' ', ' & ', 'g'), ''), 'x'));
$$;

-- The names as written, plus the catalogue word a customer word means ("kandi pappu" -> "toor dal").
create or replace function core.dish_alternatives(p_words text[])
returns text[] language sql stable set search_path = public as $$
  select coalesce(array_agg(distinct x.a), '{}')
    from (select lower(trim(w)) as a from unnest(coalesce(p_words, '{}')) w where trim(w) <> ''
          union
          select lower(trim(sw.means)) from public.search_words sw where lower(sw.term) = any (array(select lower(trim(w)) from unnest(coalesce(p_words, '{}')) w))) x
   where cardinality(core.dish_words(x.a)) > 0;
$$;

-- A shelf and everything under it.
create or replace function core.category_subtree(p_slug text)
returns setof uuid language sql stable set search_path = public as $$
  with recursive t as (
    select c.id, 0 as depth from public.categories c where c.slug = p_slug
    union all
    select c.id, t.depth + 1 from public.categories c join t on c.parent_id = t.id where t.depth < 6
  )
  select id from t;
$$;

-- The products (any location, active, never a basin) each line matches. Lines with the same words,
-- shelf and "not" words are matched once (onions are in most dishes).
create or replace function core.dish_spec_matches(p_specs core.dish_spec[])
returns table (key text, product_id uuid) language sql stable security definer set search_path = public as $$
  with s as materialized (
    select x.key, coalesce(x.words, '{}') as words, nullif(trim(x.category_slug), '') as slug, coalesce(x.not_words, '{}') as not_words
      from unnest(p_specs) x
  ), u as materialized (
    select row_number() over () as u, t.words, t.slug, t.not_words
      from (select distinct s.words, s.slug, s.not_words from s) t
  ), alts as (
    select u.u, core.dish_words(a) as ws from u cross join lateral unnest(core.dish_alternatives(u.words)) a
  ), shelves as (
    select t.slug, pc.product_id
      from (select distinct u.slug from u where u.slug is not null) t
      cross join lateral core.category_subtree(t.slug) c(id)
      join public.product_categories pc on pc.category_id = c.id
  ), by_words as (
    select distinct a.u, p.id as product_id
      from alts a join public.products p on core.dish_product_words(p.name, p.tags) @@ core.dish_tsquery(a.ws)
  ), cand as (
    select w.u, w.product_id from by_words w join u on u.u = w.u
     where u.slug is null or exists (select 1 from shelves sh where sh.slug = u.slug and sh.product_id = w.product_id)
    union
    select u.u, sh.product_id from u join shelves sh on sh.slug = u.slug where cardinality(u.words) = 0
  ), ok as materialized (
    select c.u, c.product_id
      from cand c join u on u.u = c.u join public.products p on p.id = c.product_id
      cross join lateral (select core.dish_product_words(p.name, p.tags) as v) pw
     where p.is_active and not p.is_basin
       and not exists (select 1 from unnest(u.not_words) nw where pw.v @@ core.dish_tsquery(core.dish_words(nw)))
  )
  select s.key, ok.product_id
    from s join u on u.words = s.words and u.slug is not distinct from s.slug and u.not_words = s.not_words
    join ok on ok.u = u.u;
$$;

-- A product's pack: its size, else its unit label ("500 g", "1 L", "6 pcs", "1 bunch", "1 dozen", "Pack of 4").
create or replace function core.dish_pack(p_size_amount integer, p_size_unit text, p_unit_label text)
returns table (amount numeric, unit text) language plpgsql immutable set search_path = public as $$
declare
  m text[];
  v_label text := lower(coalesce(p_unit_label, ''));
begin
  if p_size_amount is not null and p_size_unit is not null then
    amount := p_size_amount; unit := p_size_unit; return next; return;
  end if;
  select ua.amount, case ua.base when 'pc' then 'piece' else ua.base end into amount, unit from public.unit_amount(p_unit_label) ua limit 1;
  if amount is not null and amount > 0 then return next; return; end if;
  m := regexp_match(v_label, '(\d+)\s*bunch');
  if m is not null then amount := m[1]::numeric; unit := 'bunch'; return next; return; end if;
  m := regexp_match(v_label, '(\d+)\s*dozen');
  if m is not null then amount := m[1]::numeric * 12; unit := 'piece'; return next; return; end if;
  m := regexp_match(v_label, 'pack of (\d+)');
  if m is not null then amount := m[1]::numeric; unit := 'piece'; return next; return; end if;
end;
$$;

-- Whole packs to cover a quantity; null when the pack cannot be measured against it (then 1 pack).
-- Grams and millilitres are taken as the same for rounding (oil, ghee, milk).
create or replace function core.dish_packs(p_qty numeric, p_unit text, p_amount numeric, p_pack_unit text)
returns integer language sql immutable parallel safe as $$
  select case when p_amount is null or p_amount <= 0 or p_qty is null then null
              when p_unit = p_pack_unit or (p_unit in ('g', 'ml') and p_pack_unit in ('g', 'ml'))
                then greatest(1, ceil(p_qty / p_amount - 0.0001))::int
         end;
$$;

-- "250 g", "1.5 kg", "750 ml", "2 L", "3 pieces", "1 bunch".
create or replace function core.dish_amount_text(p_qty numeric, p_unit text)
returns text language sql immutable parallel safe as $$
  select case
    when p_unit in ('g', 'ml') then
      case when p_qty >= 1000 then trim_scale(round(p_qty / 1000, 1))::text || case p_unit when 'g' then ' kg' else ' L' end
           else (case when p_qty >= 100 then round(p_qty / 10) * 10 when p_qty >= 20 then round(p_qty / 5) * 5 else greatest(1, round(p_qty)) end)::int::text
                || case p_unit when 'g' then ' g' else ' ml' end end
    when p_unit = 'piece' then ceil(p_qty)::int::text || case when ceil(p_qty) = 1 then ' piece' else ' pieces' end
    when p_unit = 'bunch' then ceil(p_qty)::int::text || case when ceil(p_qty) = 1 then ' bunch' else ' bunches' end
  end;
$$;

-- What the customer bought in the last 180 days (their own 10-minute and 2-day orders that went
-- through, never a business order), with how many orders in the last 90 days and the shelf life.
-- Empty without a login or when they turned personal suggestions off.
create or replace function core.dish_pantry(p_uid uuid)
returns table (product_id uuid, last_at timestamptz, orders_90 integer, shelf_days integer)
language sql stable security definer set search_path = public as $$
  with b as (
    select oi.product_id, max(coalesce(o.delivered_at, o.created_at)) as last_at,
           count(distinct o.id) filter (where o.created_at >= now() - interval '90 days')::int as orders_90
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
     where p_uid is not null and o.user_id = p_uid
       and o.created_at >= now() - interval '180 days'
       and o.channel <> 'b2b'
       and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery', 'delivered')
       and oi.quantity > 0
       and not exists (select 1 from public.customer_preferences cp where cp.user_id = p_uid and not cp.personal_suggestions)
     group by oi.product_id
  )
  select b.product_id, b.last_at, b.orders_90, l.shelf_life_days
    from b
    left join core.legal_details(coalesce((select array_agg(b2.product_id) from b b2), '{}'::uuid[])) l on l.product_id = b.product_id;
$$;

-- Each line: whether it is still at home, whether the customer buys it often (3 or more orders in 90
-- days), and the product picked at the location with its packs (fewer when stock is short: enough false).
create or replace function core.dish_lines(p_specs core.dish_spec[], p_store_id uuid, p_uid uuid)
returns table (key text, have boolean, often boolean, product_id uuid, name text, unit_label text, image text, price bigint, mrp bigint,
               packs integer, enough boolean, mine boolean)
language sql stable security definer set search_path = public as $$
  with s as (select x.* from unnest(p_specs) x),
  st as (select coalesce((select d.recent_days from public.dish_settings d where d.id), 45) as recent_days),
  m as (select * from core.dish_spec_matches(p_specs)),
  pan as (select * from core.dish_pantry(p_uid)),
  h as (
    select s.key,
           bool_or(pn.last_at >= now() - make_interval(days => least(st.recent_days, pn.shelf_days, s.keeps_days))) as have,
           bool_or(pn.orders_90 >= 3) as often
      from s cross join st join m on m.key = s.key join pan pn on pn.product_id = m.product_id
     group by s.key
  ),
  c as (
    select s.key, p.id, p.name, p.unit_label, p.images[1] as image, coalesce(ss.price_override, p.price) as price, p.mrp, ss.available,
           core.dish_packs(s.qty, s.unit, pk.amount, pk.unit) as packs,
           exists (select 1 from pan where pan.product_id = p.id) as mine,
           cardinality(core.dish_words(p.name)) as name_words
      from s
      join m on m.key = s.key
      join public.products p on p.id = m.product_id
      join public.store_stock ss on ss.product_id = p.id and ss.store_id = p_store_id and ss.listed and ss.available > 0
      left join lateral core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk on true
     where p_store_id is not null and s.pick and p.orderable and not p.admin_hidden and core.has_photo(p.images)
  ),
  best as (
    select distinct on (c.key) c.* from c
     order by c.key, c.mine desc, (c.packs is not null) desc, coalesce(c.packs, 1) * c.price, c.name_words, c.name, c.id
  )
  select s.key, coalesce(h.have, false), coalesce(h.often, false), b.id, b.name, b.unit_label, b.image, b.price, b.mrp,
         case when b.id is not null then least(coalesce(b.packs, 1), b.available, 20) end,
         case when b.id is not null then coalesce(b.packs, 1) <= least(b.available, 20) end,
         coalesce(b.mine, false)
    from s left join h on h.key = s.key left join best b on b.key = s.key;
$$;

revoke execute on function core.dish_words(text), core.dish_product_words(text, text[]), core.dish_tsquery(text[]),
  core.dish_alternatives(text[]), core.category_subtree(text), core.dish_spec_matches(core.dish_spec[]),
  core.dish_pack(integer, text, text), core.dish_packs(numeric, text, numeric, text), core.dish_amount_text(numeric, text),
  core.dish_pantry(uuid), core.dish_lines(core.dish_spec[], uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Customers: the recipe book, You're close to these dishes, Cook tonight, a week of meals
-- ---------------------------------------------------------------------------------------------
create or replace function core.dish_card(d public.dishes)
returns jsonb language sql stable as $$
  select jsonb_build_object('dish_id', d.id, 'slug', d.slug, 'name', d.name, 'short_line', d.short_line, 'cuisine', d.cuisine,
                            'meals', to_jsonb(d.meals), 'is_veg', d.is_veg, 'serves', d.serves, 'minutes', d.minutes, 'photo_url', d.photo_url);
$$;
revoke execute on function core.dish_card(public.dishes) from public, anon, authenticated;

-- The recipe book (switched-on dishes), optionally one meal.
create or replace function public.dishes_list(p_meal text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(core.dish_card(d) order by d.sort_order, d.name), '[]'::jsonb)
    from public.dishes d
   where d.active and (p_meal is null or p_meal = any (d.meals));
$$;

-- "You're close to these dishes" (home, right after Buy again): the customer's own purchases only.
create or replace function public.dishes_close_to(p_store_id uuid, p_limit integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_set public.dish_settings%rowtype;
  v_specs core.dish_spec[];
  v_out jsonb;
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
         order by per.need_n, per.have_n desc, per.total, d.sort_order, d.name), '[]'::jsonb)
    into v_out
    from (select per.* from per join public.dishes d on d.id = per.dish_id
           where per.need_n between 1 and v_set.max_to_add and per.missing_n = 0
             and per.have_n >= v_set.min_have and per.have_n > per.need_n
           order by per.need_n, per.have_n desc, per.total, d.sort_order, d.name
           limit greatest(1, least(coalesce(p_limit, 6), 20))) per
    join public.dishes d on d.id = per.dish_id;
  return v_out;
end;
$$;

-- Cook tonight: one dish for that many people. Each line: what the recipe needs, whether it is
-- probably already in the kitchen, the product in stock here with its packs; "suggested" lines are
-- the ones the screen ticks (not at home, not garnish, not a kitchen basic).
create or replace function public.cook_tonight(p_dish_id uuid, p_people integer default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_dish public.dishes%rowtype;
  v_people integer;
  v_store uuid := case when p_store_id is not null and public.can_see_store(p_store_id) then p_store_id end;
  v_specs core.dish_spec[];
  v_lines jsonb;
begin
  select * into v_dish from public.dishes where id = p_dish_id and active;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_people := least(greatest(coalesce(p_people, v_dish.serves), 1), 20);
  select array_agg(row(i.id::text, i.words, i.category_slug, i.not_words, i.per_person * v_people, i.unit, i.keeps_days, true)::core.dish_spec)
    into v_specs from public.dish_ingredients i where i.dish_id = v_dish.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'label', i.label, 'amount', core.dish_amount_text(i.per_person * v_people, i.unit), 'optional', i.optional, 'basic', i.basic,
           'have', l.have, 'suggested', not l.have and not i.optional and not i.basic,
           'product', case when l.product_id is not null then jsonb_build_object('product_id', l.product_id, 'name', l.name, 'unit_label', l.unit_label,
                                                                                 'image', l.image, 'price', l.price, 'mrp', l.mrp) end,
           'quantity', l.packs, 'line_total', l.price * l.packs, 'enough', l.enough)
         order by i.sort_order, i.id), '[]'::jsonb)
    into v_lines
    from public.dish_ingredients i join core.dish_lines(coalesce(v_specs, '{}'), v_store, auth.uid()) l on l.key = i.id::text
   where i.dish_id = v_dish.id;
  return core.dish_card(v_dish) || jsonb_build_object(
    'people', v_people,
    'lines', v_lines,
    'have', coalesce((select jsonb_agg(e->'label') from jsonb_array_elements(v_lines) e where (e->>'have')::boolean), '[]'::jsonb),
    'unavailable', coalesce((select jsonb_agg(e->'label') from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' = 'null'::jsonb), '[]'::jsonb),
    'items', (select count(*) from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' <> 'null'::jsonb),
    'total', coalesce((select sum((e->>'line_total')::bigint) from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' <> 'null'::jsonb), 0));
end;
$$;

-- A week of meals in one list: each dish as many times as it is chosen (up to 21), the quantities
-- of the same product added up and rounded to whole packs; what is at home listed apart.
create or replace function public.plan_meals(p_dish_ids uuid[], p_people integer default 4, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_people integer := least(greatest(coalesce(p_people, 4), 1), 20);
  v_store uuid := case when p_store_id is not null and public.can_see_store(p_store_id) then p_store_id end;
  v_specs core.dish_spec[];
  v_out jsonb;
begin
  if coalesce(cardinality(p_dish_ids), 0) = 0 or cardinality(p_dish_ids) > 21 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Each ingredient once, with its quantity for every time its dish is chosen.
  with chosen as (
    select d.id, count(*) as times from unnest(p_dish_ids) x(id) join public.dishes d on d.id = x.id and d.active group by d.id
  )
  select array_agg(row(i.id::text, i.words, i.category_slug, i.not_words, i.per_person * v_people * c.times, i.unit, i.keeps_days, true)::core.dish_spec)
    into v_specs
    from chosen c join public.dish_ingredients i on i.dish_id = c.id;
  if v_specs is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  with l as (
    select l.*, i.label, i.optional, i.basic, i.sort_order, d.name as dish, d.sort_order as dish_order, s.qty, s.unit
      from core.dish_lines(v_specs, v_store, auth.uid()) l
      join public.dish_ingredients i on i.id::text = l.key
      join public.dishes d on d.id = i.dish_id
      join unnest(v_specs) s on s.key = l.key
  ),
  -- On the list: what is not at home. The same product from several dishes becomes one line.
  wanted as (
    select l.*, not l.optional and not l.basic as main from l where not l.have and l.product_id is not null
  ),
  merged as (
    select w.product_id, min(w.name) as name, min(w.unit_label) as unit_label, min(w.image) as image, min(w.price) as price, min(w.mrp) as mrp,
           array_agg(distinct w.label) as labels, array_agg(distinct w.dish) as dishes, bool_or(w.main) as suggested,
           min(w.dish_order * 1000 + w.sort_order) as ord,
           sum(w.qty) filter (where w.unit in ('g', 'ml')) as mass, sum(w.qty) filter (where w.unit = 'piece') as pieces,
           sum(w.qty) filter (where w.unit = 'bunch') as bunches
      from wanted w group by w.product_id
  ),
  packed as (
    select m.*, ss.available,
           greatest(1, coalesce(core.dish_packs(m.mass, 'g', pk.amount, pk.unit), 0), coalesce(core.dish_packs(m.pieces, 'piece', pk.amount, pk.unit), 0),
                    coalesce(core.dish_packs(m.bunches, 'bunch', pk.amount, pk.unit), 0)) as need_packs
      from merged m
      join public.products p on p.id = m.product_id
      join public.store_stock ss on ss.product_id = m.product_id and ss.store_id = v_store
      left join lateral core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk on true
  )
  select jsonb_build_object(
    'people', v_people,
    'dishes', (select coalesce(jsonb_agg(core.dish_card(d) || jsonb_build_object('times', c.times) order by d.sort_order, d.name), '[]'::jsonb)
                 from (select x.id, count(*) as times from unnest(p_dish_ids) x(id) group by x.id) c join public.dishes d on d.id = c.id and d.active),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_id', pk.product_id, 'name', pk.name, 'unit_label', pk.unit_label, 'image', pk.image,
                                                           'price', pk.price, 'mrp', pk.mrp, 'for', to_jsonb(pk.labels), 'dishes', to_jsonb(pk.dishes),
                                                           'suggested', pk.suggested, 'quantity', least(pk.need_packs, pk.available, 20),
                                                           'line_total', pk.price * least(pk.need_packs, pk.available, 20),
                                                           'enough', pk.need_packs <= least(pk.available, 20))
                                        order by not pk.suggested, pk.ord) from packed pk), '[]'::jsonb),
    'have', coalesce((select jsonb_agg(distinct l.label) from l where l.have and not l.basic), '[]'::jsonb),
    'unavailable', coalesce((select jsonb_agg(distinct l.label) from l where not l.have and l.product_id is null and not l.optional and not l.basic), '[]'::jsonb),
    'total', coalesce((select sum(pk.price * least(pk.need_packs, pk.available, 20)) from packed pk where pk.suggested), 0))
    into v_out;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Customers: the festival planner
-- ---------------------------------------------------------------------------------------------
-- A festival's list for that many people (its quantities are for a family of 4), pantry-aware,
-- each line a product in stock here; its recipes; and last year's festival buying (the caller's own:
-- the products in their orders in the 21 days up to the festival's last date).
create or replace function public.festival_plan(p_festival_id uuid, p_people integer default 4, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_f public.festivals%rowtype;
  v_people integer := least(greatest(coalesce(p_people, 4), 1), 20);
  v_store uuid := case when p_store_id is not null and public.can_see_store(p_store_id) then p_store_id end;
  v_uid uuid := auth.uid();
  v_specs core.dish_spec[];
  v_lines jsonb;
  v_next date;
  v_last date;
  v_last_items jsonb;
begin
  select * into v_f from public.festivals where id = p_festival_id and active;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_next := (select min(day) from public.festival_dates where festival_id = v_f.id and day >= core.ist_today());
  v_last := (select max(day) from public.festival_dates where festival_id = v_f.id and day < core.ist_today());
  select array_agg(row(it.id::text, it.words, it.category_slug, it.not_words, it.quantity * v_people / 4.0, it.unit, null, true)::core.dish_spec)
    into v_specs from public.festival_items it where it.festival_id = v_f.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'label', it.label, 'amount', core.dish_amount_text(it.quantity * v_people / 4.0, it.unit), 'optional', it.optional,
           'have', l.have, 'suggested', not l.have and not it.optional,
           'product', case when l.product_id is not null then jsonb_build_object('product_id', l.product_id, 'name', l.name, 'unit_label', l.unit_label,
                                                                                 'image', l.image, 'price', l.price, 'mrp', l.mrp) end,
           'quantity', l.packs, 'line_total', l.price * l.packs, 'enough', l.enough)
         order by it.sort_order, it.id), '[]'::jsonb)
    into v_lines
    from public.festival_items it join core.dish_lines(coalesce(v_specs, '{}'), v_store, v_uid) l on l.key = it.id::text
   where it.festival_id = v_f.id;
  -- Last time: what the customer bought for it (only with a login; personal suggestions on).
  if v_uid is not null and v_last is not null
     and not exists (select 1 from public.customer_preferences cp where cp.user_id = v_uid and not cp.personal_suggestions) then
    select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', x.name, 'unit_label', x.unit_label, 'quantity', x.qty,
                                        'price', x.price, 'available', x.price is not null) order by x.qty desc, x.name)
      into v_last_items
      from (select oi.product_id, min(oi.name) as name, min(oi.unit_label) as unit_label, sum(oi.quantity)::int as qty,
                   (select coalesce(ss.price_override, p.price) from public.store_stock ss join public.products p on p.id = ss.product_id
                     where ss.store_id = v_store and ss.product_id = oi.product_id and ss.listed and ss.available > 0 and p.orderable and p.is_active) as price
              from public.orders o join public.order_items oi on oi.order_id = o.id
             where o.user_id = v_uid and o.channel <> 'b2b'
               and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery', 'delivered')
               and o.created_at >= core.ist_day_start(v_last - 21) and o.created_at < core.ist_day_start(v_last + 1)
             group by oi.product_id
             order by sum(oi.quantity) desc
             limit 30) x;
  end if;
  return jsonb_build_object(
    'festival_id', v_f.id, 'slug', v_f.slug, 'name', v_f.name, 'short_line', v_f.short_line, 'region', v_f.region,
    'day', v_next, 'people', v_people, 'lines', v_lines,
    'have', coalesce((select jsonb_agg(e->'label') from jsonb_array_elements(v_lines) e where (e->>'have')::boolean), '[]'::jsonb),
    'unavailable', coalesce((select jsonb_agg(e->'label') from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' = 'null'::jsonb), '[]'::jsonb),
    'items', (select count(*) from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' <> 'null'::jsonb),
    'total', coalesce((select sum((e->>'line_total')::bigint) from jsonb_array_elements(v_lines) e where (e->>'suggested')::boolean and e->'product' <> 'null'::jsonb), 0),
    'dishes', (select coalesce(jsonb_agg(core.dish_card(d) order by d.sort_order, d.name), '[]'::jsonb)
                 from public.festival_dishes fd join public.dishes d on d.id = fd.dish_id and d.active where fd.festival_id = v_f.id),
    'last_time', case when v_last_items is not null then jsonb_build_object('day', v_last, 'items', v_last_items) end);
end;
$$;

-- The next festivals (one date each, nearest first) for the planner.
create or replace function public.festivals_coming(p_limit integer default 6)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.day, x.sort_order), '[]'::jsonb)
    from (select f.sort_order, n.day,
                 jsonb_build_object('festival_id', f.id, 'slug', f.slug, 'name', f.name, 'short_line', f.short_line, 'region', f.region, 'day', n.day) as j
            from public.festivals f
            cross join lateral (select min(fd.day) as day from public.festival_dates fd where fd.festival_id = f.id and fd.day >= core.ist_today()) n
           where f.active and n.day is not null
           order by n.day, f.sort_order
           limit greatest(1, least(coalesce(p_limit, 6), 20))) x;
$$;

-- The home "season" row: the next festival within festival_days (Settings), with a friendly line
-- (never a countdown) and the first few items of its list at this location. Null when none is near.
create or replace function public.upcoming_festival(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer := coalesce((select festival_days from public.dish_settings where id), 21);
  v_f record;
  v_plan jsonb;
begin
  select f.id, f.slug, f.name, f.short_line, f.region, fd.day into v_f
    from public.festival_dates fd join public.festivals f on f.id = fd.festival_id and f.active
   where fd.day >= core.ist_today() and fd.day <= core.ist_today() + v_days
   order by fd.day, f.sort_order
   limit 1;
  if not found then
    return null;
  end if;
  v_plan := public.festival_plan(v_f.id, 4, p_store_id);
  return jsonb_build_object(
    'festival_id', v_f.id, 'slug', v_f.slug, 'name', v_f.name, 'short_line', v_f.short_line, 'region', v_f.region, 'day', v_f.day,
    'title', v_f.name || ' is coming up',
    'line', 'Shall we get your festive list ready?',
    'preview', coalesce((select jsonb_agg(e->'product' || jsonb_build_object('label', e->'label', 'quantity', e->'quantity'))
                           from (select e from jsonb_array_elements(v_plan->'lines') with ordinality t(e, o)
                                  where (e->>'suggested')::boolean and e->'product' <> 'null'::jsonb order by o limit 4) s), '[]'::jsonb),
    'items', v_plan->'items', 'total', v_plan->'total');
end;
$$;

-- Catalogue-like answers (recipes, stock and prices; the pantry only with a login), so the website
-- and the apps show them before login too, as search does. The dishes row needs a login.
revoke execute on function public.dishes_list(text), public.cook_tonight(uuid, integer, uuid), public.plan_meals(uuid[], integer, uuid),
  public.festival_plan(uuid, integer, uuid), public.festivals_coming(integer), public.upcoming_festival(uuid),
  public.dishes_close_to(uuid, integer) from public;
grant execute on function public.dishes_list(text), public.cook_tonight(uuid, integer, uuid), public.plan_meals(uuid[], integer, uuid),
  public.festival_plan(uuid, integer, uuid), public.festivals_coming(integer), public.upcoming_festival(uuid) to anon, authenticated, service_role;
revoke execute on function public.dishes_close_to(uuid, integer) from anon;
grant execute on function public.dishes_close_to(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. Console > Catalogue > Dishes and Festivals (admins)
-- ---------------------------------------------------------------------------------------------
create or replace function core.dish_admin_json(p_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select to_jsonb(d) || jsonb_build_object(
           'updated_by_name', (select full_name from public.profiles where id = d.updated_by),
           'reviewed_by_name', (select full_name from public.profiles where id = d.reviewed_by),
           'ingredients', coalesce((select jsonb_agg(to_jsonb(i) - 'dish_id' order by i.sort_order, i.id) from public.dish_ingredients i where i.dish_id = d.id), '[]'::jsonb))
    from public.dishes d where d.id = p_id;
$$;

create or replace function core.festival_admin_json(p_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select to_jsonb(f) || jsonb_build_object(
           'updated_by_name', (select full_name from public.profiles where id = f.updated_by),
           'reviewed_by_name', (select full_name from public.profiles where id = f.reviewed_by),
           'dates', coalesce((select jsonb_agg(jsonb_build_object('day', fd.day, 'note', fd.note) order by fd.day) from public.festival_dates fd where fd.festival_id = f.id), '[]'::jsonb),
           'items', coalesce((select jsonb_agg(to_jsonb(it) - 'festival_id' order by it.sort_order, it.id) from public.festival_items it where it.festival_id = f.id), '[]'::jsonb),
           'dish_ids', coalesce((select jsonb_agg(fd.dish_id) from public.festival_dishes fd where fd.festival_id = f.id), '[]'::jsonb))
    from public.festivals f where f.id = p_id;
$$;
revoke execute on function core.dish_admin_json(uuid), core.festival_admin_json(uuid) from public, anon, authenticated;

-- Words as typed in the Console: trimmed, lower case, no empties or repeats.
create or replace function core.dish_clean_words(p jsonb)
returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct lower(trim(w))) filter (where trim(w) <> ''), '{}')
    from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) w;
$$;
revoke execute on function core.dish_clean_words(jsonb) from public, anon, authenticated;

create or replace function public.admin_dishes()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'dishes', coalesce((select jsonb_agg(core.dish_admin_json(d.id) order by d.sort_order, d.name) from public.dishes d), '[]'::jsonb),
    'settings', (select to_jsonb(s) - 'id' || jsonb_build_object('updated_by_name', (select full_name from public.profiles where id = s.updated_by))
                   from public.dish_settings s where s.id));
end;
$$;

-- Add or change a dish with its whole ingredient list (the list given replaces the old one).
create or replace function public.admin_dish_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_actor uuid := auth.uid();
  v_ing jsonb;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p->'ingredients') is distinct from 'array' or jsonb_array_length(p->'ingredients') = 0 then
    raise exception 'NO_INGREDIENTS' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.dishes where slug = lower(trim(p->>'slug')) and id is distinct from v_id) then
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end if;
  for v_ing in select * from jsonb_array_elements(p->'ingredients') loop
    if nullif(trim(v_ing->>'category_slug'), '') is not null
       and not exists (select 1 from public.categories where slug = trim(v_ing->>'category_slug')) then
      raise exception 'UNKNOWN_SHELF' using errcode = 'P0001';
    end if;
  end loop;
  begin
    if v_id is null then
      insert into public.dishes (slug, name, short_line, cuisine, meals, is_veg, serves, minutes, photo_url, sort_order, active, updated_by, reviewed_by, reviewed_at)
      values (lower(trim(p->>'slug')), trim(p->>'name'), nullif(trim(p->>'short_line'), ''), trim(p->>'cuisine'),
              array(select jsonb_array_elements_text(p->'meals')), coalesce((p->>'is_veg')::boolean, true), coalesce((p->>'serves')::int, 4),
              nullif(p->>'minutes', '')::int, nullif(trim(p->>'photo_url'), ''), coalesce((p->>'sort_order')::int, 100),
              coalesce((p->>'active')::boolean, true), v_actor, v_actor, now())
      returning id into v_id;
    else
      update public.dishes set slug = lower(trim(p->>'slug')), name = trim(p->>'name'), short_line = nullif(trim(p->>'short_line'), ''),
             cuisine = trim(p->>'cuisine'), meals = array(select jsonb_array_elements_text(p->'meals')),
             is_veg = coalesce((p->>'is_veg')::boolean, true), serves = coalesce((p->>'serves')::int, 4), minutes = nullif(p->>'minutes', '')::int,
             photo_url = nullif(trim(p->>'photo_url'), ''), sort_order = coalesce((p->>'sort_order')::int, sort_order),
             active = coalesce((p->>'active')::boolean, active), updated_by = v_actor, updated_at = now(), reviewed_by = v_actor, reviewed_at = now()
       where id = v_id;
      if not found then
        raise exception 'NOT_FOUND' using errcode = 'P0001';
      end if;
      delete from public.dish_ingredients where dish_id = v_id;
    end if;
    for v_ing in select * from jsonb_array_elements(p->'ingredients') loop
      n := n + 1;
      insert into public.dish_ingredients (dish_id, sort_order, label, words, category_slug, not_words, per_person, unit, optional, basic, keeps_days)
      values (v_id, n, trim(v_ing->>'label'), core.dish_clean_words(v_ing->'words'), nullif(trim(v_ing->>'category_slug'), ''),
              core.dish_clean_words(v_ing->'not_words'), (v_ing->>'per_person')::numeric, v_ing->>'unit',
              coalesce((v_ing->>'optional')::boolean, false), coalesce((v_ing->>'basic')::boolean, false), nullif(v_ing->>'keeps_days', '')::int);
    end loop;
  exception
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return core.dish_admin_json(v_id);
end;
$$;

create or replace function public.admin_dish_set_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.dishes set active = coalesce(p_active, active), updated_by = auth.uid(), updated_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- What an ingredient's words and shelf match (the Console shows it while editing): how many products,
-- and the first few, in stock at the location first.
create or replace function public.admin_dish_matches(p_words text[], p_category_slug text default null, p_not_words text[] default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_spec core.dish_spec[] := array[row('x', coalesce(p_words, '{}'), nullif(trim(p_category_slug), ''), coalesce(p_not_words, '{}'), 1, 'g', null, false)::core.dish_spec];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_words), 0) = 0 and nullif(trim(p_category_slug), '') is null then
    return jsonb_build_object('count', 0, 'products', '[]'::jsonb);
  end if;
  return (
    with m as (
      select p.id, p.name, p.unit_label,
             exists (select 1 from public.inventory i where i.product_id = p.id and i.store_id = p_store_id and i.listed and public.available(i) > 0) as in_stock
        from core.dish_spec_matches(v_spec) x join public.products p on p.id = x.product_id
    )
    select jsonb_build_object('count', (select count(*) from m),
                              'products', coalesce((select jsonb_agg(jsonb_build_object('product_id', t.id, 'name', t.name, 'unit_label', t.unit_label, 'in_stock', t.in_stock))
                                                      from (select * from m order by m.in_stock desc, m.name limit 12) t), '[]'::jsonb)));
end;
$$;

create or replace function public.admin_dish_settings_set(p_recent_days integer, p_max_to_add integer, p_min_have integer, p_festival_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.dish_settings
       set recent_days = coalesce(p_recent_days, recent_days), max_to_add = coalesce(p_max_to_add, max_to_add),
           min_have = coalesce(p_min_have, min_have), festival_days = coalesce(p_festival_days, festival_days),
           updated_by = auth.uid(), updated_at = now()
     where id;
  exception when check_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return (select to_jsonb(s) - 'id' from public.dish_settings s where s.id);
end;
$$;

create or replace function public.admin_festivals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(core.festival_admin_json(f.id) order by f.sort_order, f.name) from public.festivals f), '[]'::jsonb);
end;
$$;

-- Add or change a festival with its dates, items and recipes (each list given replaces the old one).
create or replace function public.admin_festival_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_it jsonb;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.festivals where slug = lower(trim(p->>'slug')) and id is distinct from v_id) then
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end if;
  for v_it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    if nullif(trim(v_it->>'category_slug'), '') is not null
       and not exists (select 1 from public.categories where slug = trim(v_it->>'category_slug')) then
      raise exception 'UNKNOWN_SHELF' using errcode = 'P0001';
    end if;
  end loop;
  begin
    if v_id is null then
      insert into public.festivals (slug, name, short_line, region, sort_order, active, updated_by, reviewed_by, reviewed_at)
      values (lower(trim(p->>'slug')), trim(p->>'name'), nullif(trim(p->>'short_line'), ''), coalesce(nullif(trim(p->>'region'), ''), 'Hyderabad'),
              coalesce((p->>'sort_order')::int, 100), coalesce((p->>'active')::boolean, true), auth.uid(), auth.uid(), now())
      returning id into v_id;
    else
      update public.festivals set slug = lower(trim(p->>'slug')), name = trim(p->>'name'), short_line = nullif(trim(p->>'short_line'), ''),
             region = coalesce(nullif(trim(p->>'region'), ''), region), sort_order = coalesce((p->>'sort_order')::int, sort_order),
             active = coalesce((p->>'active')::boolean, active), updated_by = auth.uid(), updated_at = now(), reviewed_by = auth.uid(), reviewed_at = now()
       where id = v_id;
      if not found then
        raise exception 'NOT_FOUND' using errcode = 'P0001';
      end if;
      delete from public.festival_dates where festival_id = v_id;
      delete from public.festival_items where festival_id = v_id;
      delete from public.festival_dishes where festival_id = v_id;
    end if;
    insert into public.festival_dates (festival_id, day, note)
    select v_id, (d->>'day')::date, nullif(trim(d->>'note'), '') from jsonb_array_elements(coalesce(p->'dates', '[]'::jsonb)) d;
    for v_it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
      n := n + 1;
      insert into public.festival_items (festival_id, sort_order, label, words, category_slug, not_words, quantity, unit, optional)
      values (v_id, n, trim(v_it->>'label'), core.dish_clean_words(v_it->'words'), nullif(trim(v_it->>'category_slug'), ''),
              core.dish_clean_words(v_it->'not_words'), (v_it->>'quantity')::numeric, v_it->>'unit', coalesce((v_it->>'optional')::boolean, false));
    end loop;
    insert into public.festival_dishes (festival_id, dish_id)
    select v_id, x::uuid from jsonb_array_elements_text(coalesce(p->'dish_ids', '[]'::jsonb)) x
     where exists (select 1 from public.dishes d where d.id = x::uuid)
    on conflict do nothing;
  exception
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
         or invalid_datetime_format or datetime_field_overflow then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    when unique_violation then
      raise exception 'ONE_DATE_A_YEAR' using errcode = 'P0001';
  end;
  return core.festival_admin_json(v_id);
end;
$$;

create or replace function public.admin_festival_set_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.festivals set active = coalesce(p_active, active), updated_by = auth.uid(), updated_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- "Reviewed": a person checked a seeded dish or festival as it is (saving a change counts too).
create or replace function public.admin_dish_reviewed(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.dishes set reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.admin_festival_reviewed(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.festivals set reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.admin_dishes(), public.admin_dish_save(jsonb), public.admin_dish_set_active(uuid, boolean),
  public.admin_dish_matches(text[], text, text[], uuid), public.admin_dish_settings_set(integer, integer, integer, integer),
  public.admin_festivals(), public.admin_festival_save(jsonb), public.admin_festival_set_active(uuid, boolean),
  public.admin_dish_reviewed(uuid), public.admin_festival_reviewed(uuid) from public, anon;
grant execute on function public.admin_dishes(), public.admin_dish_save(jsonb), public.admin_dish_set_active(uuid, boolean),
  public.admin_dish_matches(text[], text, text[], uuid), public.admin_dish_settings_set(integer, integer, integer, integer),
  public.admin_festivals(), public.admin_festival_save(jsonb), public.admin_festival_set_active(uuid, boolean),
  public.admin_dish_reviewed(uuid), public.admin_festival_reviewed(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. The recipe book: 40 everyday home dishes (Telangana and Andhra first), quantities per person
--    as a home cook measures them; garnish optional, kitchen basics marked. The team reviews and
--    edits them in Console > Catalogue > Dishes.
-- ---------------------------------------------------------------------------------------------
insert into public.dishes (slug, name, short_line, cuisine, meals, is_veg, serves, minutes, sort_order) values
  ('sambar', 'Sambar', 'Toor dal and vegetables in a tangy tamarind gravy', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 40, 10),
  ('pappu', 'Pappu', 'Soft Andhra dal with a garlic and chilli tadka', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 30, 20),
  ('tomato-pappu', 'Tomato pappu', 'Toor dal cooked with ripe tomatoes, a Telugu lunch staple', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 35, 30),
  ('pesarattu', 'Pesarattu', 'Crisp green moong dosa with ginger and chilli', 'Telangana and Andhra', array['breakfast'], true, 4, 30, 40),
  ('upma', 'Upma', 'Soft rava upma with onion, chilli and curry leaves', 'Telangana and Andhra', array['breakfast'], true, 4, 20, 50),
  ('pulihora', 'Pulihora', 'Tangy tamarind rice with peanuts and curry leaves', 'Telangana and Andhra', array['lunch'], true, 4, 35, 60),
  ('rasam', 'Rasam', 'Peppery tomato and tamarind rasam, light and comforting', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 25, 70),
  ('gongura-pappu', 'Gongura pappu', 'Toor dal with tangy gongura leaves, an Andhra classic', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 35, 80),
  ('bagara-rice', 'Bagara rice', 'Hyderabadi spiced rice with whole spices, mint and onion', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 40, 90),
  ('bendakaya-fry', 'Bendakaya fry', 'Crisp lady finger fry with a little chilli and garlic', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 25, 100),
  ('vankaya-curry', 'Vankaya curry', 'Brinjal cooked soft with onion, tomato and spices', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 30, 110),
  ('palakura-pappu', 'Palakura pappu', 'Toor dal with spinach, garlic and green chilli', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 30, 120),
  ('mirchi-ka-salan', 'Mirchi ka salan', 'Hyderabads long chillies in a peanut and coconut gravy', 'Telangana and Andhra', array['lunch', 'dinner'], true, 4, 45, 130),
  ('chepala-pulusu', 'Chepala pulusu', 'Andhra fish curry in a tangy tamarind gravy', 'Telangana and Andhra', array['lunch', 'dinner'], false, 4, 40, 140),
  ('chicken-biryani', 'Hyderabadi chicken biryani', 'Layered dum biryani with basmati, chicken, mint and fried onion', 'Telangana and Andhra', array['lunch', 'dinner'], false, 4, 90, 150),
  ('idli', 'Idli with coconut chutney', 'Soft idlis with fresh coconut chutney', 'South Indian', array['breakfast'], true, 4, 20, 160),
  ('dosa', 'Dosa with tomato chutney', 'Crisp dosas with a quick tomato chutney', 'South Indian', array['breakfast', 'dinner'], true, 4, 25, 170),
  ('ven-pongal', 'Ven pongal', 'Rice and moong dal cooked soft with ghee, pepper and cumin', 'South Indian', array['breakfast'], true, 4, 30, 180),
  ('semiya-upma', 'Semiya upma', 'Light vermicelli upma with vegetables', 'South Indian', array['breakfast'], true, 4, 20, 190),
  ('tomato-rice', 'Tomato rice', 'Quick one-pot rice with tomatoes and spices', 'South Indian', array['lunch'], true, 4, 30, 200),
  ('dal-tadka', 'Dal tadka', 'Yellow dal with a sizzling ghee, cumin and garlic tadka', 'North Indian', array['lunch', 'dinner'], true, 4, 30, 210),
  ('rajma', 'Rajma', 'Kidney beans in a slow-cooked onion tomato masala', 'North Indian', array['lunch', 'dinner'], true, 4, 60, 220),
  ('chole', 'Chole', 'Chickpeas in a rich, tangy onion tomato masala', 'North Indian', array['lunch', 'dinner'], true, 4, 60, 230),
  ('palak-paneer', 'Palak paneer', 'Paneer cubes in a smooth spinach gravy', 'North Indian', array['lunch', 'dinner'], true, 4, 35, 240),
  ('aloo-paratha', 'Aloo paratha', 'Whole wheat parathas stuffed with spiced potato', 'North Indian', array['breakfast', 'dinner'], true, 4, 40, 250),
  ('poha', 'Poha', 'Light flattened rice with onion, peanuts and lemon', 'North Indian', array['breakfast'], true, 4, 15, 260),
  ('khichdi', 'Moong dal khichdi', 'Soft rice and moong dal, gentle and filling', 'North Indian', array['lunch', 'dinner'], true, 4, 30, 270),
  ('jeera-rice', 'Jeera rice', 'Fluffy basmati with ghee and cumin', 'North Indian', array['lunch', 'dinner'], true, 4, 25, 280),
  ('aloo-gobi', 'Aloo gobi', 'Potato and cauliflower, dry and spiced', 'North Indian', array['lunch', 'dinner'], true, 4, 30, 290),
  ('matar-paneer', 'Matar paneer', 'Paneer and green peas in an onion tomato gravy', 'North Indian', array['lunch', 'dinner'], true, 4, 35, 300),
  ('besan-chilla', 'Besan chilla', 'Savoury gram flour pancakes with onion and chilli', 'North Indian', array['breakfast'], true, 4, 20, 310),
  ('kadhi', 'Kadhi', 'Tangy curd and besan curry with a cumin tadka', 'North Indian', array['lunch', 'dinner'], true, 4, 35, 320),
  ('egg-curry', 'Egg curry', 'Boiled eggs in an onion tomato gravy', 'Everyday', array['lunch', 'dinner'], false, 4, 30, 330),
  ('chicken-curry', 'Chicken curry', 'Home-style chicken curry with onion, tomato and spices', 'Everyday', array['lunch', 'dinner'], false, 4, 45, 340),
  ('curd-rice', 'Curd rice', 'Cool, comforting rice with curd and a mustard tadka', 'Everyday', array['lunch', 'dinner'], true, 4, 15, 350),
  ('lemon-rice', 'Lemon rice', 'Bright lemon rice with peanuts and curry leaves', 'Everyday', array['lunch'], true, 4, 20, 360),
  ('veg-biryani', 'Vegetable biryani', 'Fragrant basmati layered with vegetables, mint and spices', 'Everyday', array['lunch', 'dinner'], true, 4, 60, 370),
  ('veg-pulao', 'Vegetable pulao', 'Mild one-pot basmati with vegetables and whole spices', 'Everyday', array['lunch', 'dinner'], true, 4, 35, 380),
  ('masala-omelette', 'Masala omelette', 'Fluffy eggs with onion, tomato and green chilli', 'Everyday', array['breakfast', 'dinner'], false, 4, 10, 390),
  ('semiya-payasam', 'Semiya payasam', 'Sweet vermicelli kheer with milk, cardamom and cashews', 'South Indian', array['snack'], true, 4, 25, 400);

insert into public.dish_ingredients (dish_id, sort_order, label, words, category_slug, not_words, per_person, unit, optional, basic, keeps_days)
select d.id, v.sort_order, v.label, v.words, v.category_slug, v.not_words, v.per_person, v.unit, v.optional, v.basic, v.keeps_days
  from (values
    ('sambar', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 40, 'g', false, false, null::int),
    ('sambar', 2, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 8, 'g', false, false, null::int),
    ('sambar', 3, 'Sambar powder', array['sambar powder'], null, '{}'::text[], 8, 'g', false, false, null::int),
    ('sambar', 4, 'Drumsticks', array['drumstick'], 'vegetables-fruits', '{}'::text[], 50, 'g', false, false, 5::int),
    ('sambar', 5, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 40, 'g', false, false, 5::int),
    ('sambar', 6, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('sambar', 7, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('sambar', 8, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('sambar', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 1, 'g', false, true, null::int),
    ('sambar', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 5, 'ml', false, true, null::int),
    ('sambar', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('sambar', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('pappu', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 50, 'g', false, false, null::int),
    ('pappu', 2, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 5, 'g', false, false, 5::int),
    ('pappu', 3, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 4, 'g', false, false, 20::int),
    ('pappu', 4, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('pappu', 5, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('pappu', 6, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('pappu', 7, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 1, 'g', false, true, null::int),
    ('pappu', 8, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 3, 'ml', false, true, null::int),
    ('pappu', 9, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('pappu', 10, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('tomato-pappu', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 45, 'g', false, false, null::int),
    ('tomato-pappu', 2, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 80, 'g', false, false, 5::int),
    ('tomato-pappu', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('tomato-pappu', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 5, 'g', false, false, 5::int),
    ('tomato-pappu', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('tomato-pappu', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-pappu', 7, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-pappu', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-pappu', 9, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('tomato-pappu', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 5, 'ml', false, true, null::int),
    ('tomato-pappu', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('tomato-pappu', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('pesarattu', 1, 'Green moong', array['whole moong', 'green moong'], null, array['sprouts'], 70, 'g', false, false, null::int),
    ('pesarattu', 2, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 5, 'g', false, false, 14::int),
    ('pesarattu', 3, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 5, 'g', false, false, 5::int),
    ('pesarattu', 4, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('pesarattu', 5, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('pesarattu', 6, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('pesarattu', 7, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('pesarattu', 8, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('upma', 1, 'Sooji', array['sooji', 'rava'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 60, 'g', false, false, null::int),
    ('upma', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('upma', 3, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('upma', 4, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 3, 'g', false, false, 14::int),
    ('upma', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('upma', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('upma', 7, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 3, 'g', false, true, null::int),
    ('upma', 8, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('upma', 9, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('upma', 10, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 5, 'g', true, false, null::int),
    ('upma', 11, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('pulihora', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 75, 'g', false, false, null::int),
    ('pulihora', 2, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 12, 'g', false, false, null::int),
    ('pulihora', 3, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 10, 'g', false, false, null::int),
    ('pulihora', 4, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('pulihora', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('pulihora', 6, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 4, 'g', false, true, null::int),
    ('pulihora', 7, 'Urad dal', array['urad dal'], 'atta-rice-dal', '{}'::text[], 3, 'g', false, true, null::int),
    ('pulihora', 8, 'Dry red chillies', array['dry red chilli'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('pulihora', 9, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('pulihora', 10, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 1, 'g', false, true, null::int),
    ('pulihora', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('pulihora', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('rasam', 1, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 60, 'g', false, false, 5::int),
    ('rasam', 2, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 5, 'g', false, false, null::int),
    ('rasam', 3, 'Rasam powder', array['rasam powder'], null, '{}'::text[], 5, 'g', false, false, null::int),
    ('rasam', 4, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 3, 'g', false, false, 20::int),
    ('rasam', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('rasam', 6, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 10, 'g', true, false, null::int),
    ('rasam', 7, 'Black pepper', array['black pepper'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('rasam', 8, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('rasam', 9, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('rasam', 10, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('rasam', 11, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 3, 'ml', false, true, null::int),
    ('rasam', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('rasam', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('gongura-pappu', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 45, 'g', false, false, null::int),
    ('gongura-pappu', 2, 'Gongura leaves', array['gongura', 'sorrel'], 'vegetables-fruits', '{}'::text[], 0.25, 'bunch', false, false, 3::int),
    ('gongura-pappu', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 25, 'g', false, false, 20::int),
    ('gongura-pappu', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 5, 'g', false, false, 5::int),
    ('gongura-pappu', 5, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 4, 'g', false, false, 20::int),
    ('gongura-pappu', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('gongura-pappu', 7, 'Dry red chillies', array['dry red chilli'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('gongura-pappu', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 1, 'g', false, true, null::int),
    ('gongura-pappu', 9, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 6, 'ml', false, true, null::int),
    ('gongura-pappu', 10, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('bagara-rice', 1, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 80, 'g', false, false, null::int),
    ('bagara-rice', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 40, 'g', false, false, 20::int),
    ('bagara-rice', 3, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 5, 'g', false, false, 3::int),
    ('bagara-rice', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('bagara-rice', 5, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 4, 'g', false, false, 60::int),
    ('bagara-rice', 6, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 8, 'ml', false, false, null::int),
    ('bagara-rice', 7, 'Bay leaf', array['bay leaf'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('bagara-rice', 8, 'Cloves', array['cloves'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('bagara-rice', 9, 'Cinnamon', array['cinnamon'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('bagara-rice', 10, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('bagara-rice', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 5, 'ml', false, true, null::int),
    ('bagara-rice', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('bendakaya-fry', 1, 'Lady finger', array['lady finger'], 'vegetables-fruits', '{}'::text[], 100, 'g', false, false, 4::int),
    ('bendakaya-fry', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 20, 'g', false, false, 20::int),
    ('bendakaya-fry', 3, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 2, 'g', false, false, 20::int),
    ('bendakaya-fry', 4, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('bendakaya-fry', 5, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('bendakaya-fry', 6, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('bendakaya-fry', 7, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('bendakaya-fry', 8, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('bendakaya-fry', 9, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 5, 'g', true, false, null::int),
    ('vankaya-curry', 1, 'Brinjal', array['brinjal'], 'vegetables-fruits', '{}'::text[], 100, 'g', false, false, 4::int),
    ('vankaya-curry', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 40, 'g', false, false, 20::int),
    ('vankaya-curry', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 40, 'g', false, false, 5::int),
    ('vankaya-curry', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('vankaya-curry', 5, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('vankaya-curry', 6, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('vankaya-curry', 7, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('vankaya-curry', 8, 'Coriander powder', array['coriander powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('vankaya-curry', 9, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('vankaya-curry', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('vankaya-curry', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('vankaya-curry', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('palakura-pappu', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 40, 'g', false, false, null::int),
    ('palakura-pappu', 2, 'Spinach', array['spinach'], 'vegetables-fruits', array['frozen'], 0.25, 'bunch', false, false, 2::int),
    ('palakura-pappu', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 30, 'g', false, false, 5::int),
    ('palakura-pappu', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('palakura-pappu', 5, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 4, 'g', false, false, 20::int),
    ('palakura-pappu', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palakura-pappu', 7, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palakura-pappu', 8, 'Dry red chillies', array['dry red chilli'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palakura-pappu', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('palakura-pappu', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 6, 'ml', false, true, null::int),
    ('palakura-pappu', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('mirchi-ka-salan', 1, 'Long green chillies', array['long green chilli'], 'vegetables-fruits', '{}'::text[], 60, 'g', false, false, 5::int),
    ('mirchi-ka-salan', 2, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 15, 'g', false, false, null::int),
    ('mirchi-ka-salan', 3, 'Coconut', array['grated coconut', 'coconut'], 'vegetables-fruits', array['tender', 'pooja', 'water', 'oil'], 10, 'g', false, false, 3::int),
    ('mirchi-ka-salan', 4, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 8, 'g', false, false, null::int),
    ('mirchi-ka-salan', 5, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('mirchi-ka-salan', 6, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 4, 'g', false, false, 60::int),
    ('mirchi-ka-salan', 7, 'Sesame seeds', array['sesame seeds'], null, array['oil'], 5, 'g', true, false, null::int),
    ('mirchi-ka-salan', 8, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('mirchi-ka-salan', 9, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('mirchi-ka-salan', 10, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('mirchi-ka-salan', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 15, 'ml', false, true, null::int),
    ('mirchi-ka-salan', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('mirchi-ka-salan', 13, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', true, false, 4::int),
    ('chepala-pulusu', 1, 'Fish', array['rohu', 'catla', 'fish'], 'chicken-meat-fish-fish-seafood', array['fillets', 'fingers', 'frozen'], 150, 'g', false, false, 1::int),
    ('chepala-pulusu', 2, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 10, 'g', false, false, null::int),
    ('chepala-pulusu', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 50, 'g', false, false, 20::int),
    ('chepala-pulusu', 4, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 40, 'g', false, false, 5::int),
    ('chepala-pulusu', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('chepala-pulusu', 6, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 5, 'g', false, false, 60::int),
    ('chepala-pulusu', 7, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 4, 'g', false, true, null::int),
    ('chepala-pulusu', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chepala-pulusu', 9, 'Coriander powder', array['coriander powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('chepala-pulusu', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 15, 'ml', false, true, null::int),
    ('chepala-pulusu', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('chepala-pulusu', 12, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', true, false, 4::int),
    ('chepala-pulusu', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('chicken-biryani', 1, 'Chicken', array['chicken curry cut', 'chicken'], 'chicken-meat-fish-fresh-meat', array['liver', 'gizzard'], 175, 'g', false, false, 2::int),
    ('chicken-biryani', 2, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 90, 'g', false, false, null::int),
    ('chicken-biryani', 3, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 40, 'g', false, false, 4::int),
    ('chicken-biryani', 4, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 60, 'g', false, false, 20::int),
    ('chicken-biryani', 5, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 5, 'g', false, false, 3::int),
    ('chicken-biryani', 6, 'Biryani masala', array['biryani masala'], null, '{}'::text[], 4, 'g', false, false, null::int),
    ('chicken-biryani', 7, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 6, 'g', false, false, 60::int),
    ('chicken-biryani', 8, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 10, 'ml', false, false, null::int),
    ('chicken-biryani', 9, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 4, 'g', false, false, 5::int),
    ('chicken-biryani', 10, 'Bay leaf', array['bay leaf'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-biryani', 11, 'Cloves', array['cloves'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-biryani', 12, 'Cinnamon', array['cinnamon'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-biryani', 13, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-biryani', 14, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('chicken-biryani', 15, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-biryani', 16, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('chicken-biryani', 17, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 4, 'g', false, true, null::int),
    ('chicken-biryani', 18, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 5, 'g', true, false, 10::int),
    ('chicken-biryani', 19, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('idli', 1, 'Idli dosa batter', array['idli dosa batter'], null, array['ragi', 'millet', 'multigrain', 'rava', 'rice'], 200, 'g', false, false, 3::int),
    ('idli', 2, 'Coconut', array['grated coconut', 'coconut'], 'vegetables-fruits', array['tender', 'pooja', 'water', 'oil'], 30, 'g', false, false, 3::int),
    ('idli', 3, 'Roasted chana dal', array['roasted chana dal', 'roasted chana'], null, array['sattu'], 10, 'g', false, false, null::int),
    ('idli', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('idli', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('idli', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('idli', 7, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 3, 'ml', false, true, null::int),
    ('idli', 8, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('dosa', 1, 'Idli dosa batter', array['idli dosa batter'], null, array['ragi', 'millet', 'multigrain', 'rava', 'rice'], 200, 'g', false, false, 3::int),
    ('dosa', 2, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 60, 'g', false, false, 5::int),
    ('dosa', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 25, 'g', false, false, 20::int),
    ('dosa', 4, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 2, 'g', false, false, 20::int),
    ('dosa', 5, 'Dry red chillies', array['dry red chilli'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('dosa', 6, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('dosa', 7, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('ven-pongal', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 50, 'g', false, false, null::int),
    ('ven-pongal', 2, 'Moong dal', array['moong dal'], 'atta-rice-dal', array['green', 'whole', 'roasted'], 25, 'g', false, false, null::int),
    ('ven-pongal', 3, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 10, 'ml', false, false, null::int),
    ('ven-pongal', 4, 'Black pepper', array['black pepper'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, false, null::int),
    ('ven-pongal', 5, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 3, 'g', false, false, 14::int),
    ('ven-pongal', 6, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('ven-pongal', 7, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('ven-pongal', 8, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('ven-pongal', 9, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 5, 'g', true, false, null::int),
    ('semiya-upma', 1, 'Vermicelli', array['vermicelli'], 'dry-fruits-cereals', array['kheer', 'payasam'], 60, 'g', false, false, null::int),
    ('semiya-upma', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 25, 'g', false, false, 20::int),
    ('semiya-upma', 3, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('semiya-upma', 4, 'Carrot', array['carrot'], 'vegetables-fruits', '{}'::text[], 20, 'g', false, false, 7::int),
    ('semiya-upma', 5, 'Green peas', array['green peas', 'peas'], 'vegetables-fruits', '{}'::text[], 15, 'g', false, false, 5::int),
    ('semiya-upma', 6, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('semiya-upma', 7, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('semiya-upma', 8, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 3, 'g', false, true, null::int),
    ('semiya-upma', 9, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('semiya-upma', 10, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('semiya-upma', 11, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('tomato-rice', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 75, 'g', false, false, null::int),
    ('tomato-rice', 2, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 80, 'g', false, false, 5::int),
    ('tomato-rice', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 40, 'g', false, false, 20::int),
    ('tomato-rice', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('tomato-rice', 5, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('tomato-rice', 6, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('tomato-rice', 7, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-rice', 8, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-rice', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('tomato-rice', 10, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('tomato-rice', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('tomato-rice', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('tomato-rice', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('tomato-rice', 14, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 3, 'g', true, false, 3::int),
    ('dal-tadka', 1, 'Toor dal', array['toor dal'], 'atta-rice-dal', '{}'::text[], 40, 'g', false, false, null::int),
    ('dal-tadka', 2, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 40, 'g', false, false, 5::int),
    ('dal-tadka', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('dal-tadka', 4, 'Garlic', array['garlic'], 'vegetables-fruits', '{}'::text[], 4, 'g', false, false, 20::int),
    ('dal-tadka', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('dal-tadka', 6, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 5, 'ml', false, false, null::int),
    ('dal-tadka', 7, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('dal-tadka', 8, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('dal-tadka', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('dal-tadka', 10, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('dal-tadka', 11, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('rajma', 1, 'Rajma', array['rajma'], 'atta-rice-dal', '{}'::text[], 60, 'g', false, false, null::int),
    ('rajma', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 50, 'g', false, false, 20::int),
    ('rajma', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 70, 'g', false, false, 5::int),
    ('rajma', 4, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 5, 'g', false, false, 60::int),
    ('rajma', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('rajma', 6, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('rajma', 7, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('rajma', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('rajma', 9, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('rajma', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('rajma', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('rajma', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('chole', 1, 'Kabuli chana', array['kabuli chana', 'chickpeas'], 'atta-rice-dal', array['kala'], 60, 'g', false, false, null::int),
    ('chole', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 50, 'g', false, false, 20::int),
    ('chole', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 60, 'g', false, false, 5::int),
    ('chole', 4, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 5, 'g', false, false, 60::int),
    ('chole', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('chole', 6, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('chole', 7, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('chole', 8, 'Coriander powder', array['coriander powder'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, true, null::int),
    ('chole', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chole', 10, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('chole', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('chole', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('chole', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('chole', 14, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 5, 'g', true, false, 10::int),
    ('palak-paneer', 1, 'Paneer', array['paneer'], 'dairy-bread-eggs-paneer-tofu', array['tofu'], 50, 'g', false, false, 5::int),
    ('palak-paneer', 2, 'Spinach', array['spinach'], 'vegetables-fruits', array['frozen'], 0.5, 'bunch', false, false, 2::int),
    ('palak-paneer', 3, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 5, 'ml', false, false, null::int),
    ('palak-paneer', 4, 'Fresh cream', array['fresh cream'], 'dairy-bread-eggs-cream-whitener', '{}'::text[], 10, 'ml', false, false, 7::int),
    ('palak-paneer', 5, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('palak-paneer', 6, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 30, 'g', false, false, 5::int),
    ('palak-paneer', 7, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('palak-paneer', 8, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('palak-paneer', 9, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palak-paneer', 10, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palak-paneer', 11, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('palak-paneer', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('aloo-paratha', 1, 'Atta', array['atta'], 'atta-rice-dal', array['makki', 'kuttu', 'singhara', 'multimillet', 'millet', 'besan', 'rice', 'jowar', 'bajra', 'ragi', 'sattu'], 80, 'g', false, false, null::int),
    ('aloo-paratha', 2, 'Potatoes', array['potato'], 'vegetables-fruits', array['sweet'], 100, 'g', false, false, 20::int),
    ('aloo-paratha', 3, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('aloo-paratha', 4, 'Butter', array['butter'], 'dairy-bread-eggs-cheese-butter', array['spread'], 10, 'g', false, false, 30::int),
    ('aloo-paratha', 5, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-paratha', 6, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-paratha', 7, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('aloo-paratha', 8, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 50, 'g', true, false, 4::int),
    ('aloo-paratha', 9, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('poha', 1, 'Poha', array['poha'], null, array['red', 'corn', 'ragi'], 60, 'g', false, false, null::int),
    ('poha', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('poha', 3, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 10, 'g', false, false, null::int),
    ('poha', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('poha', 5, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 10, 'g', false, false, 10::int),
    ('poha', 6, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('poha', 7, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('poha', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('poha', 9, 'Sugar', array['sugar'], 'oil-ghee-masala-salt-sugar-jaggery', array['free', 'substitute', 'brown', 'caster', 'icing'], 2, 'g', false, true, null::int),
    ('poha', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('poha', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('poha', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('khichdi', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 45, 'g', false, false, null::int),
    ('khichdi', 2, 'Moong dal', array['moong dal'], 'atta-rice-dal', array['green', 'whole', 'roasted'], 30, 'g', false, false, null::int),
    ('khichdi', 3, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 8, 'ml', false, false, null::int),
    ('khichdi', 4, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 3, 'g', false, false, 14::int),
    ('khichdi', 5, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('khichdi', 6, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('khichdi', 7, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('khichdi', 8, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 20, 'g', true, false, 5::int),
    ('jeera-rice', 1, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 75, 'g', false, false, null::int),
    ('jeera-rice', 2, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 8, 'ml', false, false, null::int),
    ('jeera-rice', 3, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 2, 'g', false, false, null::int),
    ('jeera-rice', 4, 'Bay leaf', array['bay leaf'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('jeera-rice', 5, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('jeera-rice', 6, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 3, 'g', true, false, 3::int),
    ('aloo-gobi', 1, 'Cauliflower', array['cauliflower'], 'vegetables-fruits', array['broccoli'], 0.25, 'piece', false, false, 5::int),
    ('aloo-gobi', 2, 'Potatoes', array['potato'], 'vegetables-fruits', array['sweet'], 70, 'g', false, false, 20::int),
    ('aloo-gobi', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 25, 'g', false, false, 20::int),
    ('aloo-gobi', 4, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 30, 'g', false, false, 5::int),
    ('aloo-gobi', 5, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 3, 'g', false, false, 14::int),
    ('aloo-gobi', 6, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('aloo-gobi', 7, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('aloo-gobi', 8, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-gobi', 9, 'Coriander powder', array['coriander powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-gobi', 10, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-gobi', 11, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('aloo-gobi', 12, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('aloo-gobi', 13, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('aloo-gobi', 14, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('matar-paneer', 1, 'Paneer', array['paneer'], 'dairy-bread-eggs-paneer-tofu', array['tofu'], 50, 'g', false, false, 5::int),
    ('matar-paneer', 2, 'Green peas', array['green peas', 'peas'], 'vegetables-fruits', '{}'::text[], 40, 'g', false, false, 5::int),
    ('matar-paneer', 3, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 40, 'g', false, false, 20::int),
    ('matar-paneer', 4, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 50, 'g', false, false, 5::int),
    ('matar-paneer', 5, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('matar-paneer', 6, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('matar-paneer', 7, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('matar-paneer', 8, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('matar-paneer', 9, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('matar-paneer', 10, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('matar-paneer', 11, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('matar-paneer', 12, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('matar-paneer', 13, 'Fresh cream', array['fresh cream'], 'dairy-bread-eggs-cream-whitener', '{}'::text[], 10, 'ml', true, false, 7::int),
    ('matar-paneer', 14, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('besan-chilla', 1, 'Besan', array['besan'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 50, 'g', false, false, null::int),
    ('besan-chilla', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 25, 'g', false, false, 20::int),
    ('besan-chilla', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 20, 'g', false, false, 5::int),
    ('besan-chilla', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('besan-chilla', 5, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('besan-chilla', 6, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('besan-chilla', 7, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('besan-chilla', 8, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('besan-chilla', 9, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('kadhi', 1, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 100, 'g', false, false, 4::int),
    ('kadhi', 2, 'Besan', array['besan'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 15, 'g', false, false, null::int),
    ('kadhi', 3, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 3, 'g', false, false, 14::int),
    ('kadhi', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('kadhi', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('kadhi', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('kadhi', 7, 'Cumin seeds', array['cumin seeds', 'jeera'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('kadhi', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('kadhi', 9, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('kadhi', 10, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 4, 'ml', false, true, null::int),
    ('kadhi', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('kadhi', 12, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('egg-curry', 1, 'Eggs', array['eggs'], null, array['quail'], 2, 'piece', false, false, 14::int),
    ('egg-curry', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 50, 'g', false, false, 20::int),
    ('egg-curry', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 50, 'g', false, false, 5::int),
    ('egg-curry', 4, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('egg-curry', 5, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('egg-curry', 6, 'Garam masala', array['garam masala'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('egg-curry', 7, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('egg-curry', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('egg-curry', 9, 'Coriander powder', array['coriander powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('egg-curry', 10, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 10, 'ml', false, true, null::int),
    ('egg-curry', 11, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('egg-curry', 12, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', true, false, 4::int),
    ('egg-curry', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('chicken-curry', 1, 'Chicken', array['chicken curry cut', 'chicken'], 'chicken-meat-fish-fresh-meat', array['liver', 'gizzard'], 150, 'g', false, false, 2::int),
    ('chicken-curry', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 60, 'g', false, false, 20::int),
    ('chicken-curry', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 50, 'g', false, false, 5::int),
    ('chicken-curry', 4, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 6, 'g', false, false, 60::int),
    ('chicken-curry', 5, 'Chicken masala', array['chicken masala'], null, array['tandoori'], 4, 'g', false, false, null::int),
    ('chicken-curry', 6, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('chicken-curry', 7, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('chicken-curry', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('chicken-curry', 9, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 12, 'ml', false, true, null::int),
    ('chicken-curry', 10, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('chicken-curry', 11, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 20, 'g', true, false, 4::int),
    ('chicken-curry', 12, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', true, false, 4::int),
    ('chicken-curry', 13, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('curd-rice', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 60, 'g', false, false, null::int),
    ('curd-rice', 2, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 120, 'g', false, false, 4::int),
    ('curd-rice', 3, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('curd-rice', 4, 'Ginger', array['ginger'], 'vegetables-fruits', array['garlic'], 2, 'g', false, false, 14::int),
    ('curd-rice', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.05, 'bunch', false, false, 4::int),
    ('curd-rice', 6, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('curd-rice', 7, 'Urad dal', array['urad dal'], 'atta-rice-dal', '{}'::text[], 2, 'g', false, true, null::int),
    ('curd-rice', 8, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 3, 'ml', false, true, null::int),
    ('curd-rice', 9, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('curd-rice', 10, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 3, 'g', true, false, 3::int),
    ('lemon-rice', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 70, 'g', false, false, null::int),
    ('lemon-rice', 2, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 15, 'g', false, false, 10::int),
    ('lemon-rice', 3, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 10, 'g', false, false, null::int),
    ('lemon-rice', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 3, 'g', false, false, 5::int),
    ('lemon-rice', 5, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 0.1, 'bunch', false, false, 4::int),
    ('lemon-rice', 6, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 3, 'g', false, true, null::int),
    ('lemon-rice', 7, 'Mustard seeds', array['mustard seeds'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('lemon-rice', 8, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('lemon-rice', 9, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('lemon-rice', 10, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 2, 'g', false, true, null::int),
    ('lemon-rice', 11, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 3, 'g', true, false, 3::int),
    ('veg-biryani', 1, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 80, 'g', false, false, null::int),
    ('veg-biryani', 2, 'Carrot', array['carrot'], 'vegetables-fruits', '{}'::text[], 30, 'g', false, false, 7::int),
    ('veg-biryani', 3, 'French beans', array['french beans'], 'vegetables-fruits', '{}'::text[], 25, 'g', false, false, 5::int),
    ('veg-biryani', 4, 'Green peas', array['green peas', 'peas'], 'vegetables-fruits', '{}'::text[], 20, 'g', false, false, 5::int),
    ('veg-biryani', 5, 'Potatoes', array['potato'], 'vegetables-fruits', array['sweet'], 30, 'g', false, false, 20::int),
    ('veg-biryani', 6, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 50, 'g', false, false, 20::int),
    ('veg-biryani', 7, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 30, 'g', false, false, 4::int),
    ('veg-biryani', 8, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 4, 'g', false, false, 3::int),
    ('veg-biryani', 9, 'Biryani masala', array['biryani masala'], null, '{}'::text[], 3, 'g', false, false, null::int),
    ('veg-biryani', 10, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 4, 'g', false, false, 60::int),
    ('veg-biryani', 11, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 8, 'ml', false, false, null::int),
    ('veg-biryani', 12, 'Bay leaf', array['bay leaf'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-biryani', 13, 'Cloves', array['cloves'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-biryani', 14, 'Cinnamon', array['cinnamon'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-biryani', 15, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-biryani', 16, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 1, 'g', false, true, null::int),
    ('veg-biryani', 17, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-biryani', 18, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 8, 'ml', false, true, null::int),
    ('veg-biryani', 19, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('veg-biryani', 20, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 5, 'g', true, false, 3::int),
    ('veg-pulao', 1, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 75, 'g', false, false, null::int),
    ('veg-pulao', 2, 'Carrot', array['carrot'], 'vegetables-fruits', '{}'::text[], 25, 'g', false, false, 7::int),
    ('veg-pulao', 3, 'French beans', array['french beans'], 'vegetables-fruits', '{}'::text[], 20, 'g', false, false, 5::int),
    ('veg-pulao', 4, 'Green peas', array['green peas', 'peas'], 'vegetables-fruits', '{}'::text[], 20, 'g', false, false, 5::int),
    ('veg-pulao', 5, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 30, 'g', false, false, 20::int),
    ('veg-pulao', 6, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 6, 'ml', false, false, null::int),
    ('veg-pulao', 7, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('veg-pulao', 8, 'Ginger garlic paste', array['ginger garlic paste'], null, '{}'::text[], 3, 'g', false, false, 60::int),
    ('veg-pulao', 9, 'Bay leaf', array['bay leaf'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-pulao', 10, 'Cloves', array['cloves'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-pulao', 11, 'Cinnamon', array['cinnamon'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-pulao', 12, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('veg-pulao', 13, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 3, 'g', false, true, null::int),
    ('veg-pulao', 14, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 3, 'g', true, false, 3::int),
    ('veg-pulao', 15, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 3, 'g', true, false, 3::int),
    ('masala-omelette', 1, 'Eggs', array['eggs'], null, array['quail'], 2, 'piece', false, false, 14::int),
    ('masala-omelette', 2, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 20, 'g', false, false, 20::int),
    ('masala-omelette', 3, 'Tomatoes', array['tomato'], 'vegetables-fruits', array['cherry'], 20, 'g', false, false, 5::int),
    ('masala-omelette', 4, 'Green chillies', array['green chilli'], 'vegetables-fruits', array['paste'], 2, 'g', false, false, 5::int),
    ('masala-omelette', 5, 'Chilli powder', array['chilli powder'], 'oil-ghee-masala', '{}'::text[], 0.5, 'g', false, true, null::int),
    ('masala-omelette', 6, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 5, 'ml', false, true, null::int),
    ('masala-omelette', 7, 'Salt', array['salt'], 'oil-ghee-masala-salt-sugar-jaggery', array['rock'], 1, 'g', false, true, null::int),
    ('masala-omelette', 8, 'Coriander leaves', array['coriander'], 'vegetables-fruits', array['powder', 'seeds'], 3, 'g', true, false, 3::int),
    ('masala-omelette', 9, 'Bread', array['bread'], 'dairy-bread-eggs-bread-pav', array['garlic', 'pita', 'sourdough', 'rye'], 50, 'g', true, false, 4::int),
    ('semiya-payasam', 1, 'Vermicelli', array['vermicelli'], 'dry-fruits-cereals', array['kheer', 'payasam'], 20, 'g', false, false, null::int),
    ('semiya-payasam', 2, 'Milk', array['milk'], 'dairy-bread-eggs-milk', '{}'::text[], 150, 'ml', false, false, 2::int),
    ('semiya-payasam', 3, 'Sugar', array['sugar'], 'oil-ghee-masala-salt-sugar-jaggery', array['free', 'substitute', 'brown', 'caster', 'icing'], 20, 'g', false, false, null::int),
    ('semiya-payasam', 4, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 5, 'ml', false, false, null::int),
    ('semiya-payasam', 5, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 5, 'g', false, false, null::int),
    ('semiya-payasam', 6, 'Raisins', array['raisins'], 'dry-fruits-cereals', '{}'::text[], 4, 'g', false, false, null::int),
    ('semiya-payasam', 7, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 0.3, 'g', false, true, null::int)
  ) as v(dish_slug, sort_order, label, words, category_slug, not_words, per_person, unit, optional, basic, keeps_days)
  join public.dishes d on d.slug = v.dish_slug;

-- ---------------------------------------------------------------------------------------------
-- 7. Hyderabad's festivals, 2026 and 2027: main days from the Telangana government's 2026 holiday
--    list and published Hindu calendars (Drik Panchang, timeanddate). A day the sources did not agree
--    on is left out (2027: Bonalu, Ganesh Chaturthi, Bathukamma and Dussehra) for the team to add
--    in Console > Catalogue > Festivals once the government list is out. Items for a family of 4.
-- ---------------------------------------------------------------------------------------------
insert into public.festivals (slug, name, short_line, region, sort_order) values
  ('sankranti', 'Sankranti', 'Bhogi, Sankranti and Kanuma: pongali, ariselu and sweet treats', 'Telangana and Andhra', 10),
  ('ugadi', 'Ugadi', 'The Telugu new year: Ugadi pachadi, bobbatlu and pulihora', 'Telangana and Andhra', 20),
  ('sri-rama-navami', 'Sri Rama Navami', 'Panakam, vadapappu and a simple festive meal', 'Hyderabad', 30),
  ('ramzan', 'Ramzan and Eid', 'Dates for iftar, sheer khurma and biryani for Eid', 'Hyderabad', 40),
  ('bonalu', 'Bonalu', 'Telanganas offering to the goddess: bonam rice, jaggery and a festive meal', 'Telangana', 50),
  ('raksha-bandhan', 'Raksha Bandhan', 'Sweets and a little gift for brothers and sisters', 'Hyderabad', 60),
  ('ganesh-chaturthi', 'Ganesh Chaturthi', 'Kudumulu, undrallu and flowers for Vinayaka Chavithi', 'Hyderabad', 70),
  ('bathukamma-dussehra', 'Bathukamma and Dussehra', 'Flowers for Bathukamma and the saddulu rice dishes for Dussehra', 'Telangana', 80),
  ('diwali', 'Diwali', 'Sweets, snacks and gifts for the festival of lights', 'Hyderabad', 90),
  ('christmas', 'Christmas', 'Cake, cookies and a festive Christmas lunch', 'Hyderabad', 100);

insert into public.festival_dates (festival_id, day, note)
select f.id, v.day::date, v.note from (values
  ('sankranti', '2026-01-15', null),
  ('sankranti', '2027-01-15', null),
  ('ugadi', '2026-03-19', null),
  ('ugadi', '2027-04-07', null),
  ('sri-rama-navami', '2026-03-27', null),
  ('sri-rama-navami', '2027-04-15', null),
  ('ramzan', '2026-03-21', 'Eid ul-Fitr; the day depends on the moon'),
  ('ramzan', '2027-03-10', 'Eid ul-Fitr, expected; the moon decides the day'),
  ('bonalu', '2026-08-10', 'The Bonalu holiday in Hyderabad; the festival runs through Ashada'),
  ('raksha-bandhan', '2026-08-28', null),
  ('raksha-bandhan', '2027-08-17', null),
  ('ganesh-chaturthi', '2026-09-14', null),
  ('bathukamma-dussehra', '2026-10-20', 'Vijaya Dasami; Saddula Bathukamma is two days before'),
  ('diwali', '2026-11-08', null),
  ('diwali', '2027-10-29', null),
  ('christmas', '2026-12-25', null),
  ('christmas', '2027-12-25', null)
) as v(slug, day, note) join public.festivals f on f.slug = v.slug;

insert into public.festival_items (festival_id, sort_order, label, words, category_slug, not_words, quantity, unit, optional)
select f.id, v.sort_order, v.label, v.words, v.category_slug, v.not_words, v.quantity, v.unit, v.optional
  from (values
    ('sankranti', 1, 'Jaggery', array['jaggery'], null, '{}'::text[], 1000, 'g', false),
    ('sankranti', 2, 'Sesame seeds', array['sesame seeds'], null, array['oil'], 250, 'g', false),
    ('sankranti', 3, 'Rice flour', array['rice flour'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 1000, 'g', false),
    ('sankranti', 4, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 500, 'ml', false),
    ('sankranti', 5, 'Moong dal', array['moong dal'], 'atta-rice-dal', array['green', 'whole', 'roasted'], 250, 'g', false),
    ('sankranti', 6, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 1000, 'g', false),
    ('sankranti', 7, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 250, 'g', false),
    ('sankranti', 8, 'Coconuts', array['coconut'], 'vegetables-fruits', array['tender', 'grated', 'water', 'oil'], 1, 'piece', false),
    ('sankranti', 9, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 100, 'g', false),
    ('sankranti', 10, 'Raisins', array['raisins'], 'dry-fruits-cereals', '{}'::text[], 100, 'g', false),
    ('sankranti', 11, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 10, 'g', false),
    ('sankranti', 12, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 1000, 'ml', false),
    ('sankranti', 13, 'Sugarcane', array['sugarcane'], 'vegetables-fruits', '{}'::text[], 2, 'piece', true),
    ('sankranti', 14, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 250, 'g', false),
    ('ugadi', 1, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 100, 'g', false),
    ('ugadi', 2, 'Jaggery', array['jaggery'], null, '{}'::text[], 500, 'g', false),
    ('ugadi', 3, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 500, 'g', false),
    ('ugadi', 4, 'Maida', array['maida'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 500, 'g', false),
    ('ugadi', 5, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 250, 'ml', false),
    ('ugadi', 6, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 10, 'g', false),
    ('ugadi', 7, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 1000, 'g', false),
    ('ugadi', 8, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 100, 'g', false),
    ('ugadi', 9, 'Curry leaves', array['curry leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('ugadi', 10, 'Coconuts', array['coconut'], 'vegetables-fruits', array['tender', 'grated', 'water', 'oil'], 2, 'piece', false),
    ('ugadi', 11, 'Mango leaves', array['mango leaves'], 'vegetables-fruits', '{}'::text[], 2, 'bunch', false),
    ('ugadi', 12, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 250, 'g', false),
    ('sri-rama-navami', 1, 'Jaggery', array['jaggery'], null, '{}'::text[], 500, 'g', false),
    ('sri-rama-navami', 2, 'Black pepper', array['black pepper'], 'oil-ghee-masala', '{}'::text[], 20, 'g', false),
    ('sri-rama-navami', 3, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 10, 'g', false),
    ('sri-rama-navami', 4, 'Moong dal', array['moong dal'], 'atta-rice-dal', array['green', 'whole', 'roasted'], 250, 'g', false),
    ('sri-rama-navami', 5, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 250, 'g', false),
    ('sri-rama-navami', 6, 'Coconuts', array['coconut'], 'vegetables-fruits', array['tender', 'grated', 'water', 'oil'], 2, 'piece', false),
    ('sri-rama-navami', 7, 'Bananas', array['banana'], 'vegetables-fruits-fresh-fruits', array['raw'], 12, 'piece', false),
    ('sri-rama-navami', 8, 'Tulsi leaves', array['tulsi leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('sri-rama-navami', 9, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 250, 'g', false),
    ('ramzan', 1, 'Dates', array['dates'], 'dry-fruits-cereals-dates', '{}'::text[], 500, 'g', false),
    ('ramzan', 2, 'Vermicelli', array['vermicelli'], 'dry-fruits-cereals', array['kheer', 'payasam'], 400, 'g', false),
    ('ramzan', 3, 'Milk', array['milk'], 'dairy-bread-eggs-milk', '{}'::text[], 2000, 'ml', false),
    ('ramzan', 4, 'Sugar', array['sugar'], 'oil-ghee-masala-salt-sugar-jaggery', array['free', 'substitute', 'brown', 'caster', 'icing'], 1000, 'g', false),
    ('ramzan', 5, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 250, 'g', false),
    ('ramzan', 6, 'Almonds', array['almonds'], 'dry-fruits-cereals', array['roasted', 'milk', 'rosemary'], 250, 'g', false),
    ('ramzan', 7, 'Raisins', array['raisins'], 'dry-fruits-cereals', '{}'::text[], 100, 'g', false),
    ('ramzan', 8, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 500, 'ml', false),
    ('ramzan', 9, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 2000, 'g', false),
    ('ramzan', 10, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 10, 'g', false),
    ('ramzan', 11, 'Broken wheat', array['daliya', 'broken wheat'], null, '{}'::text[], 500, 'g', false),
    ('ramzan', 12, 'Mint', array['mint'], 'vegetables-fruits', '{}'::text[], 100, 'g', false),
    ('ramzan', 13, 'Mutton', array['goat meat', 'mutton', 'sheep meat'], 'chicken-meat-fish-mutton', array['liver', 'trotters', 'mince'], 1000, 'g', true),
    ('bonalu', 1, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 1000, 'g', false),
    ('bonalu', 2, 'Jaggery', array['jaggery'], null, '{}'::text[], 500, 'g', false),
    ('bonalu', 3, 'Milk', array['milk'], 'dairy-bread-eggs-milk', '{}'::text[], 1000, 'ml', false),
    ('bonalu', 4, 'Turmeric', array['turmeric powder'], null, '{}'::text[], 100, 'g', false),
    ('bonalu', 5, 'Onions', array['onion'], 'vegetables-fruits', array['spring'], 1000, 'g', false),
    ('bonalu', 6, 'Coconuts', array['coconut'], 'vegetables-fruits', array['tender', 'grated', 'water', 'oil'], 2, 'piece', false),
    ('bonalu', 7, 'Mango leaves', array['mango leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('bonalu', 8, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 250, 'g', false),
    ('bonalu', 9, 'Chicken', array['chicken curry cut', 'chicken'], 'chicken-meat-fish-fresh-meat', array['liver', 'gizzard'], 1000, 'g', true),
    ('raksha-bandhan', 1, 'Indian sweets', '{}'::text[], 'sweets-chocolates-indian-sweets', '{}'::text[], 500, 'g', false),
    ('raksha-bandhan', 2, 'Dry fruit gift box', '{}'::text[], 'dry-fruits-cereals-dry-fruit-gift-packs', '{}'::text[], 1, 'piece', false),
    ('raksha-bandhan', 3, 'Chocolate gift pack', '{}'::text[], 'sweets-chocolates-chocolate-gift-pack', '{}'::text[], 1, 'piece', true),
    ('ganesh-chaturthi', 1, 'Rice flour', array['rice flour'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 1000, 'g', false),
    ('ganesh-chaturthi', 2, 'Jaggery', array['jaggery'], null, '{}'::text[], 500, 'g', false),
    ('ganesh-chaturthi', 3, 'Coconuts', array['coconut'], 'vegetables-fruits', array['tender', 'grated', 'water', 'oil'], 2, 'piece', false),
    ('ganesh-chaturthi', 4, 'Chana dal', array['chana dal'], 'atta-rice-dal', array['roasted'], 250, 'g', false),
    ('ganesh-chaturthi', 5, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 250, 'ml', false),
    ('ganesh-chaturthi', 6, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 10, 'g', false),
    ('ganesh-chaturthi', 7, 'Sesame seeds', array['sesame seeds'], null, array['oil'], 100, 'g', false),
    ('ganesh-chaturthi', 8, 'Bananas', array['banana'], 'vegetables-fruits-fresh-fruits', array['raw'], 12, 'piece', false),
    ('ganesh-chaturthi', 9, 'Betel leaves', array['betel leaves'], 'vegetables-fruits', '{}'::text[], 10, 'piece', false),
    ('ganesh-chaturthi', 10, 'Mango leaves', array['mango leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('ganesh-chaturthi', 11, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 500, 'g', false),
    ('bathukamma-dussehra', 1, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 1000, 'g', false),
    ('bathukamma-dussehra', 2, 'Chrysanthemums', array['chrysanthemum'], 'vegetables-fruits', '{}'::text[], 2, 'bunch', false),
    ('bathukamma-dussehra', 3, 'Rice', '{}'::text[], 'atta-rice-dal-local-rice', '{}'::text[], 2000, 'g', false),
    ('bathukamma-dussehra', 4, 'Lemon', array['lemon', 'lime'], 'vegetables-fruits', array['lemongrass', 'mosambi'], 250, 'g', false),
    ('bathukamma-dussehra', 5, 'Tamarind', array['tamarind'], null, array['chutney', 'candy'], 200, 'g', false),
    ('bathukamma-dussehra', 6, 'Coconut', array['grated coconut', 'coconut'], 'vegetables-fruits', array['tender', 'pooja', 'water', 'oil'], 200, 'g', false),
    ('bathukamma-dussehra', 7, 'Curd', array['curd', 'yogurt'], 'dairy-bread-eggs-curd-yogurt', array['greek', 'probiotic'], 1000, 'g', false),
    ('bathukamma-dussehra', 8, 'Jaggery', array['jaggery'], null, '{}'::text[], 500, 'g', false),
    ('bathukamma-dussehra', 9, 'Peanuts', array['peanuts'], null, array['masala', 'butter', 'coated'], 250, 'g', false),
    ('bathukamma-dussehra', 10, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 250, 'ml', false),
    ('bathukamma-dussehra', 11, 'Sesame seeds', array['sesame seeds'], null, array['oil'], 100, 'g', false),
    ('bathukamma-dussehra', 12, 'Mango leaves', array['mango leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('diwali', 1, 'Besan', array['besan'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 1000, 'g', false),
    ('diwali', 2, 'Sugar', array['sugar'], 'oil-ghee-masala-salt-sugar-jaggery', array['free', 'substitute', 'brown', 'caster', 'icing'], 2000, 'g', false),
    ('diwali', 3, 'Ghee', array['ghee'], 'oil-ghee-masala', '{}'::text[], 1000, 'ml', false),
    ('diwali', 4, 'Maida', array['maida'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 1000, 'g', false),
    ('diwali', 5, 'Rice flour', array['rice flour'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 500, 'g', false),
    ('diwali', 6, 'Oil', array['oil'], 'oil-ghee-masala-oil', array['olive', 'coconut', 'mustard', 'sesame'], 2000, 'ml', false),
    ('diwali', 7, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 250, 'g', false),
    ('diwali', 8, 'Almonds', array['almonds'], 'dry-fruits-cereals', array['roasted', 'milk', 'rosemary'], 250, 'g', false),
    ('diwali', 9, 'Raisins', array['raisins'], 'dry-fruits-cereals', '{}'::text[], 100, 'g', false),
    ('diwali', 10, 'Cardamom', array['cardamom'], 'oil-ghee-masala', '{}'::text[], 20, 'g', false),
    ('diwali', 11, 'Dry fruit gift box', '{}'::text[], 'dry-fruits-cereals-dry-fruit-gift-packs', '{}'::text[], 1, 'piece', false),
    ('diwali', 12, 'Namkeen gift box', '{}'::text[], 'chips-namkeen-gift-packs', '{}'::text[], 1, 'piece', true),
    ('diwali', 13, 'Chocolate gift pack', '{}'::text[], 'sweets-chocolates-chocolate-gift-pack', '{}'::text[], 1, 'piece', true),
    ('diwali', 14, 'Marigold flowers', array['marigold flowers'], 'vegetables-fruits', '{}'::text[], 500, 'g', false),
    ('diwali', 15, 'Mango leaves', array['mango leaves'], 'vegetables-fruits', '{}'::text[], 1, 'bunch', false),
    ('christmas', 1, 'Maida', array['maida'], 'atta-rice-dal-besan-sooji-maida', '{}'::text[], 1000, 'g', false),
    ('christmas', 2, 'Sugar', array['sugar'], 'oil-ghee-masala-salt-sugar-jaggery', array['free', 'substitute', 'brown', 'caster', 'icing'], 1000, 'g', false),
    ('christmas', 3, 'Butter', array['butter'], 'dairy-bread-eggs-cheese-butter', array['spread'], 500, 'g', false),
    ('christmas', 4, 'Eggs', array['eggs'], null, array['quail'], 12, 'piece', false),
    ('christmas', 5, 'Raisins', array['raisins'], 'dry-fruits-cereals', '{}'::text[], 250, 'g', false),
    ('christmas', 6, 'Cashews', array['cashews', 'cashew'], 'dry-fruits-cereals', array['roasted', 'coated', 'salted', 'chilli'], 250, 'g', false),
    ('christmas', 7, 'Fruit cake', array['fruit cake', 'plum cake'], null, '{}'::text[], 500, 'g', false),
    ('christmas', 8, 'Basmati rice', array['basmati'], 'atta-rice-dal', array['brown'], 1000, 'g', false),
    ('christmas', 9, 'Chicken', array['chicken curry cut', 'chicken'], 'chicken-meat-fish-fresh-meat', array['liver', 'gizzard'], 1000, 'g', true),
    ('christmas', 10, 'Chocolate gift pack', '{}'::text[], 'sweets-chocolates-chocolate-gift-pack', '{}'::text[], 1, 'piece', true)
  ) as v(slug, sort_order, label, words, category_slug, not_words, quantity, unit, optional)
  join public.festivals f on f.slug = v.slug;

insert into public.festival_dishes (festival_id, dish_id)
select f.id, d.id from (values
  ('sankranti', 'ven-pongal'),
  ('sankranti', 'pulihora'),
  ('sankranti', 'semiya-payasam'),
  ('ugadi', 'pulihora'),
  ('sri-rama-navami', 'curd-rice'),
  ('ramzan', 'chicken-biryani'),
  ('ramzan', 'semiya-payasam'),
  ('bonalu', 'chicken-curry'),
  ('raksha-bandhan', 'semiya-payasam'),
  ('ganesh-chaturthi', 'pulihora'),
  ('bathukamma-dussehra', 'lemon-rice'),
  ('bathukamma-dussehra', 'pulihora'),
  ('bathukamma-dussehra', 'curd-rice'),
  ('diwali', 'semiya-payasam'),
  ('christmas', 'chicken-biryani')
) as v(festival, dish) join public.festivals f on f.slug = v.festival join public.dishes d on d.slug = v.dish;
