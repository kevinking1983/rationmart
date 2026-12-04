-- 0154: the Business Home and the starting profiles per type of business (build "b2bhome", pause of 3 Dec 2026;
-- docs/TODO.md "B2B: built to the highest level for launch" (the intelligent B2B part), "B2B check of 3 Dec 2026"
-- (common features 2 and 3) and "The intelligent Home"; boards WhatChanged-B2B, B2B-Home(Dark), WebB2B-Home(Dark),
-- approved as drawn).
--
-- 1. Starting profiles per type of business (b2b_type_profiles, one per type of the business form's nine): what an
--    average business of that type buys and how often (each item: what it is, the words that find it on a shop's
--    shelves, how much at a time and every how many days), and its Home words (the hero, the tiles, the chips, the
--    search hints, the rows' titles). Drafted with this build from the catalogue and common sense; every one is an
--    ESTIMATE (the Console says so) that admins edit in Console > Settings > Business Home (Console 1 = Console 2).
--    The Business Home's own words (bulk packs' line, the festival words) are in b2b_home_settings, on the same page.
-- 2. Its own patterns take over once it orders (fixed rules, no AI; core.b2b_learn, kept in b2b_item_patterns and
--    b2b_business_patterns, learnt with the reminders every night and hourly after a Business delivery, and at the
--    first open after a delivery):
--      * how long each item lasts from purchase: the reminders' rule (0143) on the business's own delivered Business
--        orders: from notify_settings.min_buys buys the usual gap is the median of the newest six gaps per amount
--        bought (pack size counted), the item due that long after the last buy; before that, the type's estimate
--        for the item (its every_days, scaled by how much was bought against the estimate's amount) when the
--        profile names it ("estimate"), else still learning;
--      * the weekly pattern: the days of the week holding at least a quarter of its orders (3 orders or more);
--      * the monthly pattern: 40% or more of its spend in the first five days of the month (3 orders or more).
--    Before its first delivered Business order a business's Home comes from its type's profile; from then on from
--    its own buying (the profile only breaks ties). The words never show either: only which items appear.
-- 3. The Business Home in the household Home's two-package format (0148):
--      * the shop's package (home_store on a B2B shop; only for those who may see the shop, 0099): the categories,
--        "Fresh in today." (what came in at the shop today, else "Fresh on the shelves today."), bulk packs, popular
--        this week (at the shop, and per type of business where two or more businesses of that type ordered it),
--        new on the shelves, good value, brands, the coming festival's words, the Business section's banners, the
--        shop's minimum order. Built as nobody (nothing personal), at most once a minute after a change;
--      * the business's package (home_business, login required): its type's words, its standing order card, the
--        day's arrangement (category groups and tiles, the rows, the items in the shop's rows, made once a day and
--        again after a delivery) and its own rows read live: "Kitchen basics, a tap away." (its Buy again from
--        Business orders only; before any, its type's staples at this shop) and "In one tap" (the items due before
--        its next usual order day; before any order, the type's weekly staples).
-- 4. Buy again for Business stays apart from household buying (0151's b2b_buy_again; the household Home keeps
--    customer_buy_again, household orders only).
-- 5. Reminders (the notifier, 0143) learn from Business orders (core.b2b_learn in run_notifier) and reach Business
--    buyers with business phrases: notify_topics.audience ('household' or 'business'); three Business topics (new
--    stock at the shop, the winter season, festival orders) with sentences checked against design guide section 8.
--    A business gets a message only while an item of its own is due (its own learnt buys, never an estimate), from
--    its shop's new stock, the season or a coming festival, with the household rules (one message per occasion,
--    the least time between two, the shop's hours). The sender stays Off until the owner's lawyer check, as today.
--
-- Nothing here is AI: every choice is a fixed rule the team can see and change in the Console. Nothing here changes
-- money, stock, orders, prices, accounts or people: prices are read, never set; "In one tap" only fills the cart the
-- business then checks out itself.
--
-- New: b2b_home_settings, b2b_type_profiles, b2b_item_patterns, b2b_business_patterns; core.b2b_home_settings,
-- core.b2b_profile_problems, core.b2b_profile_match, core.b2b_item_save, core.b2b_learn, core.b2b_refresh_status,
-- core.home_b2b_store_body, core.home_b2b_row_kinds, core.home_b2b_arrange, core.home_b2b_standing,
-- core.notify_b2b_audience; public.home_business, public.admin_b2b_home, public.admin_set_b2b_profile,
-- public.admin_set_b2b_home_settings, public.admin_notifier_topic_audience. Rows added to notify_topics and
-- notify_phrases (the Business topics). Arrangements are kept in home_personal_packages (0148) under the source
-- "b2b:<shop>" (cleared with it: a day old, the shopping history cleared, Rebuild now).
-- Altered: notify_topics (audience). New triggers: log_setting_change on b2b_home_settings and b2b_type_profiles,
-- home_b2b_settings_changed on b2b_home_settings (marks the packages).
-- Replaced (latest definitions in brackets): core.home_store_body (0148; a B2B shop's package is the Business
-- Home's), core.notify_plan (0146; household topics to households, Business topics to businesses from their own
-- learnt items), public.run_notifier (0146; learns Business orders too).

-- ---------------------------------------------------------------------------------------------
-- 1. The Business Home's own words and numbers (Console > Settings > Business Home)
-- ---------------------------------------------------------------------------------------------
create table public.b2b_home_settings (
  id boolean primary key default true check (id),
  -- Bulk packs: the biggest pack of each item at the shop, at least this many grams (millilitres count as grams).
  bulk_min_g integer not null default 2000 check (bulk_min_g between 500 and 100000),
  bulk_line text not null default 'Sacks, tins and cases, with the price per kg' check (char_length(bulk_line) between 2 and 80),
  -- Popular this week: an item ordered by at least this many Business orders at the shop this week, more than in
  -- an ordinary week; per type of business only when two or more businesses of that type ordered it.
  popular_min_orders integer not null default 3 check (popular_min_orders between 1 and 100),
  -- A festival within home_row_settings.festival_week_days: the hero and the banner for every type.
  festival_title text not null default '{festival} orders ahead?' check (char_length(festival_title) between 2 and 80),
  festival_line text not null default '{items} are in.' check (char_length(festival_line) between 2 and 120),
  festival_banner text not null default '{items} for festival orders.' check (char_length(festival_banner) between 2 and 120),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.b2b_home_settings (id) values (true) on conflict do nothing;
alter table public.b2b_home_settings enable row level security;  -- through the functions below
revoke all on table public.b2b_home_settings from public, anon, authenticated;
grant select on table public.b2b_home_settings to service_role;
create trigger log_setting_change after update on public.b2b_home_settings
  for each row execute function core.log_setting_change('b2b_home');
comment on table public.b2b_home_settings is 'The Business Home (0154): bulk packs, popular this week and the festival words. Fixed rules the team sets, not AI.';

create or replace function core.b2b_home_settings()
returns public.b2b_home_settings language sql stable security definer set search_path = public as $$
  select s from public.b2b_home_settings s where s.id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The starting profiles per type of business (estimates; admins edit them)
-- ---------------------------------------------------------------------------------------------
create table public.b2b_type_profiles (
  business_type text primary key check (business_type in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other')),
  label text not null check (char_length(label) between 2 and 60),
  -- "kitchens", "bakeries", "shops": "Popular with Kondapur kitchens this week."
  noun text not null check (char_length(noun) between 2 and 30),
  -- The hero (festival weeks come first in every type): the title, a line, four tiles [{label, link, image}]
  -- (image: the category whose picture the tile shows, by its short name), the button.
  hero_title text not null check (char_length(hero_title) between 2 and 80),
  hero_line text check (hero_line is null or char_length(hero_line) <= 120),
  hero_tiles jsonb not null default '[]' check (jsonb_typeof(hero_tiles) = 'array' and jsonb_array_length(hero_tiles) <= 4),
  hero_link text not null default '/row/bulk' check (hero_link ~ '^/' and char_length(hero_link) <= 200),
  -- The chips [{label, link}] and the search hints ("idli rava 25 kg").
  chips jsonb not null default '[]' check (jsonb_typeof(chips) = 'array' and jsonb_array_length(chips) <= 8),
  hints text[] not null default '{}' check (cardinality(hints) <= 8),
  bulk_title text not null check (char_length(bulk_title) between 2 and 80),
  -- What an average business of this type buys: [{label, words: [...], amount, unit ('kg', 'L', 'pcs'), every_days}],
  -- in the order a new business's kitchen basics show them.
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 40),
  sort_order integer not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.b2b_type_profiles enable row level security;  -- through the functions below
revoke all on table public.b2b_type_profiles from public, anon, authenticated;
grant select on table public.b2b_type_profiles to service_role;
create trigger log_setting_change after update on public.b2b_type_profiles
  for each row execute function core.log_setting_change('b2b_profiles', 'business_type');
comment on table public.b2b_type_profiles is 'The starting profile per type of business (0154): an ESTIMATE of what an average business of that type buys and how often, and its Business Home words; admins edit them. A business''s own buying takes over once it orders.';

insert into public.b2b_type_profiles (business_type, label, noun, hero_title, hero_line, hero_tiles, hero_link, chips, hints, bulk_title, items, sort_order) values
('tiffin', 'Tiffin centre, mess or canteen', 'kitchens', 'Fresh stock for breakfast kitchens.', 'Rava, dals and oil are in, in kitchen sizes.',
 '[{"label": "Rava and rice", "link": "/search?q=rava", "image": "atta-rice-dal-besan-sooji-maida"},
   {"label": "Urad and chana dal", "link": "/search?q=dal", "image": "atta-rice-dal-dal"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Parcel packing", "link": "/category/kitchenware-appliances-tissues-disposables", "image": "kitchenware-appliances-tissues-disposables"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Rava and dals", "link": "/search?q=rava"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil"}, {"label": "Parcel packing", "link": "/category/kitchenware-appliances-tissues-disposables"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['idli rava 25 kg', 'urad dal 30 kg', 'sunflower oil 15 L', 'parcel covers'], 'Bulk packs for kitchens.',
 '[{"label": "Idli rice", "words": ["idli rice"], "amount": 25, "unit": "kg", "every_days": 7},
   {"label": "Rava (sooji)", "words": ["idli rava", "sooji", "rava"], "amount": 10, "unit": "kg", "every_days": 7},
   {"label": "Urad dal", "words": ["urad dal"], "amount": 10, "unit": "kg", "every_days": 7},
   {"label": "Chana dal", "words": ["chana dal"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Poha", "words": ["poha"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 15, "unit": "L", "every_days": 7},
   {"label": "Salt", "words": ["salt"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 1, "unit": "kg", "every_days": 14},
   {"label": "Disposable plates", "words": ["disposable plates"], "amount": 200, "unit": "pcs", "every_days": 7},
   {"label": "Garbage bags", "words": ["garbage bags"], "amount": 60, "unit": "pcs", "every_days": 14},
   {"label": "Dishwash liquid", "words": ["dishwash liquid"], "amount": 2, "unit": "L", "every_days": 14}]', 10),
('restaurant', 'Restaurant or hotel', 'kitchens', 'Kitchen stock for the week ahead.', 'Rice, oil and masalas are in for the week.',
 '[{"label": "Basmati and rice", "link": "/category/atta-rice-dal-rice", "image": "atta-rice-dal-rice"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Masalas", "link": "/category/oil-ghee-masala-powdered-spices", "image": "oil-ghee-masala-powdered-spices"},
   {"label": "Paneer and dairy", "link": "/category/dairy-bread-eggs-paneer-tofu", "image": "dairy-bread-eggs-paneer-tofu"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Rice", "link": "/category/atta-rice-dal-rice"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil"}, {"label": "Masalas", "link": "/category/oil-ghee-masala-powdered-spices"},
   {"label": "Dairy", "link": "/category/dairy-bread-eggs"}, {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['basmati rice 25 kg', 'sunflower oil 15 L', 'garam masala', 'paneer 1 kg'], 'Bulk packs for kitchens.',
 '[{"label": "Basmati rice", "words": ["basmati rice"], "amount": 25, "unit": "kg", "every_days": 7},
   {"label": "Sona masoori rice", "words": ["sona masoori rice"], "amount": 25, "unit": "kg", "every_days": 7},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 15, "unit": "L", "every_days": 7},
   {"label": "Ghee", "words": ["ghee"], "amount": 2, "unit": "L", "every_days": 14},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Garam masala", "words": ["garam masala"], "amount": 1, "unit": "kg", "every_days": 14},
   {"label": "Chilli powder", "words": ["chilli powder", "chili powder"], "amount": 1, "unit": "kg", "every_days": 14},
   {"label": "Turmeric", "words": ["turmeric"], "amount": 1, "unit": "kg", "every_days": 30},
   {"label": "Salt", "words": ["salt"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Paneer", "words": ["paneer"], "amount": 5, "unit": "kg", "every_days": 3},
   {"label": "Curd", "words": ["curd"], "amount": 5, "unit": "kg", "every_days": 3},
   {"label": "Onions", "words": ["onion"], "amount": 20, "unit": "kg", "every_days": 3},
   {"label": "Tomatoes", "words": ["tomato"], "amount": 15, "unit": "kg", "every_days": 3},
   {"label": "Dishwash liquid", "words": ["dishwash liquid"], "amount": 5, "unit": "L", "every_days": 14},
   {"label": "Garbage bags", "words": ["garbage bags"], "amount": 60, "unit": "pcs", "every_days": 14}]', 20),
('bakery', 'Bakery or sweet shop', 'bakeries', 'Maida, sugar and ghee, in bakery sizes.', 'Bakery staples are in for the week.',
 '[{"label": "Maida 50 kg", "link": "/search?q=maida", "image": "atta-rice-dal-besan-sooji-maida"},
   {"label": "Sugar 50 kg", "link": "/search?q=sugar", "image": "oil-ghee-masala-salt-sugar-jaggery"},
   {"label": "Ghee tins", "link": "/category/oil-ghee-masala-desi-ghee", "image": "oil-ghee-masala-desi-ghee"},
   {"label": "Baking needs", "link": "/category/bakery-biscuits-baking-ingredients", "image": "bakery-biscuits-baking-ingredients"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Maida and sugar", "link": "/search?q=maida"},
   {"label": "Ghee and oil", "link": "/category/oil-ghee-masala-desi-ghee"}, {"label": "Boxes and trays", "link": "/category/kitchenware-appliances-tissues-disposables"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['maida 50 kg', 'sugar 50 kg', 'ghee 15 kg tin', 'baking powder'], 'Bulk packs for bakeries.',
 '[{"label": "Maida", "words": ["maida"], "amount": 50, "unit": "kg", "every_days": 7},
   {"label": "Sugar", "words": ["sugar"], "amount": 50, "unit": "kg", "every_days": 7},
   {"label": "Ghee", "words": ["ghee"], "amount": 15, "unit": "L", "every_days": 14},
   {"label": "Butter", "words": ["butter"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Besan", "words": ["besan"], "amount": 10, "unit": "kg", "every_days": 14},
   {"label": "Milk", "words": ["milk"], "amount": 20, "unit": "L", "every_days": 1},
   {"label": "Eggs", "words": ["eggs"], "amount": 180, "unit": "pcs", "every_days": 3},
   {"label": "Baking powder", "words": ["baking powder"], "amount": 1, "unit": "kg", "every_days": 30},
   {"label": "Cocoa powder", "words": ["cocoa powder"], "amount": 1, "unit": "kg", "every_days": 30},
   {"label": "Cardamom", "words": ["cardamom"], "amount": 0.5, "unit": "kg", "every_days": 30},
   {"label": "Cashews", "words": ["cashew"], "amount": 2, "unit": "kg", "every_days": 14}]', 30),
('tea_cafe', 'Tea stall or cafe', 'cafes', 'Tea, sugar and milk for the first cups of the day.', 'Tea, coffee and biscuits are in at the shop.',
 '[{"label": "Tea powder", "link": "/category/tea-coffee-milk-drinks-tea", "image": "tea-coffee-milk-drinks-tea"},
   {"label": "Sugar", "link": "/search?q=sugar", "image": "oil-ghee-masala-salt-sugar-jaggery"},
   {"label": "Milk", "link": "/category/dairy-bread-eggs-milk", "image": "dairy-bread-eggs-milk"},
   {"label": "Biscuits by the carton", "link": "/category/bakery-biscuits", "image": "bakery-biscuits-glucose-marie"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Tea and coffee", "link": "/category/tea-coffee-milk-drinks"},
   {"label": "Sugar", "link": "/search?q=sugar"}, {"label": "Milk", "link": "/category/dairy-bread-eggs-milk"},
   {"label": "Biscuits", "link": "/category/bakery-biscuits"}, {"label": "Cups and plates", "link": "/category/kitchenware-appliances-tissues-disposables"}]',
 array['tea powder 1 kg', 'sugar 25 kg', 'milk', 'glucose biscuits'], 'Bulk packs for cafes.',
 '[{"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 5, "unit": "kg", "every_days": 7},
   {"label": "Coffee", "words": ["instant coffee", "filter coffee"], "amount": 1, "unit": "kg", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 25, "unit": "kg", "every_days": 7},
   {"label": "Milk", "words": ["milk"], "amount": 20, "unit": "L", "every_days": 1},
   {"label": "Biscuits", "words": ["biscuits"], "amount": 48, "unit": "pcs", "every_days": 7},
   {"label": "Rusk", "words": ["rusk"], "amount": 20, "unit": "pcs", "every_days": 7},
   {"label": "Ginger", "words": ["tender ginger", "ginger"], "amount": 2, "unit": "kg", "every_days": 3},
   {"label": "Cardamom", "words": ["cardamom"], "amount": 0.25, "unit": "kg", "every_days": 30},
   {"label": "Disposable plates", "words": ["disposable plates"], "amount": 300, "unit": "pcs", "every_days": 7}]', 40),
('kirana', 'Kirana / general store', 'shops', 'Fresh stock for the shop shelf.', 'Fast sellers are in, by the case.',
 '[{"label": "Rice bags", "link": "/category/atta-rice-dal-rice", "image": "atta-rice-dal-rice"},
   {"label": "Oil cases", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Biscuits by the carton", "link": "/category/bakery-biscuits", "image": "bakery-biscuits-glucose-marie"},
   {"label": "Soaps by the box", "link": "/category/bath-body-bathing-soaps", "image": "bath-body-bathing-soaps"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Cases and cartons", "link": "/category/bakery-biscuits"},
   {"label": "Fast sellers", "link": "/row/popular"}, {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['rice 25 kg', 'sunflower oil 1 L', 'biscuits', 'bathing soap'], 'Bulk packs for the shop shelf.',
 '[{"label": "Sona masoori rice", "words": ["sona masoori rice"], "amount": 50, "unit": "kg", "every_days": 7},
   {"label": "Atta", "words": ["atta"], "amount": 50, "unit": "kg", "every_days": 7},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 24, "unit": "L", "every_days": 7},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 10, "unit": "kg", "every_days": 7},
   {"label": "Sugar", "words": ["sugar"], "amount": 25, "unit": "kg", "every_days": 7},
   {"label": "Salt", "words": ["salt"], "amount": 25, "unit": "kg", "every_days": 14},
   {"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Biscuits", "words": ["biscuits"], "amount": 48, "unit": "pcs", "every_days": 7},
   {"label": "Noodles", "words": ["instant noodles"], "amount": 48, "unit": "pcs", "every_days": 7},
   {"label": "Chips", "words": ["potato chips", "wafers"], "amount": 48, "unit": "pcs", "every_days": 7},
   {"label": "Bathing soap", "words": ["bathing soap", "soap"], "amount": 48, "unit": "pcs", "every_days": 14},
   {"label": "Detergent", "words": ["detergent powder"], "amount": 24, "unit": "kg", "every_days": 14}]', 50),
('caterer', 'Caterer', 'caterers', 'Large-batch staples for the next event.', 'Rice, oil and masalas are in for big cooking.',
 '[{"label": "Rice 26 kg", "link": "/category/atta-rice-dal-rice", "image": "atta-rice-dal-rice"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Masalas", "link": "/category/oil-ghee-masala-powdered-spices", "image": "oil-ghee-masala-powdered-spices"},
   {"label": "Plates and cups", "link": "/category/kitchenware-appliances-tissues-disposables", "image": "kitchenware-appliances-tissues-disposables"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Rice", "link": "/category/atta-rice-dal-rice"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil"}, {"label": "Masalas", "link": "/category/oil-ghee-masala-powdered-spices"},
   {"label": "Plates and cups", "link": "/category/kitchenware-appliances-tissues-disposables"}]',
 array['basmati rice 25 kg', 'sunflower oil 15 L', 'biryani masala', 'disposable plates'], 'Bulk packs for caterers.',
 '[{"label": "Basmati rice", "words": ["basmati rice"], "amount": 50, "unit": "kg", "every_days": 14},
   {"label": "Sona masoori rice", "words": ["sona masoori rice"], "amount": 50, "unit": "kg", "every_days": 14},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 30, "unit": "L", "every_days": 14},
   {"label": "Ghee", "words": ["ghee"], "amount": 5, "unit": "L", "every_days": 14},
   {"label": "Masalas", "words": ["biryani masala", "garam masala", "chicken masala"], "amount": 2, "unit": "kg", "every_days": 14},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 10, "unit": "kg", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 10, "unit": "kg", "every_days": 14},
   {"label": "Paneer", "words": ["paneer"], "amount": 10, "unit": "kg", "every_days": 14},
   {"label": "Disposable plates", "words": ["disposable plates"], "amount": 1000, "unit": "pcs", "every_days": 14},
   {"label": "Garbage bags", "words": ["garbage bags"], "amount": 120, "unit": "pcs", "every_days": 14}]', 60),
('hostel_pg', 'Hostel or PG', 'messes', 'Staples for a full mess, by the sack.', 'Rice, atta and dals are in for the week.',
 '[{"label": "Rice and atta", "link": "/category/atta-rice-dal", "image": "atta-rice-dal"},
   {"label": "Dals", "link": "/category/atta-rice-dal-dal", "image": "atta-rice-dal-dal"},
   {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents", "image": "cleaners-repellents"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Rice and atta", "link": "/category/atta-rice-dal"},
   {"label": "Dals", "link": "/category/atta-rice-dal-dal"}, {"label": "Oil tins", "link": "/category/oil-ghee-masala-oil"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['rice 25 kg', 'atta 10 kg', 'toor dal', 'sunflower oil 15 L'], 'Bulk packs for messes.',
 '[{"label": "Sona masoori rice", "words": ["sona masoori rice"], "amount": 75, "unit": "kg", "every_days": 7},
   {"label": "Atta", "words": ["atta"], "amount": 30, "unit": "kg", "every_days": 7},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 10, "unit": "kg", "every_days": 7},
   {"label": "Chana dal", "words": ["chana dal"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 15, "unit": "L", "every_days": 7},
   {"label": "Salt", "words": ["salt"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 10, "unit": "kg", "every_days": 14},
   {"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 2, "unit": "kg", "every_days": 14},
   {"label": "Milk", "words": ["milk"], "amount": 30, "unit": "L", "every_days": 1},
   {"label": "Eggs", "words": ["eggs"], "amount": 300, "unit": "pcs", "every_days": 3},
   {"label": "Onions", "words": ["onion"], "amount": 30, "unit": "kg", "every_days": 3},
   {"label": "Floor cleaner", "words": ["floor cleaner"], "amount": 5, "unit": "L", "every_days": 14},
   {"label": "Detergent", "words": ["detergent powder"], "amount": 10, "unit": "kg", "every_days": 14}]', 70),
('office_pantry', 'Office pantry', 'offices', 'Tea, coffee and snacks for the pantry.', 'Pantry basics are in at the shop.',
 '[{"label": "Tea and coffee", "link": "/category/tea-coffee-milk-drinks", "image": "tea-coffee-milk-drinks"},
   {"label": "Sugar", "link": "/search?q=sugar", "image": "oil-ghee-masala-salt-sugar-jaggery"},
   {"label": "Snacks", "link": "/category/chips-namkeen", "image": "chips-namkeen"},
   {"label": "Cups and tissues", "link": "/category/kitchenware-appliances-tissues-disposables", "image": "kitchenware-appliances-tissues-disposables"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Tea and coffee", "link": "/category/tea-coffee-milk-drinks"},
   {"label": "Snacks", "link": "/category/chips-namkeen"}, {"label": "Biscuits", "link": "/category/bakery-biscuits"},
   {"label": "Cups and tissues", "link": "/category/kitchenware-appliances-tissues-disposables"}]',
 array['instant coffee', 'green tea', 'biscuits', 'tissues'], 'Bulk packs for the pantry.',
 '[{"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 1, "unit": "kg", "every_days": 14},
   {"label": "Coffee", "words": ["instant coffee", "filter coffee"], "amount": 0.5, "unit": "kg", "every_days": 14},
   {"label": "Green tea", "words": ["green tea"], "amount": 100, "unit": "pcs", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Milk", "words": ["milk"], "amount": 10, "unit": "L", "every_days": 2},
   {"label": "Biscuits", "words": ["biscuits"], "amount": 24, "unit": "pcs", "every_days": 7},
   {"label": "Namkeen", "words": ["namkeen", "bhujia"], "amount": 12, "unit": "pcs", "every_days": 7},
   {"label": "Tissues", "words": ["tissues"], "amount": 10, "unit": "pcs", "every_days": 14},
   {"label": "Disposable plates", "words": ["disposable plates"], "amount": 300, "unit": "pcs", "every_days": 14},
   {"label": "Dishwash liquid", "words": ["dishwash liquid"], "amount": 2, "unit": "L", "every_days": 30},
   {"label": "Handwash", "words": ["handwash", "hand wash"], "amount": 5, "unit": "L", "every_days": 30}]', 80),
('other', 'Other', 'businesses', 'Bulk staples, a tap away.', 'Rice, atta, dals and oil are in at the shop.',
 '[{"label": "Rice and atta", "link": "/category/atta-rice-dal", "image": "atta-rice-dal"},
   {"label": "Dals", "link": "/category/atta-rice-dal-dal", "image": "atta-rice-dal-dal"},
   {"label": "Oils", "link": "/category/oil-ghee-masala-oil", "image": "oil-ghee-masala-oil"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents", "image": "cleaners-repellents"}]', '/row/bulk',
 '[{"label": "Bulk packs", "link": "/row/bulk"}, {"label": "Rice and atta", "link": "/category/atta-rice-dal"},
   {"label": "Dals", "link": "/category/atta-rice-dal-dal"}, {"label": "Oils", "link": "/category/oil-ghee-masala-oil"},
   {"label": "Cleaning", "link": "/category/cleaners-repellents"}]',
 array['rice 25 kg', 'atta 10 kg', 'toor dal', 'sunflower oil'], 'Bulk packs for businesses.',
 '[{"label": "Sona masoori rice", "words": ["sona masoori rice"], "amount": 25, "unit": "kg", "every_days": 14},
   {"label": "Atta", "words": ["atta"], "amount": 20, "unit": "kg", "every_days": 14},
   {"label": "Toor dal", "words": ["toor dal"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Sunflower oil", "words": ["sunflower oil"], "amount": 10, "unit": "L", "every_days": 14},
   {"label": "Sugar", "words": ["sugar"], "amount": 5, "unit": "kg", "every_days": 14},
   {"label": "Salt", "words": ["salt"], "amount": 5, "unit": "kg", "every_days": 30},
   {"label": "Tea", "words": ["ctc", "red label", "black tea"], "amount": 1, "unit": "kg", "every_days": 30},
   {"label": "Detergent", "words": ["detergent powder"], "amount": 5, "unit": "kg", "every_days": 30}]', 90);

-- What is wrong with a profile as an admin sends it, in plain words (none: it may be saved). The sentences on Home
-- follow design guide section 8 (the notifier's check, 0143); links start with "/"; each item says what, how much
-- and how often.
create or replace function core.b2b_profile_problems(p jsonb)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  v_out text[] := '{}';
  x jsonb;
  v text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return array['Send the profile as one object.'];
  end if;
  foreach v in array array['hero_title', 'bulk_title'] loop
    if char_length(btrim(coalesce(p->>v, ''))) not between 2 and 80 then
      v_out := v_out || format('%s: write a short sentence.', case v when 'hero_title' then 'The hero' else 'Bulk packs'' title' end);
    else
      v_out := v_out || array(select format('%s: %s', case v when 'hero_title' then 'The hero' else 'Bulk packs'' title' end, w)
                                from unnest(core.notify_phrase_problems(p->>v, false)) w);
    end if;
  end loop;
  if nullif(btrim(coalesce(p->>'hero_line', '')), '') is not null then
    v_out := v_out || array(select 'The hero''s line: ' || w from unnest(core.notify_phrase_problems(p->>'hero_line', false)) w);
  end if;
  if char_length(btrim(coalesce(p->>'noun', ''))) not between 2 and 30 or coalesce(p->>'noun', '') ~ '[.?!]' then
    v_out := v_out || 'Who they are ("kitchens", "shops"): a word or two.'::text;
  end if;
  if jsonb_typeof(p->'hero_tiles') <> 'array' or jsonb_array_length(p->'hero_tiles') > 4 then
    v_out := v_out || 'The hero: up to four tiles.'::text;
  else
    for x in select * from jsonb_array_elements(p->'hero_tiles') loop
      if char_length(btrim(coalesce(x->>'label', ''))) not between 2 and 30 or coalesce(x->>'link', '') !~ '^/' or char_length(x->>'link') > 200 then
        v_out := v_out || 'Each tile: a name (2 to 30 letters) and a link starting with "/".'::text;
        exit;
      end if;
    end loop;
  end if;
  if coalesce(p->>'hero_link', '/row/bulk') !~ '^/' then
    v_out := v_out || 'The hero''s button: a link starting with "/".'::text;
  end if;
  if jsonb_typeof(p->'chips') <> 'array' or jsonb_array_length(p->'chips') > 8 then
    v_out := v_out || 'Up to eight chips.'::text;
  else
    for x in select * from jsonb_array_elements(p->'chips') loop
      if char_length(btrim(coalesce(x->>'label', ''))) not between 2 and 30 or coalesce(x->>'link', '') !~ '^/' or char_length(x->>'link') > 200 then
        v_out := v_out || 'Each chip: a name (2 to 30 letters) and a link starting with "/".'::text;
        exit;
      end if;
    end loop;
  end if;
  if jsonb_typeof(p->'hints') <> 'array' or jsonb_array_length(p->'hints') > 8
     or exists (select 1 from jsonb_array_elements_text(p->'hints') h where char_length(btrim(h)) not between 2 and 40) then
    v_out := v_out || 'Up to eight search hints, 2 to 40 letters each.'::text;
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') > 40 then
    v_out := v_out || 'Up to forty items.'::text;
  else
    for x in select * from jsonb_array_elements(p->'items') loop
      if char_length(btrim(coalesce(x->>'label', ''))) not between 2 and 40
         or jsonb_typeof(x->'words') <> 'array' or jsonb_array_length(x->'words') not between 1 and 10
         or exists (select 1 from jsonb_array_elements_text(x->'words') w where char_length(btrim(w)) not between 2 and 40)
         or coalesce(x->>'unit', '') not in ('kg', 'L', 'pcs')
         or coalesce(x->>'amount', '') !~ '^[0-9]+(\.[0-9]+)?$' or (x->>'amount')::numeric <= 0 or (x->>'amount')::numeric > 100000
         or coalesce(x->>'every_days', '') !~ '^[0-9]+$' or (x->>'every_days')::int not between 1 and 90 then
        v_out := v_out || format('Item "%s": a name, the words that find it, how much (kg, L or pieces) and every how many days (1 to 90).',
                                 coalesce(nullif(btrim(x->>'label'), ''), '?'));
      end if;
    end loop;
  end if;
  return v_out;
end;
$$;

-- The profile's items found on a shop's shelves (in stock, as the cards' own rule): for each item the biggest
-- pack whose name or tags hold its first word found there (the words in order), and how many packs make the
-- estimate's amount (1 to 50).
create or replace function core.b2b_profile_match(p_store uuid, p_type text)
returns table (n integer, label text, product_id uuid, quantity integer, every_days integer, category_id uuid)
language sql stable security definer set search_path = public as $$
  with shelf as materialized (
    select h.*, (select pk.amount from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1) as pack_amount,
           (select pk.unit from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1) as pack_unit
      from core.home_shelf(p_store) h join public.products p on p.id = h.product_id
  ), items as (
    select x.n::integer as n, x.i
      from public.b2b_type_profiles t cross join lateral jsonb_array_elements(t.items) with ordinality x(i, n)
     where t.business_type = coalesce(p_type, 'other')
  )
  select it.n, it.i->>'label', m.product_id,
         least(50, greatest(1, case
           when it.i->>'unit' = 'kg' and m.pack_unit = 'g' then ceil((it.i->>'amount')::numeric * 1000 / m.pack_amount)
           when it.i->>'unit' = 'L' and m.pack_unit = 'ml' then ceil((it.i->>'amount')::numeric * 1000 / m.pack_amount)
           when it.i->>'unit' = 'pcs' and m.pack_unit = 'piece' then ceil((it.i->>'amount')::numeric / m.pack_amount)
           when it.i->>'unit' = 'pcs' then ceil((it.i->>'amount')::numeric)
           else 1 end))::integer,
         (it.i->>'every_days')::integer, m.category_id
    from items it
    cross join lateral (
      select s.product_id, s.pack_amount, s.pack_unit, s.category_id
        from shelf s
        cross join lateral (select min(w.k) as k from jsonb_array_elements_text(it.i->'words') with ordinality w(word, k)
                             where core.home_words_match(s.name, s.tags, array[w.word])) wk
       where wk.k is not null
       order by wk.k, core.home_pack_grams(s.unit_label, s.weight_g) desc nulls last, s.price, s.product_id
       limit 1) m
   order by it.n;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Its own patterns (learnt from its delivered Business orders; fixed rules)
-- ---------------------------------------------------------------------------------------------
-- Per business and item (a product, or all sizes of one product group, as the reminders count them).
create table public.b2b_item_patterns (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_key text not null check (item_key ~ '^[gp]:[0-9a-f-]{36}$'),
  -- The size bought last, and how many of it.
  product_id uuid references public.products (id) on delete set null,
  group_key text references public.notify_item_groups (key) on update cascade on delete set null,
  buys integer not null,
  last_quantity integer not null,
  -- own: from its own buys (notify_settings.min_buys or more); estimate: its type's profile until then; none: still learning.
  source text not null check (source in ('own', 'estimate', 'none')),
  -- How long the last buy lasts (days), and when the next is due. learning: not known yet; waiting: before the
  -- window (window_days before it is due); open: in the window; stopped: twice the usual gap went by without a buy.
  usual_gap_days numeric(8, 2),
  status text not null check (status in ('learning', 'waiting', 'open', 'stopped')),
  last_bought_at timestamptz not null,
  due_at timestamptz,
  window_opens_at timestamptz,
  stops_at timestamptz,
  learned_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
create index b2b_item_patterns_open_idx on public.b2b_item_patterns (window_opens_at) where status in ('waiting', 'open');
alter table public.b2b_item_patterns enable row level security;  -- never read by the apps directly
revoke all on table public.b2b_item_patterns from public, anon, authenticated;
comment on table public.b2b_item_patterns is 'A business''s own buying per item (0154): how long each lasts from purchase (fixed rules, the reminders'' estimate on its Business orders; the type''s estimate until it has enough buys). Customer data: never pushed from the test system.';

-- Per business: its weekly and monthly patterns.
create table public.b2b_business_patterns (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Delivered Business orders (400 days): 0 means its Home still comes from its type's estimate.
  orders integer not null default 0,
  -- ISO days of the week holding at least a quarter of its orders (with 3 orders or more).
  order_days smallint[] not null default '{}',
  -- 40% or more of its spend falls in the first five days of the month (with 3 orders or more).
  month_start boolean not null default false,
  first_order_at timestamptz,
  last_order_at timestamptz,
  learned_at timestamptz not null default now()
);
alter table public.b2b_business_patterns enable row level security;
revoke all on table public.b2b_business_patterns from public, anon, authenticated;
comment on table public.b2b_business_patterns is 'A business''s weekly and monthly ordering patterns (0154, fixed rules). Customer data: never pushed from the test system.';

-- One item's pattern from its buys (the rates are days per amount bought, as core.notify_habit_save; before
-- min_buys, the type's estimate when its profile names the item).
create or replace function core.b2b_item_save(p_user uuid, p_key text, p_group text, p_product uuid, p_buys integer, p_rates numeric[],
                                              p_at timestamptz, p_amount numeric, p_quantity integer, p_type text, p_now timestamptz, p_run timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_n integer := coalesce(cardinality(p_rates), 0);
  v_gap numeric;
  v_source text := 'none';
  v_status text := 'learning';
  v_due timestamptz;
  v_opens timestamptz;
  v_stops timestamptz;
  v_item jsonb;
  v_pack record;
begin
  select * into s from public.notify_settings where id;
  if v_n >= s.min_buys - 1 then
    v_gap := greatest(1, core.notify_median(p_rates[greatest(1, v_n - 5):v_n]) * case when s.pack_adjust then p_amount else 1 end);
    v_source := 'own';
  else
    -- The type's estimate for this item: its every_days for the estimate's amount, scaled by what was bought.
    select x.i into v_item
      from public.b2b_type_profiles t cross join lateral jsonb_array_elements(t.items) with ordinality x(i, n)
      join public.products p on p.id = p_product
     where t.business_type = coalesce(p_type, 'other')
       and core.home_words_match(p.name, p.tags, array(select jsonb_array_elements_text(x.i->'words')))
     order by x.n limit 1;
    if v_item is not null then
      select pk.amount, pk.unit into v_pack
        from public.products p cross join lateral core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk
       where p.id = p_product and pk.amount > 0 limit 1;
      v_gap := (v_item->>'every_days')::numeric * coalesce(
                 case when v_item->>'unit' = 'kg' and v_pack.unit = 'g' then v_pack.amount * p_quantity / ((v_item->>'amount')::numeric * 1000)
                      when v_item->>'unit' = 'L' and v_pack.unit = 'ml' then v_pack.amount * p_quantity / ((v_item->>'amount')::numeric * 1000)
                      when v_item->>'unit' = 'pcs' and v_pack.unit = 'piece' then v_pack.amount * p_quantity / (v_item->>'amount')::numeric
                      when v_item->>'unit' = 'pcs' then p_quantity / (v_item->>'amount')::numeric
                 end, 1);
      v_gap := least(120, greatest(1, v_gap));
      v_source := 'estimate';
    end if;
  end if;
  if v_gap is not null then
    v_due := p_at + make_interval(secs => v_gap * 86400);
    v_opens := v_due - make_interval(days => s.window_days);
    v_stops := p_at + make_interval(secs => s.habit_factor * v_gap * 86400);
    v_status := case when p_now > v_stops then 'stopped' when p_now >= v_opens then 'open' else 'waiting' end;
  end if;
  insert into public.b2b_item_patterns (user_id, item_key, product_id, group_key, buys, last_quantity, source, usual_gap_days, status,
                                        last_bought_at, due_at, window_opens_at, stops_at, learned_at)
  values (p_user, p_key, p_product, p_group, p_buys, greatest(1, p_quantity), v_source, round(v_gap, 2), v_status, p_at, v_due, v_opens, v_stops, p_run)
  on conflict (user_id, item_key) do update set
    product_id = excluded.product_id, group_key = excluded.group_key, buys = excluded.buys, last_quantity = excluded.last_quantity,
    source = excluded.source, usual_gap_days = excluded.usual_gap_days, status = excluded.status, last_bought_at = excluded.last_bought_at,
    due_at = excluded.due_at, window_opens_at = excluded.window_opens_at, stops_at = excluded.stops_at, learned_at = excluded.learned_at;
end;
$$;

-- Learns every business (p_user null) or one, as of p_now: its items from its delivered Business orders of the last
-- 400 days (buys of one item on the same day count once; the household reminders' rule, 0143, on Business orders),
-- and its weekly and monthly patterns. Answers the items learnt.
create or replace function core.b2b_learn(p_user uuid default null, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  r record;
  v_run timestamptz := clock_timestamp();
  v_user uuid;
  v_key text;
  v_group text;
  v_product uuid;
  v_type text;
  v_at timestamptz;
  v_amount numeric;
  v_qty integer;
  v_rates numeric[];
  v_buys integer;
  v_gap numeric;
  v_rate numeric;
  v_expected numeric;
  v_n integer := 0;
begin
  select * into s from public.notify_settings where id;
  for r in
    with cg as materialized (select * from core.notify_category_groups()),
    lines as (
      select o.user_id, o.id as order_id, coalesce(o.delivered_at, o.created_at) as at,
             case when g.id is not null then 'g:' || g.id::text else 'p:' || p.id::text end as item_key,
             p.id as product_id, cg.group_key, oi.quantity,
             oi.quantity * coalesce((select pk.amount from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1), 1) as amount
        from public.orders o
        join public.profiles pr on pr.id = o.user_id and pr.role = 'customer'
        join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
        join public.products p on p.id = oi.product_id
        left join public.product_groups g on g.id = p.group_id and g.status = 'ok'
        left join cg on cg.category_id = p.category_id
       where o.status = 'delivered' and o.channel = 'b2b'
         and coalesce(o.delivered_at, o.created_at) <= p_now and o.created_at >= p_now - interval '400 days'
         and (p_user is null or o.user_id = p_user)
    )
    select l.user_id, l.item_key, min(l.at) as at, sum(l.amount) as amount, sum(l.quantity)::integer as quantity,
           (array_agg(l.product_id order by l.amount desc))[1] as product_id,
           (array_agg(l.group_key order by l.group_key nulls last))[1] as group_key,
           coalesce((select b.business_type from public.business_profiles b where b.user_id = l.user_id), 'other') as business_type
      from lines l
     group by l.user_id, l.item_key, l.order_id
     order by l.user_id, l.item_key, min(l.at)
  loop
    if v_key is null or r.user_id <> v_user or r.item_key <> v_key then
      if v_key is not null then
        perform core.b2b_item_save(v_user, v_key, v_group, v_product, v_buys, v_rates, v_at, v_amount, v_qty, v_type, p_now, v_run);
        v_n := v_n + 1;
      end if;
      v_user := r.user_id; v_key := r.item_key; v_group := r.group_key; v_product := r.product_id; v_type := r.business_type;
      v_at := r.at; v_amount := r.amount; v_qty := r.quantity; v_rates := '{}'; v_buys := 1;
      continue;
    end if;
    v_gap := extract(epoch from r.at - v_at) / 86400.0;
    if v_gap < 0.5 then
      -- The same day: one buy.
      v_amount := v_amount + r.amount;
      v_qty := v_qty + r.quantity;
      v_product := r.product_id;
      continue;
    end if;
    v_rate := v_gap / case when s.pack_adjust then greatest(v_amount, 0.0001) else 1 end;
    if cardinality(v_rates) >= s.min_buys - 1 then
      v_expected := core.notify_median(v_rates[greatest(1, cardinality(v_rates) - 5):cardinality(v_rates)])
                    * case when s.pack_adjust then v_amount else 1 end;
      -- A long gap (the buying had stopped) is not a usual gap.
      if v_gap <= s.habit_factor * v_expected then
        v_rates := v_rates || v_rate;
      end if;
    else
      v_rates := v_rates || v_rate;
    end if;
    v_buys := v_buys + 1;
    v_at := r.at;
    v_amount := r.amount;
    v_qty := r.quantity;
    v_product := r.product_id;
    v_group := coalesce(r.group_key, v_group);
  end loop;
  if v_key is not null then
    perform core.b2b_item_save(v_user, v_key, v_group, v_product, v_buys, v_rates, v_at, v_amount, v_qty, v_type, p_now, v_run);
    v_n := v_n + 1;
  end if;
  delete from public.b2b_item_patterns h where (p_user is null or h.user_id = p_user) and h.learned_at < v_run;

  -- The weekly and monthly patterns (India days).
  with b as (
    select o.user_id, o.created_at at time zone 'Asia/Kolkata' as local_at, o.total
      from public.orders o
     where o.status = 'delivered' and o.channel = 'b2b' and coalesce(o.delivered_at, o.created_at) <= p_now
       and o.created_at >= p_now - interval '400 days' and (p_user is null or o.user_id = p_user)
  ), t as (
    select b.user_id, count(*)::integer as n, sum(b.total) as spend,
           coalesce(sum(b.total) filter (where extract(day from b.local_at) <= 5), 0) as early,
           min(b.local_at) as f, max(b.local_at) as l
      from b group by b.user_id
  )
  insert into public.b2b_business_patterns as bp (user_id, orders, order_days, month_start, first_order_at, last_order_at, learned_at)
  select t.user_id, t.n,
         case when t.n >= 3 then coalesce((select array_agg(d.dow order by d.dow) from (
                select extract(isodow from b.local_at)::smallint as dow, count(*) as k from b where b.user_id = t.user_id group by 1) d
               where d.k * 4 >= t.n), '{}') else '{}' end,
         t.n >= 3 and t.spend > 0 and t.early * 10 >= t.spend * 4,
         t.f at time zone 'Asia/Kolkata', t.l at time zone 'Asia/Kolkata', v_run
    from t
  on conflict (user_id) do update set orders = excluded.orders, order_days = excluded.order_days, month_start = excluded.month_start,
                                      first_order_at = excluded.first_order_at, last_order_at = excluded.last_order_at, learned_at = excluded.learned_at;
  -- A business with no delivered Business order: its type's estimate (kept, so the Home knows it was learnt).
  if p_user is not null then
    insert into public.b2b_business_patterns (user_id, orders, learned_at)
    select p_user, 0, v_run where exists (select 1 from public.profiles where id = p_user)
    on conflict (user_id) do update set orders = 0, order_days = '{}', month_start = false, first_order_at = null, last_order_at = null, learned_at = excluded.learned_at
    where public.b2b_business_patterns.learned_at < v_run;
  else
    delete from public.b2b_business_patterns where learned_at < v_run;
  end if;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The shop's package (home_store on a B2B shop; built as nobody)
-- ---------------------------------------------------------------------------------------------
-- A B2B shop's package: the Business Home's places (the boards' numbers), from the shop's shelves and its
-- Business orders. Nothing personal: who ordered never shows, and the popular row per type of business only
-- counts an item that two or more businesses of that type ordered.
create or replace function core.home_b2b_store_body(p_store uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  s public.home_row_settings := core.home_rows();
  b public.b2b_home_settings := core.b2b_home_settings();
  v_store public.stores%rowtype;
  v_city text;
  v_cats jsonb;
  v_fest jsonb;
  v_fest_items text;
  v_hero jsonb := '{}'::jsonb;
  v_places jsonb := '[]'::jsonb;
  v_ids uuid[];
  v_n integer := s.row_items;
  v_items jsonb;
  v_fees jsonb;
  v_banners jsonb;
  v_chips jsonb := '[]'::jsonb;
  v_fresh_slug text;
  v_type text;
  v_now timestamptz := now();
begin
  select * into v_store from public.stores where id = p_store;
  if not found then
    return null;
  end if;
  v_city := initcap(replace(v_store.price_area, '_', ' '));
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'slug', c.slug, 'image_url', c.image_url,
                                               'sort_order', c.sort_order, 'icon', c.icon, 'description', null) order by c.sort_order, c.name), '[]'::jsonb)
    into v_cats from public.store_categories(v_store.id) c where not c.hidden;

  -- The coming festival: the hero's festival week and the banner, in business words (Settings > Business Home).
  v_fest := public.upcoming_festival(v_store.id);
  if v_fest is not null then
    v_fest_items := case when jsonb_array_length(coalesce(v_fest->'preview', '[]')) >= 2 then
                      core.home_join_labels(array(select e->>'label' from jsonb_array_elements(v_fest->'preview') with ordinality t(e, n) where n <= 3 order by n)) end;
    v_hero := jsonb_build_object('festival', jsonb_build_object(
      'title', replace(b.festival_title, '{festival}', coalesce(v_fest->>'name', '')),
      'line', case when v_fest_items is not null then replace(b.festival_line, '{items}', v_fest_items) else nullif(coalesce(v_fest->>'short_line', ''), '') end,
      'action_label', 'See the list', 'action_link', '/festival?id=' || (v_fest->>'festival_id'),
      'tiles', case when jsonb_array_length(coalesce(v_fest->'preview', '[]')) >= 2 then
                 (select jsonb_agg(jsonb_build_object('label', e->>'label', 'link', '/festival?id=' || (v_fest->>'festival_id'), 'image', e->>'image') order by n)
                    from jsonb_array_elements(v_fest->'preview') with ordinality t(e, n) where n <= 4) else '[]'::jsonb end));
    v_chips := jsonb_build_array(jsonb_build_object('kind', 'festival', 'label', v_fest->>'name', 'link', '/festival?id=' || (v_fest->>'festival_id')));
  end if;

  v_fresh_slug := (select c->>'slug' from jsonb_array_elements(v_cats) c where c->>'parent_id' is not null and c->>'slug' ~ 'vegetable|fruit'
                    and (select p->>'parent_id' from jsonb_array_elements(v_cats) p where p->>'id' = c->>'parent_id') is null limit 1);

  -- What sells at this shop (delivered Business orders, 60 days), and this week against the four before.
  if to_regclass('pg_temp.home_b2b_sales') is not null then drop table pg_temp.home_b2b_sales; end if;
  create temp table home_b2b_sales on commit drop as
    select oi.product_id, count(distinct o.id)::integer as orders
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.store_id = v_store.id and o.channel = 'b2b' and o.status = 'delivered' and o.created_at >= v_now - interval '60 days'
     group by oi.product_id;
  if to_regclass('pg_temp.home_b2b_weeks') is not null then drop table pg_temp.home_b2b_weeks; end if;
  create temp table home_b2b_weeks on commit drop as
    select coalesce(p.group_id, p.id) as item, o.business_snapshot->>'business_type' as business_type, o.user_id, o.id as order_id,
           o.created_at >= v_now - interval '7 days' as this_week, oi.product_id
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
      join public.products p on p.id = oi.product_id
     where o.store_id = v_store.id and o.channel = 'b2b' and o.status not in ('cancelled', 'pending_payment')
       and o.created_at >= v_now - interval '35 days';
  if to_regclass('pg_temp.home_b2b_shelf') is not null then drop table pg_temp.home_b2b_shelf; end if;
  create temp table home_b2b_shelf on commit drop as
    select x.*, core.home_category_up(x.category_id) as up, core.home_pack_grams(x.unit_label, x.weight_g) as grams from core.home_shelf(v_store.id) x;

  -- 4. Fresh in today (what came in at the shop today), else fresh on the shelves today.
  if s.fresh_on then
    v_items := core.home_fresh(v_store.id, 60);
    if (select count(*) from jsonb_array_elements(v_items) f where (f->>'arrived_today')::boolean) >= 3 then
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('fresh', 'Fresh in today.', null,
        (select jsonb_agg(f order by n) from (select f, n from jsonb_array_elements(v_items) with ordinality e(f, n)
                                                where (f->>'arrived_today')::boolean order by n limit v_n) z),
        case when v_fresh_slug is not null then '/category/' || v_fresh_slug end, 3)), '[]');
    else
      v_places := v_places || coalesce(jsonb_build_array(core.home_place('fresh', 'Fresh on the shelves today.', null,
        (select coalesce(jsonb_agg(f order by n), '[]'::jsonb) from (select f, n from jsonb_array_elements(v_items) with ordinality e(f, n) order by n limit v_n) z),
        case when v_fresh_slug is not null then '/category/' || v_fresh_slug end, 3)), '[]');
    end if;
  end if;

  -- 7. Kitchen basics: the shop's best sellers in the kitchen's departments (a business's own take their place
  --    in its package).
  select array_agg(x.product_id order by coalesce(x.orders, 0) desc, x.name) into v_ids
    from (select distinct on (h.group_key) h.product_id, h.name, (select orders from pg_temp.home_b2b_sales hs where hs.product_id = h.product_id) as orders
            from pg_temp.home_b2b_shelf h
           where h.up && array['atta-rice-dal', 'oil-ghee-masala', 'dairy-bread-eggs', 'vegetables-fruits']
           order by h.group_key, (select orders from pg_temp.home_b2b_sales hs where hs.product_id = h.product_id) desc nulls last, h.grams desc nulls last, h.price) x;
  v_places := v_places || coalesce(jsonb_build_array(core.home_place('kitchen', 'Kitchen basics, a tap away.', null,
                                                                    core.discover_row(v_store.id, v_ids[1:60], 30), null, s.row_min_items)), '[]');

  -- 8. Bulk packs: the biggest pack of each item, at least bulk_min_g, most ordered here first (the title is the
  --    type's: "Bulk packs for kitchens.").
  select array_agg(x.product_id order by coalesce(x.orders, 0) desc, x.grams desc, x.name) into v_ids
    from (select distinct on (h.group_key) h.product_id, h.name, h.grams, (select orders from pg_temp.home_b2b_sales hs where hs.product_id = h.product_id) as orders
            from pg_temp.home_b2b_shelf h
           where h.up && s.big_pack_departments and coalesce(h.grams, 0) >= b.bulk_min_g
           order by h.group_key, h.grams desc nulls last, h.product_id) x;
  select coalesce(jsonb_agg(c || jsonb_build_object('pack_g', core.home_pack_grams(c->>'unit_label', null)) order by n), '[]'::jsonb) into v_items
    from jsonb_array_elements(core.discover_row(v_store.id, v_ids, v_n)) with ordinality e(c, n);
  v_places := v_places || coalesce(jsonb_build_array(core.home_place('bulk', 'Bulk packs.', b.bulk_line, v_items, '/row/bulk', s.row_min_items)), '[]');

  -- 9. Popular this week: ordered in at least popular_min_orders Business orders here this week, more than in an
  --    ordinary week (the four before); at the shop, and per type of business (two or more businesses of it).
  for v_type in select null::text union all select t.business_type from public.b2b_type_profiles t order by 1 nulls first loop
    select coalesce(jsonb_agg(c || jsonb_build_object('reason', r.reason) order by n), '[]'::jsonb) into v_items
      from jsonb_array_elements(core.discover_row(v_store.id,
             (select array_agg(q.product_id order by q.ratio desc, q.week desc, q.product_id) from (
                select (array_agg(w.product_id order by w.this_week desc))[1] as product_id,
                       count(distinct w.order_id) filter (where w.this_week) as week,
                       count(distinct w.order_id) filter (where w.this_week) / greatest(count(distinct w.order_id) filter (where not w.this_week) / 4.0, 0.5) as ratio
                  from pg_temp.home_b2b_weeks w
                 where v_type is null or w.business_type = v_type
                 group by w.item
                having count(distinct w.order_id) filter (where w.this_week) >= b.popular_min_orders
                   and count(distinct w.order_id) filter (where w.this_week) * 4 > count(distinct w.order_id) filter (where not w.this_week)
                   and (v_type is null or count(distinct w.user_id) filter (where w.this_week) >= 2)) q), v_n)) with ordinality e(c, n)
      cross join lateral (
        select case when x.prior = 0 then 'New this week'
                    when x.week * 4 >= 2 * x.prior then floor(x.week * 4.0 / x.prior)::int || '× more this week'
                    else 'Popular here this week' end as reason
          from (select count(distinct w.order_id) filter (where w.this_week) as week, count(distinct w.order_id) filter (where not w.this_week) as prior
                  from pg_temp.home_b2b_weeks w join public.products p on coalesce(p.group_id, p.id) = w.item
                 where p.id = (c->>'id')::uuid and (v_type is null or w.business_type = v_type)) x) r;
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('popular',
      case when v_type is null then 'Popular at the shop this week.' else 'Popular with {area} {noun} this week.' end,
      case when v_type is null then 'Ordered more by businesses here this week' else 'Ordered more by {noun} here this week' end,
      v_items, '/row/popular', s.row_min_items) || jsonb_build_object('type', v_type)), '[]');
  end loop;

  -- 11. New on the shelves: added to the catalogue, or first in at this shop, within new_days.
  if s.new_on then
    select array_agg(x.product_id order by x.since desc, x.name) into v_ids
      from (select h.product_id, h.name,
                   greatest(h.created_at, coalesce((select min(sb.received_at) from public.stock_batches sb where sb.store_id = v_store.id and sb.product_id = h.product_id), h.created_at)) as since
              from pg_temp.home_b2b_shelf h) x
     where x.since >= v_now - make_interval(days => s.new_days);
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('new', 'New on the shelves.', 'Arrived at the shop this week',
                                                                      core.discover_row(v_store.id, v_ids, v_n), '/row/new', s.row_min_items)), '[]');
  end if;

  -- 12. Good value this week.
  if s.deals_on then
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('deals', 'Good value this week.', 'Real discounts on MRP',
                                                                      core.home_deals(v_store.id, v_n), '/row/deals', s.row_min_items)), '[]');
  end if;

  -- 13. Brands in bulk: brands with two or more products here, most ordered here first, their biggest packs first.
  if s.brands_on then
    v_places := v_places || coalesce(jsonb_build_array(core.home_place('brands', 'Brands in bulk.', null,
      (select coalesce(jsonb_agg(z.j order by z.rank_orders desc, z.n desc, z.name), '[]'::jsonb) from (
         select br.name, count(*) as n, sum(coalesce(hs.orders, 0)) as rank_orders,
                jsonb_build_object('id', br.id, 'name', br.name, 'slug', br.slug, 'logo_url', br.logo_url,
                                   'products', core.discover_row(v_store.id, array_agg(h.product_id order by coalesce(hs.orders, 0) desc, h.grams desc nulls last, h.name), 2)) as j
           from pg_temp.home_b2b_shelf h
           join public.brands br on br.id = h.brand_id
           left join pg_temp.home_b2b_sales hs on hs.product_id = h.product_id
          group by br.id, br.name, br.slug, br.logo_url
         having count(*) >= 2
          order by sum(coalesce(hs.orders, 0)) desc, count(*) desc, br.name
          limit 8) z), '/row/brands', 2)), '[]');
  end if;

  v_fees := core.fee_rules(v_store.id);
  -- The banners that reach everyone at this shop (Console > Banners, the Business section).
  select coalesce(jsonb_agg(jsonb_build_object('id', bn.id, 'title', bn.title, 'image_url', bn.image_url, 'target_type', bn.target_type, 'target_id', bn.target_id)
                            order by bn.sort_order, bn.id), '[]'::jsonb) into v_banners
    from public.banners bn
   where bn.is_active and (bn.starts_at is null or bn.starts_at <= now()) and (bn.ends_at is null or bn.ends_at >= now())
     and coalesce(cardinality(bn.pincodes), 0) = 0 and not coalesce(bn.new_customers, false) and bn.inactive_days is null
     and public.promo_reaches(bn.store_ids, bn.pincodes, bn.sections, bn.new_customers, bn.inactive_days, null, v_store.id, null);

  return jsonb_build_object(
    'format', 1, 'kind', 'store', 'source', p_store::text, 'section', 'b2b', 'city', v_city,
    'store', jsonb_build_object('id', v_store.id, 'name', v_store.name, 'kind', v_store.kind),
    'categories', v_cats,
    'hero', jsonb_build_object('days', v_hero, 'festival_day', v_fest->>'day', 'week_days', s.festival_week_days),
    'festival', v_fest,
    -- 14. The festival banner's words ("Til, jaggery and oil tins for festival orders.").
    'festival_banner', case when v_fest_items is not null then replace(b.festival_banner, '{items}', v_fest_items) end,
    'chips', v_chips,
    'banners', coalesce(v_banners, '[]'::jsonb),
    'morning', null,
    'two_day_line', null,
    'fees', case when v_fees is not null then jsonb_build_object('delivery_fee', (v_fees->>'delivery_fee')::bigint, 'free_delivery_from', (v_fees->>'free_delivery_from')::bigint,
                                                                 'min_order', (v_fees->>'min_order')::bigint) end,
    'row_min_items', s.row_min_items,
    'places', (select coalesce(jsonb_agg(p order by n), '[]'::jsonb) from jsonb_array_elements(v_places) with ordinality e(p, n) where p <> 'null'::jsonb));
end;
$$;

-- The store's package body (latest 0148): a B2B shop's is the Business Home's (above), built with the database's
-- own right to see the shop's shelves (core.home_store_build already set the login aside; the role it may still
-- carry is set aside here too, and put back). Everything else as 0148.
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
  v_role text;
  v_b2b jsonb;
begin
  if v_list is null then
    select * into v_store from public.stores where id = p_source::uuid;
    if not found then
      return null;
    end if;
    -- b2bhome build (0154): a B2B shop's package.
    if v_store.kind = 'retailer' then
      v_role := current_setting('request.jwt.claim.role', true);
      perform set_config('request.jwt.claim.role', '', true);
      begin
        v_b2b := core.home_b2b_store_body(v_store.id);
      exception when others then
        perform set_config('request.jwt.claim.role', coalesce(v_role, ''), true);
        raise;
      end;
      perform set_config('request.jwt.claim.role', coalesce(v_role, ''), true);
      return v_b2b;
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

-- The Business Home's words and numbers change the shops' packages (marked; the next read or minute builds).
create trigger home_b2b_settings_changed after update on public.b2b_home_settings for each statement execute function core.home_catalogue_changed();

-- ---------------------------------------------------------------------------------------------
-- 5. The business's package (home_business; login required)
-- ---------------------------------------------------------------------------------------------
-- The default order of the Business Home's rows (the boards' numbers 7 to 13; the banners keep their places).
create or replace function core.home_b2b_row_kinds()
returns text[] language sql immutable as $$
  select array['kitchen', 'bulk', 'popular', 'new', 'deals', 'brands'];
$$;

-- Makes the day's arrangement for a business at a shop: the category groups and tiles, the rows and the items in
-- the shop's rows, by weight: before its first delivered Business order its type's estimate (each profile item
-- found at the shop: 3 for its category and every category above it); after, its own Business orders (3 per
-- order for each item's categories, 180 days) with the profile at 1. The bulk packs row comes first in the first
-- five days of the month for a business whose spend falls there (its monthly pattern).
create or replace function core.home_b2b_arrange(p_uid uuid, p_store uuid, p_type text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  bp public.b2b_business_patterns;
  v_own boolean;
  v_weights jsonb;
  v_pkg jsonb;
  v_cats jsonb;
  v_groups jsonb;
  v_tiles jsonb;
  v_order jsonb := '{}'::jsonb;
  v_scored jsonb := '{}'::jsonb;
  v_rows text[];
  k text;
  pl jsonb;
begin
  select * into bp from public.b2b_business_patterns where user_id = p_uid;
  v_own := coalesce(bp.orders, 0) > 0 and core.discover_personal(p_uid);
  with prof as (
    select m.category_id, case when v_own then 1 else 3 end as pts from core.b2b_profile_match(p_store, p_type) m
  ), own as (
    select p.category_id, 3 * count(distinct o.id) as pts
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
      join public.products p on p.id = oi.product_id
     where v_own and o.user_id = p_uid and o.channel = 'b2b' and o.status = 'delivered' and o.created_at >= now() - interval '180 days'
     group by p.category_id
  ), per_cat as (
    select u.slug, sum(x.pts) as w
      from (select * from prof union all select * from own) x
      cross join lateral unnest(core.home_category_up(x.category_id)) u(slug)
     group by u.slug
  )
  select coalesce(jsonb_object_agg(slug, w), '{}'::jsonb) into v_weights from per_cat;

  v_pkg := (select body from public.home_store_packages where source = p_store::text);
  v_cats := coalesce(v_pkg->'categories', '[]'::jsonb);
  select coalesce(jsonb_agg(c->>'slug' order by coalesce((v_weights->>(c->>'slug'))::numeric, 0) desc, (c->>'sort_order')::int, c->>'name'), '[]'::jsonb)
    into v_groups from jsonb_array_elements(v_cats) c where c->>'parent_id' is null;
  select coalesce(jsonb_object_agg(g.slug, g.tiles), '{}'::jsonb) into v_tiles from (
    select d->>'slug' as slug,
           (select coalesce(jsonb_agg(c->>'slug' order by coalesce((v_weights->>(c->>'slug'))::numeric, 0) desc, (c->>'sort_order')::int, c->>'name'), '[]'::jsonb)
              from jsonb_array_elements(v_cats) c where c->>'parent_id' = d->>'id') as tiles
      from jsonb_array_elements(v_cats) d where d->>'parent_id' is null) g;

  -- The items of the shop's rows: its weighted categories first, then the shop's order.
  for pl in select * from jsonb_array_elements(coalesce(v_pkg->'places', '[]'::jsonb)) loop
    k := pl->>'kind';
    continue when k not in ('fresh', 'kitchen', 'bulk', 'popular', 'new', 'deals', 'brands') or (k = 'popular' and pl->>'type' is not null and pl->>'type' <> p_type);
    v_order := v_order || jsonb_build_object(k, (
      select coalesce(jsonb_agg(i->>'id' order by w desc, n), '[]'::jsonb) from (
        select i, n, case when k = 'brands' then
                            coalesce((select max(coalesce((v_weights->>u)::numeric, 0))
                                        from jsonb_array_elements(i->'products') x
                                        cross join lateral unnest(core.home_category_up((x->>'category_id')::uuid)) u), 0)
                          else coalesce((select max(coalesce((v_weights->>u)::numeric, 0)) from unnest(core.home_category_up((i->>'category_id')::uuid)) u), 0) end as w
          from jsonb_array_elements(pl->'items') with ordinality e(i, n)) z));
    v_scored := v_scored || jsonb_build_object(k, greatest(coalesce((v_scored->>k)::int, 0), (
      select count(*)::int from jsonb_array_elements(pl->'items') i
       where exists (select 1 from unnest(core.home_category_up(coalesce((i->>'category_id'), (i->'products'->0->>'category_id'))::uuid)) u
                      where coalesce((v_weights->>u)::numeric, 0) > 0))));
  end loop;
  v_scored := v_scored || jsonb_build_object('kitchen', 99);

  -- The rows in the boards' order; a row with nothing of the business's moves below those with something; bulk
  -- packs first at the start of the month for a business that buys then.
  select array_agg(r order by (r = 'bulk' and coalesce(bp.month_start, false) and extract(day from now() at time zone 'Asia/Kolkata') <= 5) desc,
                              (coalesce((v_scored->>r)::int, 0) > 0) desc, n) into v_rows
    from unnest(core.home_b2b_row_kinds()) with ordinality t(r, n);

  return jsonb_build_object(
    'mode', case when v_own then 'own' else 'estimate' end,
    'category_order', v_groups, 'tile_order', v_tiles,
    'place_order', to_jsonb(coalesce(v_rows, core.home_b2b_row_kinds())),
    'order', v_order,
    'learned_at', bp.learned_at,
    'store_version', v_pkg->>'version');
end;
$$;

-- The standing order card: the business's next standing delivery still open to changes (at this shop first), with
-- its amount at today's prices; null when it has none.
create or replace function core.home_b2b_standing(p_uid uuid, p_store uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'store_id', s.store_id, 'store_name', (select name from public.stores where id = s.store_id),
                            'frequency', s.frequency, 'days', to_jsonb(s.days), 'month_day', s.month_day,
                            'date', d.day, 'closes_at', core.b2b_closes_at(d.day),
                            'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
                            'items', jsonb_array_length(core.standing_lines(s, d.day)),
                            'amount', core.standing_amount(s.store_id, core.standing_lines(s, d.day)),
                            'payment', s.payment, 'changed', d.changed)
    from public.standing_orders s
    cross join lateral (
      select g::date as day, (x.items is not null) as changed
        from generate_series(core.b2b_open_from(now()), core.b2b_open_from(now()) + 62, interval '1 day') g
        left join public.standing_order_days x on x.standing_order_id = s.id and x.on_date = g::date
       where core.standing_comes(s, g::date) and not coalesce(x.skipped, false) and x.order_id is null
       order by g limit 1) d
   where s.user_id = p_uid and s.status = 'active'
   order by (s.store_id = p_store) desc, d.day, s.created_at
   limit 1;
$$;

-- The business's package: its type's words, the standing order card, the day's arrangement (made now when there is
-- none for today, or its patterns were learnt since) and its own rows, read live. Login required; a B2B shop the
-- caller may see (0099); "nothing changed" when the version matches. RATION's people and a shop's own people get
-- the "other" type's words (they have no business profile).
create or replace function public.home_business(p_source text, p_have text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_store uuid;
  v_key text;
  s public.home_row_settings := core.home_rows();
  bz public.business_profiles;
  t public.b2b_type_profiles;
  bp public.b2b_business_patterns;
  a jsonb;
  v_built timestamptz;
  v_pkg jsonb;
  v_cats jsonb;
  v_items jsonb;
  v_ids uuid[];
  v_qty jsonb;
  v_one jsonb;
  v_one_label text;
  v_places jsonb := '[]'::jsonb;
  v_next date;
  v_body jsonb;
  v_version text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if coalesce(p_source, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from public.stores where id = p_source::uuid and kind = 'retailer')
     or not core.home_source_ok(p_source) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_store := p_source::uuid;
  v_key := 'b2b:' || p_source;
  select * into bz from public.business_profiles where user_id = v_uid;
  select * into t from public.b2b_type_profiles where business_type = coalesce(bz.business_type, 'other');

  -- Its patterns: learnt now when never learnt, or its delivered Business orders changed since (one came in).
  select * into bp from public.b2b_business_patterns where user_id = v_uid;
  if bp.user_id is null
     or bp.orders <> (select count(*) from public.orders o where o.user_id = v_uid and o.channel = 'b2b' and o.status = 'delivered'
                                                            and o.created_at >= now() - interval '400 days' and coalesce(o.delivered_at, o.created_at) <= now())
     or exists (select 1 from public.orders o where o.user_id = v_uid and o.channel = 'b2b' and o.status = 'delivered'
                                                and coalesce(o.delivered_at, o.created_at) > bp.learned_at and coalesce(o.delivered_at, o.created_at) <= now()) then
    perform core.b2b_learn(v_uid, now());
    select * into bp from public.b2b_business_patterns where user_id = v_uid;
  end if;

  perform core.home_store_current(p_source);
  v_pkg := (select body from public.home_store_packages where source = p_source);
  v_cats := coalesce(v_pkg->'categories', '[]'::jsonb);
  select arrangement, built_at into a, v_built from public.home_personal_packages where user_id = v_uid and source = v_key and built_on = core.ist_today();
  if a is null or (bp.learned_at is not null and (a->>'learned_at') is distinct from (to_jsonb(bp.learned_at) #>> '{}'))
     or (a->>'type') is distinct from t.business_type then
    a := core.home_b2b_arrange(v_uid, v_store, t.business_type) || jsonb_build_object('type', t.business_type);
    insert into public.home_personal_packages (user_id, source, arrangement, built_on, built_at)
    values (v_uid, v_key, a, core.ist_today(), now())
    on conflict (user_id, source) do update set arrangement = excluded.arrangement, built_on = excluded.built_on, built_at = excluded.built_at;
  end if;

  if a->>'mode' = 'own' then
    -- 7. Kitchen basics: its Buy again from Business orders only (0151), the items due soonest first, each at the
    --    quantity it bought last.
    select array_agg(x.product_id order by x.due nulls last, x.n), jsonb_object_agg(x.product_id, x.quantity)
      into v_ids, v_qty
      from (select ba.product_id, ba.last_quantity as quantity, ba.n,
                   (select min(ip.due_at) from public.b2b_item_patterns ip join public.products p on p.id = ba.product_id
                     where ip.user_id = v_uid and ip.status in ('waiting', 'open')
                       and ip.item_key = case when p.group_id is not null and exists (select 1 from public.product_groups g where g.id = p.group_id and g.status = 'ok')
                                              then 'g:' || p.group_id::text else 'p:' || p.id::text end) as due
              from public.b2b_buy_again(200) with ordinality ba(product_id, name, unit_label, image_url, times_ordered, last_ordered_at, last_quantity, n)) x;
    -- In one tap: what comes due before its next usual order day (its weekly pattern), else within a week.
    select min(d::date) into v_next
      from generate_series(core.ist_today() + 1, core.ist_today() + 7, interval '1 day') d
     where extract(isodow from d)::smallint = any (coalesce(bp.order_days, '{}'));
    select jsonb_agg(jsonb_build_object('id', z.pid, 'quantity', z.quantity) order by z.due), core.home_join_labels((array_agg(z.label order by z.due))[1:3])
      into v_one, v_one_label
      from (select distinct on (x.pid) x.pid, ip.last_quantity as quantity, ip.due_at as due,
                   coalesce((select g.phrase from public.notify_item_groups g where g.key = ip.group_key), lower((select p.name from public.products p where p.id = x.pid))) as label
              from public.b2b_item_patterns ip
              cross join lateral (select core.notify_item_product(v_store, ip.item_key, ip.product_id) as pid) x
             where ip.user_id = v_uid and ip.status in ('waiting', 'open') and x.pid is not null
               and ip.due_at <= ((coalesce(v_next, core.ist_today() + 7) + 1)::timestamp at time zone 'Asia/Kolkata')
             order by x.pid, ip.due_at) z;
  else
    -- Before its first delivered Business order: its type's staples at this shop, at the estimate's quantities.
    select array_agg(m.product_id order by m.n), jsonb_object_agg(m.product_id, m.quantity)
      into v_ids, v_qty
      from (select distinct on (m.product_id) m.* from core.b2b_profile_match(v_store, t.business_type) m order by m.product_id, m.n) m;
    select jsonb_agg(jsonb_build_object('id', m.product_id, 'quantity', m.quantity) order by m.n), core.home_join_labels((array_agg(m.label order by m.n))[1:3])
      into v_one, v_one_label
      from (select d.* from (select distinct on (m.product_id) m.* from core.b2b_profile_match(v_store, t.business_type) m
                               where m.every_days <= 7 order by m.product_id, m.n) d order by d.n limit 6) m;
  end if;
  v_items := (select coalesce(jsonb_agg(c || jsonb_build_object('quantity', least(greatest(coalesce((v_qty->>(c->>'id'))::int, 1), 1), (c->>'available')::int)) order by n), '[]'::jsonb)
                from jsonb_array_elements(core.discover_row(v_store, v_ids, 30)) with ordinality e(c, n));
  v_places := v_places || coalesce(jsonb_build_array(core.home_place('kitchen', 'Kitchen basics, a tap away.', null, v_items, '/buy-again', 1)), '[]');
  v_items := (select coalesce(jsonb_agg(c || jsonb_build_object('quantity', least(greatest(coalesce((o->>'quantity')::int, 1), 1), (c->>'available')::int)) order by n), '[]'::jsonb)
                from jsonb_array_elements(core.discover_row(v_store, array(select (o->>'id')::uuid from jsonb_array_elements(coalesce(v_one, '[]')) o), 8)) with ordinality e(c, n)
                join jsonb_array_elements(coalesce(v_one, '[]')) o on o->>'id' = c->>'id');
  v_places := v_places || coalesce(jsonb_build_array(core.home_place('one_tap', v_one_label, 'In one tap', v_items, null, 2)), '[]');

  v_body := jsonb_build_object(
    'format', 1, 'kind', 'business', 'source', p_source, 'day', core.ist_today(),
    'mode', a->>'mode',
    'business', case when bz.user_id is not null then jsonb_build_object(
                  'name', bz.business_name, 'type', bz.business_type, 'type_label', t.label,
                  'receiving_days', to_jsonb(bz.receiving_days), 'receiving_times', bz.receiving_times) end,
    'profile', jsonb_build_object(
      'type', t.business_type, 'label', t.label, 'noun', t.noun, 'estimate', true,
      'hero', jsonb_build_object('title', t.hero_title, 'line', t.hero_line, 'action_label', 'Take a look', 'action_link', t.hero_link,
                                 'tiles', (select coalesce(jsonb_agg(jsonb_build_object('label', x->>'label', 'link', x->>'link',
                                                                                        'image', (select c->>'image_url' from jsonb_array_elements(v_cats) c where c->>'slug' = x->>'image' limit 1))
                                                                     order by n), '[]'::jsonb)
                                             from jsonb_array_elements(t.hero_tiles) with ordinality e(x, n))),
      'chips', (select coalesce(jsonb_agg(jsonb_build_object('kind', 'type', 'label', x->>'label', 'link', x->>'link') order by n), '[]'::jsonb)
                  from jsonb_array_elements(t.chips) with ordinality e(x, n)),
      'hints', to_jsonb(t.hints), 'bulk_title', t.bulk_title),
    'standing', core.home_b2b_standing(v_uid, v_store),
    'category_order', coalesce(a->'category_order', '[]'::jsonb), 'tile_order', coalesce(a->'tile_order', '{}'::jsonb),
    'place_order', coalesce(a->'place_order', to_jsonb(core.home_b2b_row_kinds())), 'order', coalesce(a->'order', '{}'::jsonb),
    'places', (select coalesce(jsonb_agg(p order by n), '[]'::jsonb) from jsonb_array_elements(v_places) with ordinality e(p, n) where p <> 'null'::jsonb),
    'banners', (select coalesce(jsonb_agg(b order by n), '[]'::jsonb) from jsonb_array_elements(public.customer_banners(v_store, null)) with ordinality e(b, n)));
  v_version := left(md5(v_body::text), 16);
  if p_have is not null and p_have = v_version then
    return jsonb_build_object('unchanged', true, 'version', v_version);
  end if;
  return v_body || jsonb_build_object('version', v_version);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Console > Settings > Business Home (Console 1 = Console 2)
-- ---------------------------------------------------------------------------------------------
-- The settings, the nine profiles (each item with what it finds at a B2B shop, so an admin sees the estimate
-- working) and how many businesses are on their type's estimate or their own buying.
create or replace function public.admin_b2b_home(p_store uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid := coalesce(p_store, (select id from public.stores where kind = 'retailer' order by name, id limit 1));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' || jsonb_build_object('updated_by_name', (select full_name from public.profiles where id = s.updated_by))
                   from public.b2b_home_settings s where s.id),
    'store', (select jsonb_build_object('id', st.id, 'name', st.name) from public.stores st where st.id = v_store),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name) order by st.name) from public.stores st where st.kind = 'retailer'), '[]'::jsonb),
    'profiles', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
                   'estimate', true,
                   'updated_by_name', (select full_name from public.profiles where id = t.updated_by),
                   'businesses', (select count(*) from public.business_profiles bz where bz.business_type = t.business_type),
                   'found', case when v_store is not null then coalesce((select jsonb_agg(jsonb_build_object('n', m.n, 'product_id', m.product_id, 'quantity', m.quantity,
                                                                                                         'name', p.name, 'unit_label', p.unit_label) order by m.n)
                                                                         from core.b2b_profile_match(v_store, t.business_type) m join public.products p on p.id = m.product_id), '[]'::jsonb) end)
                 order by t.sort_order) from public.b2b_type_profiles t), '[]'::jsonb),
    'patterns', jsonb_build_object(
      'own', (select count(*) from public.b2b_business_patterns where orders > 0),
      'estimate', (select count(*) from public.business_profiles bz where not exists (select 1 from public.b2b_business_patterns bp where bp.user_id = bz.user_id and bp.orders > 0)),
      'items_own', (select count(*) from public.b2b_item_patterns where source = 'own'),
      'items_estimate', (select count(*) from public.b2b_item_patterns where source = 'estimate'),
      'weekly', (select count(*) from public.b2b_business_patterns where cardinality(order_days) > 0),
      'month_start', (select count(*) from public.b2b_business_patterns where month_start)));
end;
$$;

-- Save one type's profile (the whole profile: label, noun, hero_title, hero_line, hero_tiles, hero_link, chips,
-- hints, bulk_title, items). Refusals: FORBIDDEN, NOT_FOUND, BAD_PROFILE (the problems in plain words in the
-- error's detail, as a JSON list). Businesses of that type get their new Home from their next open.
create or replace function public.admin_set_b2b_profile(p_type text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_problems text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.b2b_type_profiles where business_type = p_type) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_problems := core.b2b_profile_problems(p);
  if char_length(btrim(coalesce(p->>'label', ''))) not between 2 and 60 then
    v_problems := v_problems || 'The type''s name: 2 to 60 letters.'::text;
  end if;
  if cardinality(v_problems) > 0 then
    raise exception 'BAD_PROFILE' using errcode = 'P0001', detail = to_jsonb(v_problems)::text;
  end if;
  update public.b2b_type_profiles set
    label = btrim(p->>'label'), noun = lower(btrim(p->>'noun')),
    hero_title = btrim(regexp_replace(p->>'hero_title', '\s+', ' ', 'g')),
    hero_line = nullif(btrim(regexp_replace(coalesce(p->>'hero_line', ''), '\s+', ' ', 'g')), ''),
    hero_tiles = (select coalesce(jsonb_agg(jsonb_build_object('label', btrim(x->>'label'), 'link', btrim(x->>'link'),
                                                               'image', nullif(btrim(coalesce(x->>'image', '')), '')) order by n), '[]'::jsonb)
                    from jsonb_array_elements(p->'hero_tiles') with ordinality e(x, n)),
    hero_link = coalesce(nullif(btrim(coalesce(p->>'hero_link', '')), ''), '/row/bulk'),
    chips = (select coalesce(jsonb_agg(jsonb_build_object('label', btrim(x->>'label'), 'link', btrim(x->>'link')) order by n), '[]'::jsonb)
               from jsonb_array_elements(p->'chips') with ordinality e(x, n)),
    hints = array(select btrim(h) from jsonb_array_elements_text(p->'hints') with ordinality e(h, n) order by n),
    bulk_title = btrim(regexp_replace(p->>'bulk_title', '\s+', ' ', 'g')),
    items = (select coalesce(jsonb_agg(jsonb_build_object(
               'label', btrim(x->>'label'),
               'words', (select jsonb_agg(lower(btrim(w)) order by k) from jsonb_array_elements_text(x->'words') with ordinality ww(w, k)),
               'amount', (x->>'amount')::numeric, 'unit', x->>'unit', 'every_days', (x->>'every_days')::int) order by n), '[]'::jsonb)
               from jsonb_array_elements(p->'items') with ordinality e(x, n)),
    updated_at = now(), updated_by = auth.uid()
   where business_type = p_type;
  -- The Homes of that type are arranged again at their next open.
  delete from public.home_personal_packages h
   where h.source like 'b2b:%' and h.arrangement->>'type' = p_type;
  return public.admin_b2b_home(null);
end;
$$;

-- Save the Business Home's settings (a patch). Refusals: FORBIDDEN, BAD_REQUEST, BAD_WORDS (the festival words fail
-- design guide section 8; the problems in the error's detail).
create or replace function public.admin_set_b2b_home_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_problems text[] := '{}';
  k text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  foreach k in array array['festival_title', 'festival_line', 'festival_banner'] loop
    if p ? k then
      v_problems := v_problems || array(select k || ': ' || w from unnest(core.notify_phrase_problems(p->>k, false)) w);
    end if;
  end loop;
  if cardinality(v_problems) > 0 then
    raise exception 'BAD_WORDS' using errcode = 'P0001', detail = to_jsonb(v_problems)::text;
  end if;
  begin
    update public.b2b_home_settings set
      bulk_min_g = coalesce((p->>'bulk_min_g')::int, bulk_min_g),
      bulk_line = coalesce(nullif(btrim(p->>'bulk_line'), ''), bulk_line),
      popular_min_orders = coalesce((p->>'popular_min_orders')::int, popular_min_orders),
      festival_title = coalesce(nullif(btrim(p->>'festival_title'), ''), festival_title),
      festival_line = coalesce(nullif(btrim(p->>'festival_line'), ''), festival_line),
      festival_banner = coalesce(nullif(btrim(p->>'festival_banner'), ''), festival_banner),
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return public.admin_b2b_home(null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Reminders for Business buyers (the notifier, 0143; still Off until the owner's lawyer check)
-- ---------------------------------------------------------------------------------------------
-- Which buyers a topic is for: households (as before) or businesses (business words, their own Business items).
alter table public.notify_topics add column audience text not null default 'household' check (audience in ('household', 'business'));
comment on column public.notify_topics.audience is 'Who the topic writes to (0154): household customers from their household buying, or business buyers from their own Business orders, in business words.';

insert into public.notify_topics (key, name, occasion, date_from, date_to, time_from, time_to, mentions, extra_words, opens, status, is_system, sort_order, audience) values
  ('b2b_store_news', 'Business: new stock at the shop', 'store_news', null, null, null, null, '{}', '{}', 'search', 'on', true, 110, 'business'),
  ('b2b_winter', 'Business: winter kitchens', 'dates', '12-01', '02-15', null, null, '{oil_ghee,sugar_salt,tea_coffee,dry_fruits}', '{}', 'search', 'on', true, 120, 'business'),
  ('b2b_festival', 'Business: festival orders', 'festival', null, null, null, null, '{}', '{}', 'search', 'on', true, 130, 'business')
on conflict (key) do nothing;

-- The starting sentences (written with this build under section 8, for the owner to approve): about the shop,
-- the season and the goods.
insert into public.notify_phrases (topic_id, body, source)
select t.id, v.body, 'seed'
  from (values
    ('b2b_store_news', 'Fresh stock of {items} came in at the shop today.'),
    ('b2b_store_news', 'New stock at the shop today, with {items} in bulk packs.'),
    ('b2b_winter', 'Winter kitchens run on ghee, jaggery and tea. All three are in at the shop.'),
    ('b2b_winter', 'Winter kitchen days. The shop has {items} in bulk packs.'),
    ('b2b_festival', '{festival} orders ahead? The shop has {items} in bulk packs.'),
    ('b2b_festival', '{festival} is on its way. The shop has festival stock in bulk packs.')
  ) v(topic, body)
  join public.notify_topics t on t.key = v.topic
on conflict do nothing;

-- The business buyers a reminder may reach: a customer login with the app, a business profile whose GSTIN passes
-- and a Business order (not cancelled) at a shop; the shop of its latest. The household Offers rule as
-- core.notify_audience (0146).
create or replace function core.notify_b2b_audience()
returns table (user_id uuid, store_id uuid) language sql stable security definer set search_path = public as $$
  select pr.id, (select o.store_id from public.orders o
                  where o.user_id = pr.id and o.channel = 'b2b' and o.status not in ('pending_payment', 'cancelled')
                  order by o.created_at desc limit 1)
    from public.profiles pr
    join public.business_profiles bz on bz.user_id = pr.id and public.gstin_valid(bz.gstin)
   where pr.role = 'customer' and exists (select 1 from public.push_tokens t where t.user_id = pr.id)
     and exists (select 1 from public.orders o where o.user_id = pr.id and o.channel = 'b2b' and o.status not in ('pending_payment', 'cancelled'))
     and (not (select s.skip_offers_off from public.notify_settings s where s.id)
          or coalesce((select np.offers from public.notification_prefs np where np.user_id = pr.id), 'off') <> 'off');
$$;

-- An Admin: a topic of its own writes to households or to businesses (the system topics keep theirs).
create or replace function public.admin_notifier_topic_audience(p_id uuid, p_audience text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.notify_admin_only();
  if p_audience not in ('household', 'business') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.notify_topics where id = p_id and is_system) then
    raise exception 'SYSTEM_TOPIC' using errcode = 'P0001';
  end if;
  update public.notify_topics set audience = p_audience, updated_by = auth.uid(), updated_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform core.notify_log('topic_audience', p_id, null, null, null, jsonb_build_object('audience', p_audience));
end;
$$;

-- The windows of Business items that opened or stopped since the last learning (as core.notify_refresh_status).
create or replace function core.b2b_refresh_status(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.b2b_item_patterns h
     set status = case when p_now > h.stops_at then 'stopped' when p_now >= h.window_opens_at then 'open' else 'waiting' end
   where h.status in ('waiting', 'open')
     and h.status <> case when p_now > h.stops_at then 'stopped' when p_now >= h.window_opens_at then 'open' else 'waiting' end;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The planner (latest 0146), with Business buyers: the topics whose audience is 'business' write to them from their
-- own learnt Business items (b2b_item_patterns, source 'own'); the household topics to households, as before.
-- One message at most per person and run, the least time between two, the shop's hours: as before.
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
      select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                   'opened', h.window_opens_at) order by h.due_at), '[]'::jsonb)
        into v_items
        from public.notify_habits h
        cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
       where h.user_id = c.user_id and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
         and x.pid is not null;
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
             group by d.dish_id, d.name
             order by count(*) desc, d.name limit 1;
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

-- The notifier's run (latest 0146): learns Business buyers too (every night with everyone; hourly the businesses
-- with a Business delivery since), and brings their windows up to date.
create or replace function public.run_notifier(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_learned integer;
  v_planned integer;
  v_posted integer := 0;
  v_batch jsonb;
  st public.notify_state%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_user uuid;
begin
  select * into st from public.notify_state where id;
  -- rv-notify (0146): learning every customer's 400 days of orders took about 8 ms a customer (80 s
  -- for 10,000) every hour, and grows with the history. Now: everyone once a night (02:00-05:00
  -- India time, or when a day and a half went by, or when the rules changed: learned_at is null), and
  -- hourly only the customers with a delivery since the last learning; the windows that opened or
  -- stopped since are brought up to date in one statement.
  if st.learned_at is null or st.full_learned_at is null or st.full_learned_at < p_now - interval '36 hours'
     or (v_local::time >= '02:00' and v_local::time < '05:00' and st.full_learned_at < p_now - interval '12 hours') then
    v_learned := core.notify_learn(null, p_now);
    -- b2bhome build (0154): Business buyers too, from their Business orders.
    v_learned := v_learned + core.b2b_learn(null, p_now);
    update public.notify_state set learned_at = p_now, full_learned_at = p_now where id;
  elsif st.learned_at < p_now - interval '1 hour' then
    v_learned := 0;
    -- An hour's margin: a delivery stamped just before the last learning may have been saved after it.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.notify_learn(v_user, p_now);
    end loop;
    -- b2bhome build (0154): the businesses with a Business delivery since, the same way.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.channel = 'b2b' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.b2b_learn(v_user, p_now);
    end loop;
    perform core.notify_refresh_status(p_now);
    perform core.b2b_refresh_status(p_now);
    update public.notify_state set learned_at = p_now where id;
  end if;
  v_planned := core.notify_plan(p_now);
  update public.notify_state set planned_at = p_now where id;
  loop
    with b as (
      select x.id from public.notify_sends x where x.status = 'queued' and x.posted_at is null order by x.planned_at limit 50
    ), u as (
      update public.notify_sends x set posted_at = now() from b where x.id = b.id
      returning x.id, x.user_id, x.title, x.body, x.opens
    )
    select jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'title', u.title, 'body', u.body, 'opens', u.opens)) into v_batch from u;
    exit when v_batch is null;
    perform core.notify_post(jsonb_build_object('type', 'NUDGE', 'sends', v_batch));
    v_posted := v_posted + jsonb_array_length(v_batch);
  end loop;
  return jsonb_build_object('learned', v_learned, 'planned', v_planned, 'posted', v_posted);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Who may call what (0062: nothing without a login unless on purpose; nothing new is open without one)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.b2b_home_settings(), core.b2b_profile_problems(jsonb), core.b2b_profile_match(uuid, text),
  core.b2b_item_save(uuid, text, text, uuid, integer, numeric[], timestamptz, numeric, integer, text, timestamptz, timestamptz),
  core.b2b_learn(uuid, timestamptz), core.home_b2b_store_body(uuid), core.home_b2b_row_kinds(), core.home_b2b_arrange(uuid, uuid, text),
  core.home_b2b_standing(uuid, uuid), core.notify_b2b_audience(), core.b2b_refresh_status(timestamptz)
  from public, anon, authenticated;

revoke execute on function public.home_business(text, text), public.admin_b2b_home(uuid), public.admin_set_b2b_profile(text, jsonb),
  public.admin_set_b2b_home_settings(jsonb), public.admin_notifier_topic_audience(uuid, text) from public, anon;
grant execute on function public.home_business(text, text), public.admin_b2b_home(uuid), public.admin_set_b2b_profile(text, jsonb),
  public.admin_set_b2b_home_settings(jsonb), public.admin_notifier_topic_audience(uuid, text) to authenticated, service_role;
