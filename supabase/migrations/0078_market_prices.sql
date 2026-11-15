-- 0078: real prices and market-price recommendations per store (owner's point 73), price
-- suggestions from context with the owner's guard limits and staffing rates learned from real
-- order times (point 39), under the company rule (CLAUDE.md): AI recommends; a person decides.
--
-- * Price areas. Every store has a price area (stores.price_area), set from its map location: the
--   nearest area whose circle holds it, else the default area (Hyderabad for this region). An admin
--   can choose another (price_area_set_by keeps the choice when the store moves). The default lists
--   count as the default area. Areas say which government rates apply (state, DCA centre, mandi
--   district).
-- * Every price change is logged (price_changes) under the person whose login made it: a store's
--   price (inventory.price_override), a default list's price, RATION's price, a shop's own item.
--   Changes a following store takes with its default list are marked with_list. This log is also the
--   "1 change per item per week" guard.
-- * Price suggestions (price_suggestions) are the lines of AI recommendations (ai_recommendations):
--   one line per store (or default list) and item, with the price suggested after the guard limits,
--   what the source said, the source and its date, the reasons and the expected effect. They come
--   from three places, all stored the same way:
--     - price_review: the owner's "Export for price review" file researched on the web in a chat,
--       brought back with "Import price recommendations" (admin_import_price_recommendations);
--     - market_prices: the "Market prices" button (ai-assist fetches the government's published
--       retail and mandi rates for the store's area; the rates are kept in market_prices);
--     - admin_pricing: the admin assistant's price suggestions from context (demand against the
--       forecast, stock and expiry, price sensitivity, cost trend, staples, similar items, unmet
--       demand, market prices).
--   The AI service still writes only ai_record_recommendation: a line list in its output
--   (price_lines) is turned into price_suggestions rows by a trigger, which also clamps every price
--   to the guard limits and checks the store and item. A newer line for the same store (or list) and
--   item replaces a pending older one (superseded).
-- * Guard limits (pricing_settings, Settings > Price guard limits, the owner's numbers): at most 10%
--   a step, one change per item every 7 days, an 8% profit floor over cost (stock expiring within the
--   clearing days excepted), never above MRP; a surge raises only up to MRP and never a staple
--   (ration_staples). Suggestions are clamped to them; Accept and Edit are refused beyond them.
-- * Accept, Edit or Reject (admins): admin_decide_price_suggestion and, for a grouped row,
--   admin_decide_price_group ("Accept for all"). Accept sets the price through the function a person
--   uses on Inventory: partner_set_listing (a store's price), partner_update_item (a shop's own item)
--   or admin_update_default_list (a default list's price), as the admin, so the change is logged under
--   them with the suggestion beside it. Stores following the list take an accepted list price through
--   0069's following; their pending lines that now match are marked taken with the list; customised
--   stores get the change to review (0069's pending_list_changes), as for any list change.
-- * Grouping (admin_price_suggestions): pending lines group only when the item, the price area, the
--   current price, the suggested price, the source and the source date all match.
-- * Staffing (staffing_settings, ai_admin_staffing_rates): orders an hour per packer and per rider
--   learned per store from real pick and delivery times (order_events) once the store has enough
--   measured orders (50 in 4 weeks), else the fixed 12 and 4. Fixed numbers the team controls.
--
-- New AI features in the register (both Off until the owner switches them on): price_review and
-- market_prices. No model is used by either; the budget only keeps the switch working.
--
-- Existing objects changed here: none replaced. New triggers on inventory (price_changes_inventory),
-- default_list_items (price_changes_default_list), products (price_changes_products), stores
-- (stores_price_area) and ai_recommendations (ai_recommendations_price_lines); new columns on stores
-- (price_area, price_area_set_by).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings the owner controls
-- ---------------------------------------------------------------------------------------------
create table public.pricing_settings (
  id boolean primary key default true check (id),
  max_step_pct numeric(5, 2) not null default 10 check (max_step_pct > 0 and max_step_pct <= 50),
  min_days_between integer not null default 7 check (min_days_between between 0 and 90),
  profit_floor_pct numeric(5, 2) not null default 8 check (profit_floor_pct between 0 and 100),
  clearing_days integer not null default 7 check (clearing_days between 1 and 60),
  staples_never_surged boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.pricing_settings default values;
alter table public.pricing_settings enable row level security;
create policy "pricing_settings admin read" on public.pricing_settings for select using (public.is_admin());
comment on table public.pricing_settings is 'Guard limits on AI price suggestions (owner''s settings): step, days between changes, profit floor, clearing window, staples never surged. Never above MRP is fixed.';

create table public.staffing_settings (
  id boolean primary key default true check (id),
  min_orders integer not null default 50 check (min_orders between 5 and 10000),
  weeks integer not null default 4 check (weeks between 1 and 26),
  packer_orders_per_hour numeric(6, 1) not null default 12 check (packer_orders_per_hour > 0 and packer_orders_per_hour <= 120),
  rider_orders_per_hour numeric(6, 1) not null default 4 check (rider_orders_per_hour > 0 and rider_orders_per_hour <= 60),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.staffing_settings default values;
alter table public.staffing_settings enable row level security;
create policy "staffing_settings admin read" on public.staffing_settings for select using (public.is_admin());
comment on table public.staffing_settings is 'Staffing suggestions: learn rates per store once it has min_orders measured orders in weeks; until then the fixed rates.';

-- ---------------------------------------------------------------------------------------------
-- 2. Price areas
-- ---------------------------------------------------------------------------------------------
create table public.price_areas (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (length(name) between 1 and 80),
  state text not null check (length(state) between 1 and 80),     -- as the government sources write it
  dca_centre text,                                                 -- the DCA Price Monitoring Cell centre
  mandi_district text,                                             -- Agmarknet district; null: the whole state
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius_km integer not null default 60 check (radius_km between 1 and 2000),
  is_default boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index price_areas_one_default on public.price_areas (is_default) where is_default;
alter table public.price_areas enable row level security;
create policy "price_areas admin read" on public.price_areas for select using (public.is_admin());
insert into public.price_areas (code, name, state, dca_centre, mandi_district, lat, lng, radius_km, is_default)
values ('hyderabad', 'Hyderabad', 'Telangana', 'Hyderabad', 'Hyderabad', 17.385, 78.4867, 60, true);

-- Great-circle distance in km.
create or replace function public.km_between(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
returns double precision language sql immutable set search_path = public as $$
  select 2 * 6371 * asin(sqrt(power(sin(radians(p_lat2 - p_lat1) / 2), 2)
                              + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)));
$$;

-- The area a map location falls in: the nearest whose circle holds it, else the default area.
create or replace function public.price_area_for(p_lat double precision, p_lng double precision)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.code from public.price_areas a
      where p_lat is not null and p_lng is not null and public.km_between(p_lat, p_lng, a.lat, a.lng) <= a.radius_km
      order by public.km_between(p_lat, p_lng, a.lat, a.lng) limit 1),
    (select code from public.price_areas where is_default));
$$;

alter table public.stores
  add column price_area text references public.price_areas (code) on update cascade,
  add column price_area_set_by uuid references public.profiles (id) on delete set null;
comment on column public.stores.price_area is 'Whose market rates its prices follow: from the map location, unless an admin chose it (price_area_set_by).';

create or replace function public.stores_price_area()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.price_area_set_by is null or new.price_area is null then
    new.price_area := public.price_area_for(new.lat, new.lng);
  end if;
  return new;
end;
$$;
create trigger stores_price_area before insert or update of lat, lng, price_area, price_area_set_by on public.stores
  for each row execute function public.stores_price_area();
update public.stores set price_area = public.price_area_for(lat, lng);
alter table public.stores alter column price_area set not null;

-- Stores whose area comes from their map location take a changed area at once.
create or replace function public.price_areas_refresh_stores()
returns void language sql security definer set search_path = public as $$
  update public.stores set price_area = public.price_area_for(lat, lng)
   where price_area_set_by is null and price_area is distinct from public.price_area_for(lat, lng);
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Every price change, under the person who made it
-- ---------------------------------------------------------------------------------------------
create table public.price_changes (
  id bigserial primary key,
  target text not null check (target in ('store', 'default_list', 'ration_price')),
  store_id uuid references public.stores (id) on delete cascade,   -- store; ration_price of a shop's own item
  section text check (section is null or section in ('dark_store', 'godown', 'retailer')),
  product_id uuid not null references public.products (id) on delete cascade,
  price_before bigint,          -- what customers paid there (the store's own price, else RATION's)
  price_after bigint,
  with_list boolean not null default false,   -- a following store taking its default list's change
  suggestion_id bigint,         -- the AI suggestion a person accepted, when the change came from one
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index price_changes_store_idx on public.price_changes (store_id, product_id, changed_at desc);
create index price_changes_list_idx on public.price_changes (section, product_id, changed_at desc) where target = 'default_list';
alter table public.price_changes enable row level security;
create policy "price_changes admin read" on public.price_changes for select using (public.is_admin());

create or replace function public.price_change_actor()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where id = auth.uid();
$$;

create or replace function public.price_changes_inventory()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ration bigint := (select price from public.products where id = new.product_id);
begin
  if tg_op = 'INSERT' and new.price_override is null then
    return null;
  end if;
  insert into public.price_changes (target, store_id, product_id, price_before, price_after, with_list, suggestion_id, changed_by)
  values ('store', new.store_id, new.product_id,
          case when tg_op = 'UPDATE' then coalesce(old.price_override, v_ration) end, coalesce(new.price_override, v_ration),
          coalesce(current_setting('ration.list_sync', true), '') = 'on',
          nullif(current_setting('ration.price_suggestion', true), '')::bigint, public.price_change_actor());
  return null;
end;
$$;
create trigger price_changes_inventory_insert after insert on public.inventory
  for each row when (new.price_override is not null) execute function public.price_changes_inventory();
create trigger price_changes_inventory_update after update of price_override on public.inventory
  for each row when (old.price_override is distinct from new.price_override) execute function public.price_changes_inventory();

create or replace function public.price_changes_default_list()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ration bigint := (select price from public.products where id = new.product_id);
begin
  insert into public.price_changes (target, section, product_id, price_before, price_after, suggestion_id, changed_by)
  values ('default_list', new.section, new.product_id,
          case when tg_op = 'UPDATE' then coalesce(old.price_override, v_ration) end, coalesce(new.price_override, v_ration),
          nullif(current_setting('ration.price_suggestion', true), '')::bigint, public.price_change_actor());
  return null;
end;
$$;
create trigger price_changes_default_list_insert after insert on public.default_list_items
  for each row when (new.slot = 'active' and new.price_override is not null) execute function public.price_changes_default_list();
create trigger price_changes_default_list_update after update of price_override on public.default_list_items
  for each row when (new.slot = 'active' and old.price_override is distinct from new.price_override) execute function public.price_changes_default_list();

create or replace function public.price_changes_products()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.price_changes (target, store_id, product_id, price_before, price_after, suggestion_id, changed_by)
  values ('ration_price', new.owner_store_id, new.id, old.price, new.price,
          nullif(current_setting('ration.price_suggestion', true), '')::bigint, public.price_change_actor());
  return null;
end;
$$;
create trigger price_changes_products after update of price on public.products
  for each row when (old.price is distinct from new.price) execute function public.price_changes_products();

-- ---------------------------------------------------------------------------------------------
-- 4. Helpers: the price now, cost, staples, the last change
-- ---------------------------------------------------------------------------------------------

-- The price customers pay at a store (its own price, else RATION's), or a default list's price.
create or replace function public.price_now(p_store_id uuid, p_section text, p_product_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select case
    when p_store_id is not null then
      (select coalesce((select i.price_override from public.inventory i where i.store_id = p_store_id and i.product_id = p.id), p.price))
    else
      (select coalesce((select d.price_override from public.default_list_items d where d.section = p_section and d.slot = 'active' and d.product_id = p.id), p.price))
  end
  from public.products p where p.id = p_product_id;
$$;

-- What one unit costs: the store's last cost (a loose size: the basin's cost per base unit times the
-- size), or for a default list the average over its section's stores.
create or replace function public.price_cost(p_store_id uuid, p_section text, p_product_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  with ls as (select * from public.loose_size_of(p_product_id)),
  per_store as (
    select s.id as store_id,
           coalesce((select cb.last_unit_cost * ls.amount from ls join public.inventory_costs cb on cb.store_id = s.id and cb.product_id = ls.basin_product_id),
                    (select c.last_unit_cost from public.inventory_costs c where c.store_id = s.id and c.product_id = p_product_id)) as cost
      from public.stores s
     where (p_store_id is not null and s.id = p_store_id) or (p_store_id is null and s.kind = p_section)
  )
  select round(avg(cost))::bigint from per_store where cost is not null;
$$;

-- A staple (ration_staples: the monthly plan's rice, atta, dal, oil, sugar, salt, tea, detergent).
create or replace function public.product_is_staple(p_product_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ration_staples st
      join public.categories c on c.slug = st.category_slug
      join public.products p on p.id = p_product_id
     where st.active
       and (p.category_id = c.id or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = c.id))
       and (st.name_like is null or p.name ilike '%' || st.name_like || '%'));
$$;

-- The last change a person made to this price (not one taken with the default list).
create or replace function public.price_last_change(p_store_id uuid, p_section text, p_product_id uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select max(changed_at) from public.price_changes c
   where c.product_id = p_product_id and not c.with_list
     and ((p_store_id is not null and c.store_id = p_store_id and c.target in ('store', 'ration_price'))
          or (p_store_id is null and c.target = 'default_list' and c.section = p_section));
$$;

-- The area a store's (or a default list's) prices follow.
create or replace function public.price_area_of(p_store_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select price_area from public.stores where id = p_store_id), (select code from public.price_areas where is_default));
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The register
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance, notes) values
  ('price_review', 'Price review from the web',
   'The owner exports every store''s items (Inventory > Export for price review), researches each item for each store''s area on the web in a chat, and imports the file back: each recommended price, with its source and date, becomes a suggestion per store and item. An admin accepts, edits or rejects each; Accept sets the price through Inventory''s own action as that admin. Branded selling prices come only this way, never copied from other apps.',
   'Share of suggestions accepted; margin kept above the floor; no price above MRP.', 'Admins set prices on Inventory by hand.', 1, '{local}', 50,
   'No AI model runs in RATION for this: the research happens in the owner''s chat. The budget only keeps the switch working.'),
  ('market_prices', 'Government market prices',
   'The Market prices button on Inventory fetches today''s published retail rates (Department of Consumer Affairs Price Monitoring Cell) and mandi rates (Agmarknet) for the store''s price area, matches them to its loose and unbranded items per size, and suggests prices within the guard limits. An admin accepts, edits or rejects each. The rates also feed the assistant''s price suggestions as a reason.',
   'Share of suggestions accepted; fetches that reach the source.', 'Admins check the government sites themselves.', 1, '{local}', 50,
   'Fetched by the ai-assist function from the government sites (no AI model, no cost). Unbranded items only.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 6. Government rates: what each source calls a commodity, and the rates fetched
-- ---------------------------------------------------------------------------------------------
create table public.market_commodities (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  per text not null check (per in ('kg', 'litre')),     -- the source's unit
  dca_names text[] not null default '{}',               -- as the DCA retail price report writes it
  mandi_names text[] not null default '{}',             -- as Agmarknet writes it
  words text[] not null,                                -- an item matches when its name has one of these words
  exclude_words text[] not null default '{}',           -- and none of these
  active boolean not null default true
);
alter table public.market_commodities enable row level security;
create policy "market_commodities admin read" on public.market_commodities for select using (public.is_admin());
insert into public.market_commodities (key, label, per, dca_names, mandi_names, words, exclude_words) values
  ('rice', 'Rice', 'kg', '{Rice}', '{Rice}', '{rice,chawal,biyyam}', '{flakes,poha,flour,bran,puffed,murmura,cake,noodles,vermicelli,papad}'),
  ('wheat', 'Wheat', 'kg', '{Wheat}', '{Wheat}', '{wheat,gehun}', '{flour,atta,rava,sooji,dalia,flakes,bran}'),
  ('atta', 'Atta (wheat flour)', 'kg', '{"Atta (wheat)",Atta}', '{}', '{atta}', '{multigrain,ragi,jowar,bajra,rice,besan,maida,noodles}'),
  ('gram_dal', 'Gram dal (chana dal)', 'kg', '{"Gram Dal"}', '{"Bengal Gram Dal (Chana Dal)","Bengal Gram(Gram)(Whole)"}', '{chana,gram,senagapappu}', '{besan,flour,roasted,kabuli,sattu}'),
  ('tur_dal', 'Tur / arhar dal', 'kg', '{"Tur/Arhar Dal","Tur Dal","Arhar Dal"}', '{"Arhar Dal(Tur Dal)","Arhar (Tur/Red Gram)(Whole)"}', '{toor,tur,arhar,kandipappu}', '{}'),
  ('urad_dal', 'Urad dal', 'kg', '{"Urad Dal"}', '{"Black Gram Dal (Urd Dal)","Black Gram (Urd Beans)(Whole)"}', '{urad,minapappu}', '{papad,flour}'),
  ('moong_dal', 'Moong dal', 'kg', '{"Moong Dal"}', '{"Green Gram Dal (Moong Dal)","Green Gram (Moong)(Whole)"}', '{moong,mung,pesarapappu}', '{sprouts,namkeen}'),
  ('masoor_dal', 'Masoor dal', 'kg', '{"Masoor Dal"}', '{"Masur Dal","Lentil (Masur)(Whole)"}', '{masoor,masur}', '{}'),
  ('sugar', 'Sugar', 'kg', '{Sugar}', '{Sugar}', '{sugar,chakkera}', '{free,candy,cubes,powdered,icing,brown,syrup}'),
  ('milk', 'Milk', 'litre', '{Milk}', '{}', '{milk}', '{powder,chocolate,condensed,butter,shake,coconut,almond,soya,flavoured}'),
  ('groundnut_oil', 'Groundnut oil', 'kg', '{"Groundnut Oil (Packed)","Groundnut Oil"}', '{"Groundnut Oil"}', '{groundnut,peanut}', '{chikki,butter,roasted,salted}'),
  ('mustard_oil', 'Mustard oil', 'kg', '{"Mustard Oil (Packed)","Mustard Oil"}', '{"Mustard Oil"}', '{mustard}', '{seeds,sauce,greens,rai}'),
  ('sunflower_oil', 'Sunflower oil', 'kg', '{"Sunflower Oil (Packed)","Sunflower Oil"}', '{"Sunflower Oil"}', '{sunflower}', '{seeds}'),
  ('soya_oil', 'Soya oil', 'kg', '{"Soya Oil (Packed)","Soya Oil"}', '{"Soyabean Oil"}', '{soya,soyabean}', '{chunks,granules,sauce,milk}'),
  ('palm_oil', 'Palm oil', 'kg', '{"Palm Oil (Packed)","Palm Oil"}', '{"Palm Oil"}', '{palm,palmolein}', '{jaggery,sugar}'),
  ('gur', 'Gur (jaggery)', 'kg', '{Gur}', '{Gur(Jaggery)}', '{gur,jaggery,bellam}', '{powder}'),
  ('tea_loose', 'Tea (loose)', 'kg', '{"Tea Loose"}', '{}', '{tea}', '{bags,green,iced,masala,premix,lemon,cup}'),
  ('salt', 'Salt (iodised)', 'kg', '{"Salt Pack (Iodised)","Salt Pack"}', '{}', '{salt,uppu}', '{rock,black,pink,sea,low}'),
  ('potato', 'Potato', 'kg', '{Potato}', '{Potato}', '{potato,aloo,bangaladumpa}', '{chips,fries,wedges,sweet,baby,smiles}'),
  ('onion', 'Onion', 'kg', '{Onion}', '{Onion}', '{onion,onions,pyaz,ullipaya}', '{spring,powder,paste,fried,flakes,rings,sambar}'),
  ('tomato', 'Tomato', 'kg', '{Tomato}', '{Tomato}', '{tomato,tomatoes,tamatar}', '{ketchup,sauce,puree,paste,soup,cherry}');

create table public.market_prices (
  id bigserial primary key,
  price_area text not null references public.price_areas (code) on update cascade on delete cascade,
  commodity text not null references public.market_commodities (key) on update cascade on delete cascade,
  source text not null check (source in ('dca', 'agmarknet')),
  place text not null,                       -- the DCA centre or the mandi
  price_date date not null,
  price bigint not null check (price > 0),   -- paise per kg or litre: retail (DCA), modal (mandi)
  min_price bigint,
  max_price bigint,
  per text not null check (per in ('kg', 'litre')),
  source_url text,
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  fetched_at timestamptz not null default now(),
  unique (price_area, commodity, source, place, price_date)
);
create index market_prices_latest_idx on public.market_prices (price_area, commodity, price_date desc);
alter table public.market_prices enable row level security;
create policy "market_prices admin read" on public.market_prices for select using (public.is_admin());

-- ---------------------------------------------------------------------------------------------
-- 7. Price suggestions (the lines of AI recommendations) and the guard limits
-- ---------------------------------------------------------------------------------------------
create table public.price_suggestions (
  id bigserial primary key,
  recommendation_id uuid not null references public.ai_recommendations (id) on delete cascade,
  feature text not null,
  store_id uuid references public.stores (id) on delete cascade,     -- null: the default list of section
  section text check (section is null or section in ('dark_store', 'godown')),
  product_id uuid not null references public.products (id) on delete cascade,
  price_area text not null,
  price_now bigint not null,              -- when suggested
  suggested_price bigint not null check (suggested_price > 0),   -- within the guard limits
  market_price bigint,                    -- what the source said, before the guard limits
  source text not null check (length(source) between 1 and 200),
  source_url text check (source_url is null or source_url ~* '^https?://'),
  source_date date not null,
  surge boolean not null default false,
  clearing boolean not null default false,   -- clearing stock near expiry: the profit floor does not apply
  reasons jsonb not null default '[]',       -- [{kind, text}]
  expected jsonb,                            -- the expected effect, worked out by RATION
  guard_notes text[] not null default '{}',
  wait_until timestamptz,                    -- changed recently: the earliest it can change
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited', 'rejected', 'superseded')),
  decided_price bigint,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  applied jsonb,
  created_at timestamptz not null default now(),
  check ((store_id is null) <> (section is null))
);
create index price_suggestions_store_idx on public.price_suggestions (store_id, product_id, created_at desc);
create index price_suggestions_list_idx on public.price_suggestions (section, product_id, created_at desc) where section is not null;
create index price_suggestions_pending_idx on public.price_suggestions (status, product_id) where status = 'pending';
create index price_suggestions_rec_idx on public.price_suggestions (recommendation_id);
alter table public.price_suggestions enable row level security;
create policy "price_suggestions admin read" on public.price_suggestions for select using (public.is_admin());

-- A suggested price within the guard limits, with what was changed and why. Null when the item has no
-- price there. wait_until: changed too recently; it can change from then.
create or replace function public.price_guard_clamp(p_store_id uuid, p_section text, p_product_id uuid, p_price bigint, p_surge boolean default false, p_clearing boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.pricing_settings%rowtype;
  v_now bigint := public.price_now(p_store_id, p_section, p_product_id);
  v_mrp bigint := (select mrp from public.products where id = p_product_id);
  v_cost bigint := public.price_cost(p_store_id, p_section, p_product_id);
  v_p bigint := p_price;
  v_lo bigint;
  v_hi bigint;
  v_floor bigint;
  v_min bigint;
  v_last timestamptz;
  v_wait timestamptz;
  v_notes text[] := '{}';
  v_down bigint;
  v_up bigint;
begin
  select * into s from public.pricing_settings;
  if v_now is null or v_mrp is null or p_price is null or p_price <= 0 then
    return null;
  end if;
  if p_surge and v_p > v_now and s.staples_never_surged and public.product_is_staple(p_product_id) then
    v_p := v_now;
    v_notes := v_notes || 'A staple: not raised for a surge'::text;
  end if;
  v_lo := ceil(v_now * (100 - s.max_step_pct) / 100.0);
  v_hi := floor(v_now * (100 + s.max_step_pct) / 100.0);
  v_min := v_lo;
  if v_cost is not null and not p_clearing then
    v_floor := ceil(v_cost * (100 + s.profit_floor_pct) / 100.0);
    -- Never below the floor; already below it: never lower than now.
    v_min := greatest(v_lo, least(v_floor, v_now));
  end if;
  if v_p < v_min then
    v_notes := v_notes || case when v_min > v_lo then format('Kept at the %s%% profit floor over cost', trim(to_char(s.profit_floor_pct, 'FM990.##')))
                               else format('At most %s%% a step', trim(to_char(s.max_step_pct, 'FM990.##'))) end;
    v_p := v_min;
  elsif v_p > v_hi then
    v_notes := v_notes || format('At most %s%% a step', trim(to_char(s.max_step_pct, 'FM990.##')));
    v_p := v_hi;
  end if;
  if v_p > v_mrp then
    v_notes := v_notes || 'Never above MRP'::text;
    v_p := v_mrp;
  end if;
  -- To the rupee, nearest first, as long as every limit holds and the change keeps its direction.
  v_lo := case when v_p >= v_now then v_now else v_min end;
  v_hi := case when v_p <= v_now then v_now else least(v_hi, v_mrp) end;
  v_down := floor(v_p / 100.0) * 100;
  v_up := ceil(v_p / 100.0) * 100;
  if v_p - v_down <= v_up - v_p and v_down between v_lo and v_hi and v_down > 0 then
    v_p := v_down;
  elsif v_up between v_lo and v_hi then
    v_p := v_up;
  elsif v_down between v_lo and v_hi and v_down > 0 then
    v_p := v_down;
  end if;
  v_last := public.price_last_change(p_store_id, p_section, p_product_id);
  if s.min_days_between > 0 and v_last is not null and v_last > now() - make_interval(days => s.min_days_between) then
    v_wait := v_last + make_interval(days => s.min_days_between);
    v_notes := v_notes || format('Changed on %s: one change every %s days, next from %s',
                                 to_char(v_last at time zone 'Asia/Kolkata', 'DD Mon'), s.min_days_between, to_char(v_wait at time zone 'Asia/Kolkata', 'DD Mon'));
  end if;
  return jsonb_build_object('price', v_p, 'price_now', v_now, 'mrp', v_mrp, 'cost', v_cost, 'floor', v_floor,
                            'notes', to_jsonb(v_notes), 'wait_until', v_wait);
end;
$$;

-- A price a person accepts or edits from a suggestion: refused beyond the guard limits.
create or replace function public.price_guard_check(p_store_id uuid, p_section text, p_product_id uuid, p_price bigint, p_surge boolean default false, p_clearing boolean default false)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  s public.pricing_settings%rowtype;
  v_now bigint := public.price_now(p_store_id, p_section, p_product_id);
  v_mrp bigint := (select mrp from public.products where id = p_product_id);
  v_cost bigint := public.price_cost(p_store_id, p_section, p_product_id);
  v_last timestamptz := public.price_last_change(p_store_id, p_section, p_product_id);
begin
  select * into s from public.pricing_settings;
  if p_price is null or p_price <= 0 or v_now is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_price > v_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if p_price = v_now then
    return;
  end if;
  if s.min_days_between > 0 and v_last is not null and v_last > now() - make_interval(days => s.min_days_between) then
    raise exception 'PRICE_CHANGED_RECENTLY:%', to_char((v_last + make_interval(days => s.min_days_between)) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') using errcode = 'P0001';
  end if;
  if abs(p_price - v_now) * 100 > v_now * s.max_step_pct then
    raise exception 'PRICE_STEP_TOO_BIG:%', s.max_step_pct using errcode = 'P0001';
  end if;
  if v_cost is not null and not p_clearing and p_price < v_now and p_price * 100 < v_cost * (100 + s.profit_floor_pct) then
    raise exception 'BELOW_PROFIT_FLOOR:%', ceil(v_cost * (100 + s.profit_floor_pct) / 100.0)::bigint using errcode = 'P0001';
  end if;
  if p_surge and p_price > v_now and s.staples_never_surged and public.product_is_staple(p_product_id) then
    raise exception 'STAPLE_NOT_SURGED' using errcode = 'P0001';
  end if;
end;
$$;

-- When every line of a recommendation is decided, the recommendation is too: edited if a person
-- changed any price, accepted if any was accepted, else rejected.
create or replace function public.price_suggestions_parent_sync(p_rec uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if exists (select 1 from public.price_suggestions where recommendation_id = p_rec and status = 'pending')
     or not exists (select 1 from public.price_suggestions where recommendation_id = p_rec) then
    return;
  end if;
  select case when bool_or(status = 'edited') then 'edited' when bool_or(status = 'accepted') then 'accepted' else 'rejected' end
    into v_status from public.price_suggestions where recommendation_id = p_rec;
  update public.ai_recommendations r
     set status = v_status, decided_by = public.price_change_actor(), decided_at = now(),
         decision_note = case when v_status = 'rejected' and not exists (select 1 from public.price_suggestions where recommendation_id = p_rec and status = 'rejected')
                              then 'Replaced by newer suggestions' else r.decision_note end,
         applied = jsonb_build_object('price_lines', (select jsonb_object_agg(status, n) from (select status, count(*) as n from public.price_suggestions where recommendation_id = p_rec group by status) x)),
         applied_at = now()
   where r.id = p_rec and r.status = 'pending';
end;
$$;

-- Stores one line of a recommendation (null when the store, list or item does not fit, or there is
-- nothing to change). Older pending lines for the same store (or list) and item are replaced.
create or replace function public.price_suggestion_store(p_rec uuid, p_feature text, p_line jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_store uuid;
  v_section text;
  v_product public.products%rowtype;
  v_kind text;
  v_price bigint;
  v_date date;
  v_g jsonb;
  v_id bigint;
  v_surge boolean := coalesce((p_line->>'surge')::boolean, false);
  v_clearing boolean := coalesce((p_line->>'clearing')::boolean, false);
  v_source text := left(nullif(trim(coalesce(p_line->>'source', '')), ''), 200);
  v_url text := nullif(trim(coalesce(p_line->>'source_url', '')), '');
  v_old record;
begin
  v_store := nullif(p_line->>'store_id', '')::uuid;
  v_section := nullif(p_line->>'section', '');
  v_price := round(nullif(p_line->>'price', '')::numeric)::bigint;
  v_date := coalesce(nullif(p_line->>'source_date', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  if (v_store is null) = (v_section is null) or v_price is null or v_price <= 0 or v_source is null
     or v_date > (now() at time zone 'Asia/Kolkata')::date + 1 then
    return null;
  end if;
  if v_url is not null and v_url !~* '^https?://' then
    v_url := null;
  end if;
  select * into v_product from public.products where id = nullif(p_line->>'product_id', '')::uuid;
  if not found or v_product.is_basin then
    return null;
  end if;
  if v_store is not null then
    select kind into v_kind from public.stores where id = v_store;
    if v_kind is null then
      return null;
    end if;
    -- RATION's products anywhere; a shop's own item only at that shop.
    if v_product.owner_store_id is not null and v_product.owner_store_id <> v_store then
      return null;
    end if;
    if v_product.owner_store_id is null and not v_product.is_active
       and not exists (select 1 from public.inventory where store_id = v_store and product_id = v_product.id) then
      return null;
    end if;
  else
    if v_section not in ('dark_store', 'godown')
       or not exists (select 1 from public.default_list_items where section = v_section and slot = 'active' and product_id = v_product.id) then
      return null;
    end if;
  end if;
  v_g := public.price_guard_clamp(v_store, v_section, v_product.id, v_price, v_surge, v_clearing);
  if v_g is null or (v_g->>'price')::bigint = (v_g->>'price_now')::bigint then
    return null;
  end if;
  for v_old in
    select id, recommendation_id from public.price_suggestions
     where status = 'pending' and product_id = v_product.id
       and ((v_store is not null and store_id = v_store) or (v_store is null and section = v_section))
     for update
  loop
    update public.price_suggestions set status = 'superseded', decided_at = now(), decision_note = 'Replaced by a newer suggestion' where id = v_old.id;
    perform public.price_suggestions_parent_sync(v_old.recommendation_id);
  end loop;
  insert into public.price_suggestions (recommendation_id, feature, store_id, section, product_id, price_area, price_now, suggested_price, market_price,
                                        source, source_url, source_date, surge, clearing, reasons, expected, guard_notes, wait_until)
  values (p_rec, p_feature, v_store, v_section, v_product.id, public.price_area_of(v_store), (v_g->>'price_now')::bigint, (v_g->>'price')::bigint, v_price,
          v_source, v_url, v_date, v_surge, v_clearing,
          case when jsonb_typeof(p_line->'reasons') = 'array' then p_line->'reasons' else '[]'::jsonb end,
          case when jsonb_typeof(p_line->'expected') = 'object' then p_line->'expected' end,
          array(select jsonb_array_elements_text(v_g->'notes')), nullif(v_g->>'wait_until', '')::timestamptz)
  returning id into v_id;
  return v_id;
end;
$$;

-- An AI recommendation with price lines (from the AI service, the price review import or the
-- assistant): its lines become price suggestions, and a market-price fetch's rates are kept. Only
-- for admins' requests.
create or replace function public.ai_recommendations_price_lines()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_lines jsonb := coalesce(new.output->'price_lines', new.output->'recommendation'->'price_lines');
  v_line jsonb;
  v_q jsonb;
  v_area text;
  v_stored integer := 0;
begin
  if new.feature not in ('price_review', 'market_prices', 'admin_pricing') or new.status <> 'pending' or not public.is_admin() then
    return null;
  end if;
  if new.feature = 'market_prices' and jsonb_typeof(new.output->'quotes') = 'array' then
    v_area := new.output->>'price_area';
    if exists (select 1 from public.price_areas where code = v_area) then
      for v_q in select * from jsonb_array_elements(new.output->'quotes') loop
        begin
          insert into public.market_prices (price_area, commodity, source, place, price_date, price, min_price, max_price, per, source_url, recommendation_id)
          select v_area, c.key, v_q->>'source', left(v_q->>'place', 120), (v_q->>'date')::date, round((v_q->>'price')::numeric)::bigint,
                 round(nullif(v_q->>'min', '')::numeric)::bigint, round(nullif(v_q->>'max', '')::numeric)::bigint, c.per,
                 case when v_q->>'source_url' ~* '^https?://' then v_q->>'source_url' end, new.id
            from public.market_commodities c where c.key = v_q->>'commodity' and (v_q->>'price')::numeric > 0
          on conflict (price_area, commodity, source, place, price_date) do update
            set price = excluded.price, min_price = excluded.min_price, max_price = excluded.max_price, recommendation_id = excluded.recommendation_id, fetched_at = now();
        exception when others then
          null;  -- a quote that does not read is left out
        end;
      end loop;
    end if;
  end if;
  if jsonb_typeof(v_lines) = 'array' then
    for v_line in select * from jsonb_array_elements(v_lines) limit 20000 loop
      begin
        if public.price_suggestion_store(new.id, new.feature, v_line) is not null then
          v_stored := v_stored + 1;
        end if;
      exception when others then
        null;  -- a line that does not fit is left out
      end;
    end loop;
    update public.ai_recommendations set output = output || jsonb_build_object('price_lines_stored', v_stored) where id = new.id;
  end if;
  return null;
end;
$$;
create trigger ai_recommendations_price_lines after insert on public.ai_recommendations
  for each row when (new.output ? 'price_lines' or new.output->'recommendation' ? 'price_lines' or new.output ? 'quotes')
  execute function public.ai_recommendations_price_lines();

-- ---------------------------------------------------------------------------------------------
-- 8. Export for price review, and Import price recommendations (admins)
-- ---------------------------------------------------------------------------------------------

-- Every store (and each default list, as the default area) and every item it sells, with the
-- price now, MRP, cost and the last 4 weeks' units, sizes together under their product.
create or replace function public.admin_price_review_export()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_default text := (select code from public.price_areas where is_default);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    with sold as (
      select o.store_id, oi.product_id, sum(oi.quantity)::int as units
        from public.orders o join public.order_items oi on oi.order_id = o.id
       where o.created_at >= now() - interval '28 days' and o.status not in ('pending_payment', 'cancelled', 'refunded')
       group by 1, 2
    ), rows as (
      select 'store' as row_type, s.code as target, s.name as target_name, s.kind, s.price_area, a.name as area_name, s.lat, s.lng,
             p.id as product_id, p.item_code, p.name, b.name as brand, p.unit_label, g.name as group_name, g.kind = 'loose' as loose, p.size_sort,
             coalesce(case when p.owner_store_id is not null then p.price end, i.price_override, p.price) as price_now, p.mrp,
             public.price_cost(s.id, null, p.id) as cost, coalesce(sd.units, 0) as sold_28d, p.owner_store_id is not null as own_item, null::int as following
        from public.stores s
        join public.price_areas a on a.code = s.price_area
        join public.inventory i on i.store_id = s.id and (i.listed or i.waiting_for_stock)
        join public.products p on p.id = i.product_id and p.is_active and not p.is_basin
        left join public.brands b on b.id = p.brand_id
        left join public.product_groups g on g.id = p.group_id
        left join sold sd on sd.store_id = s.id and sd.product_id = p.id
      union all
      select 'default_list', 'DEFAULT-' || l.section,
             'Default list: ' || case l.section when 'dark_store' then '10-minute dark stores' else '2-day godowns' end,
             l.section, a.code, a.name, a.lat, a.lng,
             p.id, p.item_code, p.name, b.name, p.unit_label, g.name, g.kind = 'loose', p.size_sort,
             coalesce(l.price_override, p.price), p.mrp, public.price_cost(null, l.section, p.id),
             coalesce((select sum(sd.units) from sold sd join public.stores fs on fs.id = sd.store_id
                        where sd.product_id = p.id and fs.kind = l.section and public.store_follows_list(fs.id)), 0)::int,
             false,
             (select count(*) from public.stores fs where fs.kind = l.section and public.store_follows_list(fs.id))::int
        from public.default_list_items l
        join public.price_areas a on a.code = v_default
        join public.products p on p.id = l.product_id and p.is_active and not p.is_basin
        left join public.brands b on b.id = p.brand_id
        left join public.product_groups g on g.id = p.group_id
       where l.slot = 'active' and l.section in ('dark_store', 'godown') and l.listed
    )
    select jsonb_agg(jsonb_build_object(
             'row_type', row_type, 'target', target, 'target_name', target_name, 'kind', kind, 'price_area', price_area, 'area_name', area_name,
             'lat', lat, 'lng', lng, 'product_id', product_id, 'item_code', item_code, 'product', name, 'brand', brand, 'size', unit_label,
             'group', group_name, 'loose', coalesce(loose, false), 'price_now', price_now, 'mrp', mrp, 'cost', cost, 'sold_28d', sold_28d,
             'own_item', own_item, 'following_stores', following)
           order by row_type desc, target, coalesce(group_name, name), size_sort, name)
      from rows), '[]'::jsonb);
end;
$$;

-- The researched file back: one suggestion per row with a recommended price (paise), its source and
-- date. Rows: {line, target (store code or DEFAULT-dark_store / DEFAULT-godown), product_id,
-- price, source, source_url, source_date, note}. Rows without a price are left out (not researched).
create or replace function public.admin_import_price_recommendations(p_file text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_lines jsonb := '[]';
  v_errors jsonb := '[]';
  v_blank integer := 0;
  v_store uuid;
  v_section text;
  v_target text;
  v_product public.products%rowtype;
  v_price numeric;
  v_date date;
  v_id uuid;
  v_stored integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('price_review') then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    begin
      if nullif(trim(coalesce(v_row->>'price', '')), '') is null then
        v_blank := v_blank + 1;
        continue;
      end if;
      v_target := upper(trim(coalesce(v_row->>'target', '')));
      v_store := null;
      v_section := null;
      if v_target in ('DEFAULT-DARK_STORE', 'DEFAULT-GODOWN') then
        v_section := lower(substr(v_target, 9));
      else
        select id into v_store from public.stores where upper(code) = v_target;
        if v_store is null then
          raise exception 'UNKNOWN_STORE';
        end if;
      end if;
      begin
        select * into v_product from public.products where id = nullif(v_row->>'product_id', '')::uuid;
      exception when invalid_text_representation then
        raise exception 'UNKNOWN_PRODUCT';
      end;
      if not found then
        raise exception 'UNKNOWN_PRODUCT';
      end if;
      if (v_store is not null and not exists (select 1 from public.inventory where store_id = v_store and product_id = v_product.id))
         or (v_section is not null and not exists (select 1 from public.default_list_items where section = v_section and slot = 'active' and product_id = v_product.id)) then
        raise exception 'NOT_SOLD_THERE';
      end if;
      v_price := (v_row->>'price')::numeric;
      if v_price is null or v_price <= 0 then
        raise exception 'BAD_PRICE';
      end if;
      if nullif(trim(coalesce(v_row->>'source', '')), '') is null then
        raise exception 'SOURCE_REQUIRED';
      end if;
      begin
        v_date := (v_row->>'source_date')::date;
      exception when others then
        raise exception 'BAD_DATE';
      end;
      if v_date is null or v_date > (now() at time zone 'Asia/Kolkata')::date + 1 then
        raise exception 'BAD_DATE';
      end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'store_id', v_store, 'section', v_section, 'product_id', v_product.id, 'price', round(v_price),
        'source', left(trim(v_row->>'source'), 200), 'source_url', nullif(trim(coalesce(v_row->>'source_url', '')), ''), 'source_date', v_date,
        'reasons', jsonb_build_array(jsonb_build_object('kind', 'market', 'text',
          'Researched price for the ' || coalesce(public.price_area_of(v_store), 'default') || ' area: ' || left(trim(v_row->>'source'), 200) || ' (' || to_char(v_date, 'DD Mon YYYY') || ')'
          || coalesce('. ' || nullif(left(trim(coalesce(v_row->>'note', '')), 300), ''), '')))));
    exception when others then
      v_errors := v_errors || jsonb_build_object('line', v_row->'line', 'error', split_part(sqlerrm, ':', 1));
    end;
  end loop;
  if jsonb_array_length(v_lines) = 0 then
    return jsonb_build_object('recommendation_id', null, 'rows', jsonb_array_length(v_lines), 'stored', 0, 'unchanged', 0, 'blank', v_blank, 'errors', v_errors);
  end if;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, provider)
  values ('price_review', 'price_suggestions', null, auth.uid(),
          jsonb_build_object('file', left(coalesce(p_file, ''), 200), 'rows', jsonb_array_length(p_rows), 'priced_rows', jsonb_array_length(v_lines)),
          jsonb_build_object('file', left(coalesce(p_file, ''), 200), 'price_lines', v_lines),
          null, 'price review file', 'rules')
  returning id into v_id;
  select count(*) into v_stored from public.price_suggestions where recommendation_id = v_id;
  return jsonb_build_object('recommendation_id', v_id, 'rows', jsonb_array_length(v_lines), 'stored', v_stored,
                            'unchanged', jsonb_array_length(v_lines) - v_stored, 'blank', v_blank, 'errors', v_errors);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. The suggestions on screen, and Accept / Edit / Reject (admins)
-- ---------------------------------------------------------------------------------------------

-- Pending suggestions, grouped: one row when the item, the price area, the current price, the
-- suggested price, the source and its date all match, with the stores (and lists) underneath.
-- p_store_id: that store's only; p_recommendation_id: one recommendation's (the assistant's card).
create or replace function public.admin_price_suggestions(p_store_id uuid default null, p_recommendation_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    with l as (
      select x.*, public.price_now(x.store_id, x.section, x.product_id) as live_now
        from public.price_suggestions x
       where x.status = 'pending'
         and (p_store_id is null or x.store_id = p_store_id)
         and (p_recommendation_id is null or x.recommendation_id = p_recommendation_id)
    ), g as (
      select l.product_id, l.price_area, l.live_now, l.suggested_price, l.source, l.source_date,
             min(l.id) as first_id, array_agg(l.id order by l.id) as ids,
             jsonb_agg(jsonb_build_object(
               'id', l.id, 'store_id', l.store_id, 'section', l.section,
               'code', coalesce(s.code, 'DEFAULT-' || l.section),
               'name', coalesce(s.name, 'Default list: ' || case l.section when 'dark_store' then '10-minute dark stores' else '2-day godowns' end),
               'kind', coalesce(s.kind, l.section),
               'follows_list', case when l.store_id is not null then public.store_follows_list(l.store_id) end,
               'following_stores', case when l.section is not null then (select count(*) from public.stores fs where fs.kind = l.section and public.store_follows_list(fs.id)) end,
               'feature', l.feature, 'recommendation_id', l.recommendation_id, 'wait_until', l.wait_until, 'created_at', l.created_at)
               order by l.section is null, s.code) as targets,
             bool_or(l.surge) as surge, bool_or(l.clearing) as clearing
        from l left join public.stores s on s.id = l.store_id
       group by l.product_id, l.price_area, l.live_now, l.suggested_price, l.source, l.source_date
    )
    select jsonb_agg(jsonb_build_object(
             'key', g.first_id, 'ids', to_jsonb(g.ids), 'product_id', g.product_id, 'name', p.name, 'unit_label', p.unit_label,
             'item_code', p.item_code, 'group_id', p.group_id, 'group_name', pg.name, 'loose', pg.kind = 'loose', 'size_sort', p.size_sort,
             'branded', p.brand_id is not null, 'mrp', p.mrp, 'price_area', g.price_area, 'area_name', a.name,
             'price_now', g.live_now, 'suggested_price', g.suggested_price,
             'change_pct', round((g.suggested_price - g.live_now) * 100.0 / nullif(g.live_now, 0), 1),
             'market_price', f.market_price, 'source', g.source, 'source_url', f.source_url, 'source_date', g.source_date,
             'feature', f.feature, 'reasons', f.reasons, 'expected', f.expected, 'guard_notes', to_jsonb(f.guard_notes),
             'surge', g.surge, 'clearing', g.clearing, 'targets', g.targets)
           order by coalesce(pg.name, p.name), p.size_sort, p.name, g.price_area, g.first_id)
      from g
      join public.price_suggestions f on f.id = g.first_id
      join public.products p on p.id = g.product_id
      left join public.product_groups pg on pg.id = p.group_id
      left join public.price_areas a on a.code = g.price_area), '[]'::jsonb);
end;
$$;

-- The latest pending suggestion for an item at a store (beside the price field), else one for the
-- same item in the store's price area (another store, or the default list): for_this_store false.
create or replace function public.admin_price_suggestion_for(p_store_id uuid, p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_area text := public.price_area_of(p_store_id);
  x public.price_suggestions%rowtype;
  v_mine boolean := true;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into x from public.price_suggestions
   where status = 'pending' and store_id = p_store_id and product_id = p_product_id order by created_at desc, id desc limit 1;
  if not found then
    v_mine := false;
    select * into x from public.price_suggestions
     where status = 'pending' and product_id = p_product_id and price_area = v_area order by created_at desc, id desc limit 1;
    if not found then
      return null;
    end if;
  end if;
  return jsonb_build_object('id', x.id, 'for_this_store', v_mine, 'store_id', x.store_id, 'section', x.section,
                            'suggested_price', x.suggested_price, 'market_price', x.market_price, 'price_now', public.price_now(p_store_id, null, p_product_id),
                            'source', x.source, 'source_url', x.source_url, 'source_date', x.source_date, 'feature', x.feature,
                            'reasons', x.reasons, 'guard_notes', to_jsonb(x.guard_notes), 'price_area', x.price_area, 'wait_until', x.wait_until);
end;
$$;

-- Sets a price through the function a person uses for it, as the person (logged under them).
create or replace function public.price_apply(p_store_id uuid, p_section text, p_product_id uuid, p_price bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_list bigint;
  v_override bigint := p_price;
  v_res jsonb;
begin
  select * into v_product from public.products where id = p_product_id;
  if p_store_id is null then
    v_override := case when p_price = v_product.price then null else p_price end;
    v_res := public.admin_update_default_list(p_section, 'active', array[p_product_id], 'price', v_override);
    if (v_res->>'changed')::int = 0 and public.price_now(null, p_section, p_product_id) <> p_price then
      raise exception 'NOT_ON_LIST' using errcode = 'P0001';
    end if;
    return jsonb_build_object('via', 'admin_update_default_list', 'section', p_section, 'price', p_price);
  end if;
  if v_product.owner_store_id is not null then
    -- The shop's own item: its own price, through Inventory's Edit item.
    perform public.partner_update_item(v_product.id, v_product.name, v_product.unit_label, v_product.mrp, p_price, v_product.tax_rate,
                                       v_product.description, v_product.is_active);
    return jsonb_build_object('via', 'partner_update_item', 'store_id', p_store_id, 'price', p_price);
  end if;
  select * into v_inv from public.inventory where store_id = p_store_id and product_id = p_product_id;
  -- A store following its list keeps following when the price is the list's.
  if public.store_follows_list(p_store_id) then
    select price_override into v_list from public.active_default_list((select kind from public.stores where id = p_store_id)) where product_id = p_product_id;
    if p_price = coalesce(v_list, v_product.price) then
      v_override := v_list;
    end if;
  end if;
  perform public.partner_set_listing(p_store_id, p_product_id, coalesce(v_inv.quantity, 0), v_override, coalesce(v_inv.listed, true));
  return jsonb_build_object('via', 'partner_set_listing', 'store_id', p_store_id, 'price', p_price, 'added', v_inv.store_id is null);
end;
$$;

-- Accept (the suggested price, or p_price: edited) or reject one suggestion. With p_store_id, an
-- admin takes a suggestion made for another store (or the default list) in the same price area for
-- this store: a line for this store is recorded and decided, and the other stays as it is.
create or replace function public.admin_decide_price_suggestion(p_id bigint, p_decision text, p_price bigint default null, p_note text default null, p_store_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x public.price_suggestions%rowtype;
  v_price bigint;
  v_status text;
  v_applied jsonb;
  v_prev text := coalesce(current_setting('ration.price_suggestion', true), '');
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_decision not in ('accept', 'reject') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into x from public.price_suggestions where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if x.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_store_id is not null and x.store_id is distinct from p_store_id then
    if x.price_area <> public.price_area_of(p_store_id) then
      raise exception 'OTHER_PRICE_AREA' using errcode = 'P0001';
    end if;
    insert into public.price_suggestions (recommendation_id, feature, store_id, section, product_id, price_area, price_now, suggested_price, market_price,
                                          source, source_url, source_date, surge, clearing, reasons, expected, guard_notes)
    values (x.recommendation_id, x.feature, p_store_id, null, x.product_id, x.price_area, public.price_now(p_store_id, null, x.product_id), x.suggested_price,
            x.market_price, x.source, x.source_url, x.source_date, x.surge, x.clearing, x.reasons, x.expected, x.guard_notes)
    returning * into x;
  end if;

  if p_decision = 'reject' then
    update public.price_suggestions set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = x.id;
    perform public.price_suggestions_parent_sync(x.recommendation_id);
    return jsonb_build_object('id', x.id, 'status', 'rejected');
  end if;

  v_price := coalesce(p_price, x.suggested_price);
  v_status := case when p_price is not null and p_price <> x.suggested_price then 'edited' else 'accepted' end;
  perform public.price_guard_check(x.store_id, x.section, x.product_id, v_price, x.surge, x.clearing);
  perform set_config('ration.price_suggestion', x.id::text, true);
  if public.price_now(x.store_id, x.section, x.product_id) = v_price
     and (x.store_id is null or exists (select 1 from public.inventory where store_id = x.store_id and product_id = x.product_id)) then
    v_applied := jsonb_build_object('via', 'unchanged', 'price', v_price);
  else
    v_applied := public.price_apply(x.store_id, x.section, x.product_id, v_price);
  end if;
  perform set_config('ration.price_suggestion', v_prev, true);
  update public.price_suggestions
     set status = v_status, decided_price = v_price, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), ''), applied = v_applied
   where id = x.id;
  perform public.price_suggestions_parent_sync(x.recommendation_id);

  -- A default list's price: the stores following it took it (0069); their pending suggestions that
  -- now match are taken with the list. Customised stores see the change to review.
  if x.section is not null then
    for r in
      update public.price_suggestions ps
         set status = 'accepted', decided_price = v_price, decided_by = auth.uid(), decided_at = now(),
             decision_note = 'Taken with the default list', applied = jsonb_build_object('via', 'default_list', 'line', x.id, 'price', v_price)
       where ps.status = 'pending' and ps.product_id = x.product_id and ps.store_id is not null
         and exists (select 1 from public.stores s where s.id = ps.store_id and s.kind = x.section)
         and public.store_follows_list(ps.store_id) and ps.suggested_price = v_price
         and public.price_now(ps.store_id, null, ps.product_id) = v_price
      returning ps.recommendation_id
    loop
      perform public.price_suggestions_parent_sync(r.recommendation_id);
    end loop;
  end if;
  return jsonb_build_object('id', x.id, 'status', v_status, 'price', v_price, 'applied', v_applied);
end;
$$;

-- "Accept for all" (or Edit / Reject) on a grouped row: each store and list on its own, default
-- lists first so following stores take the price with their list. Returns what was done and what was
-- refused (e.g. one store changed this price this week).
create or replace function public.admin_decide_price_group(p_ids bigint[], p_decision text, p_price bigint default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_done jsonb := '[]';
  v_errors jsonb := '[]';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 or p_decision not in ('accept', 'reject') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for r in select id, status from public.price_suggestions where id = any (p_ids) order by section is null, id loop
    if (select status from public.price_suggestions where id = r.id) <> 'pending' then
      -- already taken with its default list a moment ago
      v_done := v_done || jsonb_build_object('id', r.id, 'status', (select status from public.price_suggestions where id = r.id));
      continue;
    end if;
    begin
      v_done := v_done || public.admin_decide_price_suggestion(r.id, p_decision, p_price, p_note);
    exception when others then
      v_errors := v_errors || jsonb_build_object('id', r.id, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'errors', v_errors);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Settings and price areas (admins)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_pricing_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'pricing', (select to_jsonb(s) - 'id' from public.pricing_settings s),
    'staffing', (select to_jsonb(s) - 'id' from public.staffing_settings s),
    'areas', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('stores', (select count(*) from public.stores s where s.price_area = a.code)) order by a.is_default desc, a.name)
                         from public.price_areas a), '[]'::jsonb));
end;
$$;

create or replace function public.admin_set_pricing_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.pricing_settings set
      max_step_pct = coalesce((p_patch->>'max_step_pct')::numeric, max_step_pct),
      min_days_between = coalesce((p_patch->>'min_days_between')::int, min_days_between),
      profit_floor_pct = coalesce((p_patch->>'profit_floor_pct')::numeric, profit_floor_pct),
      clearing_days = coalesce((p_patch->>'clearing_days')::int, clearing_days),
      staples_never_surged = coalesce((p_patch->>'staples_never_surged')::boolean, staples_never_surged),
      updated_at = now(), updated_by = auth.uid();
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
end;
$$;

create or replace function public.admin_set_staffing_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.staffing_settings set
      min_orders = coalesce((p_patch->>'min_orders')::int, min_orders),
      weeks = coalesce((p_patch->>'weeks')::int, weeks),
      packer_orders_per_hour = coalesce((p_patch->>'packer_orders_per_hour')::numeric, packer_orders_per_hour),
      rider_orders_per_hour = coalesce((p_patch->>'rider_orders_per_hour')::numeric, rider_orders_per_hour),
      updated_at = now(), updated_by = auth.uid();
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
end;
$$;

-- Adds or changes a price area; stores placed by their map location follow a moved circle at once.
create or replace function public.admin_save_price_area(p_code text, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    if exists (select 1 from public.price_areas where code = v_code) then
      update public.price_areas set
        name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
        state = coalesce(nullif(trim(p_patch->>'state'), ''), state),
        dca_centre = case when p_patch ? 'dca_centre' then nullif(trim(p_patch->>'dca_centre'), '') else dca_centre end,
        mandi_district = case when p_patch ? 'mandi_district' then nullif(trim(p_patch->>'mandi_district'), '') else mandi_district end,
        lat = coalesce((p_patch->>'lat')::double precision, lat),
        lng = coalesce((p_patch->>'lng')::double precision, lng),
        radius_km = coalesce((p_patch->>'radius_km')::int, radius_km),
        updated_at = now(), updated_by = auth.uid()
       where code = v_code;
    else
      insert into public.price_areas (code, name, state, dca_centre, mandi_district, lat, lng, radius_km, updated_by)
      values (v_code, trim(p_patch->>'name'), trim(p_patch->>'state'), nullif(trim(p_patch->>'dca_centre'), ''), nullif(trim(p_patch->>'mandi_district'), ''),
              (p_patch->>'lat')::double precision, (p_patch->>'lng')::double precision, coalesce((p_patch->>'radius_km')::int, 60), auth.uid());
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  perform public.price_areas_refresh_stores();
end;
$$;

-- An admin's choice of a store's price area (null: from its map location again).
create or replace function public.admin_set_store_price_area(p_store_id uuid, p_code text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_code is not null and not exists (select 1 from public.price_areas where code = p_code) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.stores set price_area = coalesce(p_code, price_area), price_area_set_by = case when p_code is null then null else auth.uid() end
   where id = p_store_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return (select price_area from public.stores where id = p_store_id);
end;
$$;

-- A store's price area and how it was set (Inventory > Prices).
create or replace function public.admin_store_price_area(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('store_id', s.id, 'price_area', s.price_area, 'area_name', a.name, 'state', a.state,
                                    'set_by_admin', s.price_area_set_by is not null, 'set_by', pr.full_name,
                                    'from_map', public.price_area_for(s.lat, s.lng), 'lat', s.lat, 'lng', s.lng)
            from public.stores s join public.price_areas a on a.code = s.price_area left join public.profiles pr on pr.id = s.price_area_set_by
           where s.id = p_store_id);
end;
$$;

-- The latest government rates kept for an area (Inventory > Market prices).
create or replace function public.admin_market_prices(p_area text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('commodity', m.commodity, 'label', c.label, 'source', m.source, 'place', m.place, 'price_date', m.price_date,
                                        'price', m.price, 'min_price', m.min_price, 'max_price', m.max_price, 'per', m.per, 'source_url', m.source_url,
                                        'fetched_at', m.fetched_at) order by c.label, m.source, m.place)
      from (select distinct on (commodity, source, place) * from public.market_prices
             where price_area = p_area and price_date >= current_date - 30 order by commodity, source, place, price_date desc) m
      join public.market_commodities c on c.key = m.commodity), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. What the AI service may read (as the asking admin; read-only)
-- ---------------------------------------------------------------------------------------------

-- For the Market prices button: the store's area and the sources' names for it, the commodities,
-- the store's unbranded and loose items with their size, price, MRP and cost, and the guard limits.
create or replace function public.ai_market_price_context(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
begin
  perform public.ai_admin_require_admin();
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'store', jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name, 'kind', v_store.kind),
    'area', (select jsonb_build_object('code', a.code, 'name', a.name, 'state', a.state, 'dca_centre', a.dca_centre, 'mandi_district', a.mandi_district)
               from public.price_areas a where a.code = v_store.price_area),
    'commodities', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'per', c.per, 'dca_names', to_jsonb(c.dca_names),
                                                                 'mandi_names', to_jsonb(c.mandi_names), 'words', to_jsonb(c.words), 'exclude_words', to_jsonb(c.exclude_words)) order by c.key)
                               from public.market_commodities c where c.active), '[]'::jsonb),
    'guard', (select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' from public.pricing_settings s),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'group_name', g.name, 'loose', g.kind = 'loose',
               'size_amount', coalesce(p.size_amount, (select round(u.amount)::int from public.unit_amount(p.unit_label) u)),
               'size_unit', coalesce(p.size_unit, (select case u.base when 'pc' then 'piece' else u.base end from public.unit_amount(p.unit_label) u)),
               'price', coalesce(case when p.owner_store_id is not null then p.price end, i.price_override, p.price), 'mrp', p.mrp,
               'cost', public.price_cost(v_store.id, null, p.id)) order by coalesce(g.name, p.name), p.size_sort)
        from public.inventory i
        join public.products p on p.id = i.product_id and p.is_active and not p.is_basin
        left join public.product_groups g on g.id = p.group_id
       where i.store_id = v_store.id and (i.listed or i.waiting_for_stock)
         -- Branded selling prices come only through the price review, never from these rates.
         and (p.brand_id is null or g.kind = 'loose')), '[]'::jsonb));
end;
$$;

-- For the assistant's price suggestions: per item at a RATION location, the context the rules weigh.
create or replace function public.ai_admin_price_context(p_store_id uuid, p_query text default null, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
  v_store public.stores%rowtype;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  s public.pricing_settings%rowtype;
begin
  perform public.ai_admin_require_admin();
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  select * into s from public.pricing_settings;
  return jsonb_build_object(
    'store', jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name, 'kind', v_store.kind, 'price_area', v_store.price_area,
                                'follows_list', public.store_follows_list(v_store.id)),
    'guard', to_jsonb(s) - 'id' - 'updated_by' - 'updated_at',
    'today', v_today,
    'items', coalesce((
      with base as (
        select p.id, p.name, p.unit_label, p.item_code, p.mrp, p.price as ration_price, p.category_id, p.brand_id, p.group_id, p.size_sort,
               coalesce(p.size_amount, (select round(u.amount)::int from public.unit_amount(p.unit_label) u)) as size_amount,
               coalesce(p.size_unit, (select case u.base when 'pc' then 'piece' else u.base end from public.unit_amount(p.unit_label) u)) as size_unit,
               coalesce(i.price_override, p.price) as price, i.price_override is not null as own_price, i.quantity - i.reserved as available
          from public.inventory i
          join public.products p on p.id = i.product_id and p.is_active and not p.is_basin and p.owner_store_id is null
         where i.store_id = v_store.id and i.listed
           and (v_q = '' or lower(coalesce(p.item_code, '')) = v_q or p.name ilike '%' || v_q || '%')
      ), sold as (
        select oi.product_id,
               sum(oi.quantity) filter (where o.created_at >= now() - interval '7 days')::numeric as sold_7d,
               sum(oi.quantity)::numeric as sold_28d
          from public.orders o join public.order_items oi on oi.order_id = o.id
         where o.store_id = v_store.id and o.created_at >= now() - interval '28 days' and o.status not in ('pending_payment', 'cancelled', 'refunded')
         group by oi.product_id
      ), sens as (
        select distinct on (x.product_id) x.product_id, x.elasticity, x.confidence, x.changed_on
          from public.report_price_sensitivity_core(v_store.id, null, 180) x
         where x.elasticity is not null order by x.product_id, x.changed_on desc
      ), per_unit as (
        select b.id, b.category_id, b.size_unit,
               case when b.size_amount > 0 then b.price * (case when b.size_unit in ('g', 'ml') then 1000.0 else 1.0 end) / b.size_amount end as per_unit
          from base b
      ), rows as (
        select b.*, sd.sold_7d, sd.sold_28d, sn.elasticity, sn.confidence as elasticity_confidence,
               public.price_cost(v_store.id, null, b.id) as unit_cost,
               (select round(avg(m.unit_cost * coalesce(ls.mult, 1))) from public.stock_movements m
                  left join lateral (select l.amount as mult from public.loose_size_of(b.id) l where l.basin_product_id = m.product_id) ls on true
                 where m.store_id = v_store.id and m.kind = 'intake' and m.unit_cost is not null
                   and (m.product_id = b.id or m.product_id = (select l.basin_product_id from public.loose_size_of(b.id) l))
                   and m.created_at >= now() - interval '28 days') as cost_recent,
               (select round(avg(m.unit_cost * coalesce(ls.mult, 1))) from public.stock_movements m
                  left join lateral (select l.amount as mult from public.loose_size_of(b.id) l where l.basin_product_id = m.product_id) ls on true
                 where m.store_id = v_store.id and m.kind = 'intake' and m.unit_cost is not null
                   and (m.product_id = b.id or m.product_id = (select l.basin_product_id from public.loose_size_of(b.id) l))
                   and m.created_at >= now() - interval '90 days' and m.created_at < now() - interval '28 days') as cost_before,
               (select sum(fd.units) from public.demand_forecast_days fd
                 where fd.store_id = v_store.id and fd.product_id = b.id and fd.day between v_today - 7 and v_today - 1) as forecast_past_7d,
               (select f.next_7 from public.demand_forecasts f where f.store_id = v_store.id and f.product_id = b.id) as forecast_next_7d,
               (select f.wanted_while_out from public.demand_forecasts f where f.store_id = v_store.id and f.product_id = b.id) as wanted_while_out,
               (select round(sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, now() - interval '28 days'))) / 3600.0)::numeric, 1)
                  from public.stock_outages o where o.store_id = v_store.id and o.product_id = b.id and coalesce(o.ended_at, now()) > now() - interval '28 days') as hours_out_28d,
               (select coalesce(sum(sb.quantity_left), 0) from public.stock_batches sb
                 where sb.store_id = v_store.id and sb.product_id = b.id and sb.status = 'active' and sb.quantity_left > 0
                   and sb.expiry_date is not null and sb.expiry_date <= v_today + s.clearing_days) as expiring_qty,
               (select min(sb.expiry_date) - v_today from public.stock_batches sb
                 where sb.store_id = v_store.id and sb.product_id = b.id and sb.status = 'active' and sb.quantity_left > 0
                   and sb.expiry_date is not null and sb.expiry_date <= v_today + s.clearing_days) as expiring_days,
               public.product_is_staple(b.id) as staple,
               (select pu.per_unit from per_unit pu where pu.id = b.id) as per_unit,
               (select percentile_cont(0.5) within group (order by pu.per_unit) from per_unit pu
                 where pu.category_id = b.category_id and pu.size_unit = b.size_unit and pu.id <> b.id and pu.per_unit is not null) as similar_per_unit,
               (select count(*) from per_unit pu where pu.category_id = b.category_id and pu.size_unit = b.size_unit and pu.id <> b.id and pu.per_unit is not null) as similar_items,
               (select jsonb_build_object('price', ms.market_price, 'source', ms.source, 'source_date', ms.source_date)
                  from public.price_suggestions ms where ms.store_id = v_store.id and ms.product_id = b.id and ms.feature = 'market_prices'
                   and ms.source_date >= v_today - 14 and ms.market_price is not null order by ms.created_at desc limit 1) as market,
               public.price_last_change(v_store.id, null, b.id) as last_change_at,
               (select g.name from public.product_groups g where g.id = b.group_id) as group_name
          from base b left join sold sd on sd.product_id = b.id left join sens sn on sn.product_id = b.id
      )
      select jsonb_agg(jsonb_build_object(
               'product_id', r.id, 'name', r.name, 'unit_label', r.unit_label, 'item_code', r.item_code, 'group_name', r.group_name,
               'branded', r.brand_id is not null, 'mrp', r.mrp, 'ration_price', r.ration_price, 'price', r.price, 'own_price', r.own_price,
               'unit_cost', r.unit_cost, 'cost_recent', r.cost_recent, 'cost_before', r.cost_before, 'available', r.available,
               'sold_7d', coalesce(r.sold_7d, 0), 'sold_28d', coalesce(r.sold_28d, 0),
               'forecast_past_7d', round(r.forecast_past_7d, 1), 'forecast_next_7d', round(r.forecast_next_7d, 1),
               'wanted_while_out', coalesce(r.wanted_while_out, 0), 'hours_out_28d', coalesce(r.hours_out_28d, 0),
               'expiring_qty', r.expiring_qty, 'expiring_days', r.expiring_days, 'staple', r.staple,
               'elasticity', round(r.elasticity, 2), 'elasticity_confidence', r.elasticity_confidence,
               'per_unit', round(r.per_unit::numeric), 'similar_per_unit', round(r.similar_per_unit::numeric), 'similar_items', r.similar_items,
               'size_unit', r.size_unit, 'market', r.market, 'last_change_at', r.last_change_at)
             order by coalesce(r.sold_28d, 0) desc, r.name)
        from (select * from rows order by coalesce(sold_28d, 0) desc, name limit greatest(1, least(coalesce(p_limit, 40), 200))) r), '[]'::jsonb));
end;
$$;

-- Orders an hour per packer and per rider at a store: learned from real pick and delivery times
-- (order_events) once enough orders are measured, else the fixed numbers (staffing_settings). A pick
-- runs from packing to ready; a delivery from picked up (or out for delivery) to delivered, and the
-- rider rides back, so a rider's order takes twice that.
create or replace function public.ai_admin_staffing_rates(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  st public.staffing_settings%rowtype;
  v_ids uuid[] := public.ai_admin_scope(p_store_id);
  v_orders integer;
  v_pick numeric;
  v_drive numeric;
  v_learned boolean;
begin
  select * into st from public.staffing_settings;
  with o as (
    select o.id,
           (select min(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'packing') as pack_from,
           (select min(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'ready') as pack_to,
           (select min(e.created_at) from public.order_events e where e.order_id = o.id and e.status in ('picked_up', 'out_for_delivery')) as ride_from,
           (select min(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'delivered') as ride_to
      from public.orders o
     where o.store_id = any (v_ids) and o.store_id = p_store_id and o.status = 'delivered'
       and o.created_at >= now() - make_interval(days => st.weeks * 7)
  ), m as (
    select extract(epoch from (pack_to - pack_from)) / 60.0 as pick_min, extract(epoch from (ride_to - ride_from)) / 60.0 as ride_min
      from o where pack_to > pack_from and ride_to > ride_from
       and pack_to - pack_from < interval '3 hours' and ride_to - ride_from < interval '4 hours'
  )
  select count(*), percentile_cont(0.5) within group (order by pick_min), percentile_cont(0.5) within group (order by ride_min)
    into v_orders, v_pick, v_drive from m;
  v_learned := v_orders >= st.min_orders and v_pick > 0 and v_drive > 0;
  return jsonb_build_object(
    'store_id', p_store_id, 'orders_measured', v_orders, 'needed', st.min_orders, 'weeks', st.weeks, 'learned', v_learned,
    'pick_minutes', round(v_pick, 1), 'delivery_minutes', round(v_drive, 1),
    'packer', case when v_learned then least(120, greatest(1, round(60 / v_pick, 1))) else st.packer_orders_per_hour end,
    'rider', case when v_learned then least(60, greatest(0.5, round(60 / (2 * v_drive), 1))) else st.rider_orders_per_hour end,
    'fixed_packer', st.packer_orders_per_hour, 'fixed_rider', st.rider_orders_per_hour);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. Grants
-- ---------------------------------------------------------------------------------------------
-- Inside helpers and triggers: nobody calls them directly.
revoke execute on function public.km_between(double precision, double precision, double precision, double precision),
  public.price_area_for(double precision, double precision), public.stores_price_area(), public.price_areas_refresh_stores(),
  public.price_change_actor(), public.price_changes_inventory(), public.price_changes_default_list(), public.price_changes_products(),
  public.price_now(uuid, text, uuid), public.price_cost(uuid, text, uuid), public.product_is_staple(uuid), public.price_last_change(uuid, text, uuid),
  public.price_area_of(uuid), public.price_guard_clamp(uuid, text, uuid, bigint, boolean, boolean), public.price_guard_check(uuid, text, uuid, bigint, boolean, boolean),
  public.price_suggestions_parent_sync(uuid), public.price_suggestion_store(uuid, text, jsonb), public.ai_recommendations_price_lines(),
  public.price_apply(uuid, text, uuid, bigint)
  from public, anon, authenticated, service_role;
-- Admins (each checks the role itself).
revoke execute on function public.admin_price_review_export(), public.admin_import_price_recommendations(text, jsonb),
  public.admin_price_suggestions(uuid, uuid), public.admin_price_suggestion_for(uuid, uuid),
  public.admin_decide_price_suggestion(bigint, text, bigint, text, uuid), public.admin_decide_price_group(bigint[], text, bigint, text),
  public.admin_pricing_settings(), public.admin_set_pricing_settings(jsonb), public.admin_set_staffing_settings(jsonb),
  public.admin_save_price_area(text, jsonb), public.admin_set_store_price_area(uuid, text), public.admin_store_price_area(uuid),
  public.admin_market_prices(text)
  from public, anon;
grant execute on function public.admin_price_review_export(), public.admin_import_price_recommendations(text, jsonb),
  public.admin_price_suggestions(uuid, uuid), public.admin_price_suggestion_for(uuid, uuid),
  public.admin_decide_price_suggestion(bigint, text, bigint, text, uuid), public.admin_decide_price_group(bigint[], text, bigint, text),
  public.admin_pricing_settings(), public.admin_set_pricing_settings(jsonb), public.admin_set_staffing_settings(jsonb),
  public.admin_save_price_area(text, jsonb), public.admin_set_store_price_area(uuid, text), public.admin_store_price_area(uuid),
  public.admin_market_prices(text)
  to authenticated, service_role;
-- The AI role: three read-only functions (people cannot run them directly).
revoke execute on function public.ai_market_price_context(uuid), public.ai_admin_price_context(uuid, text, integer), public.ai_admin_staffing_rates(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ai_market_price_context(uuid), public.ai_admin_price_context(uuid, text, integer), public.ai_admin_staffing_rates(uuid)
  to ai_service;
