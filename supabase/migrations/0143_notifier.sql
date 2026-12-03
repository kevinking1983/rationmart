-- 0143: reminders that reach a closed phone, and Console > Admin > Notifications (build "notify",
-- 3 Dec 2026; owner's review point 1, with point 2: the monthly message in the first days of the
-- month for everyone).
--
-- 1. The estimate (a fixed-rule forecast: AI "serve" under the company rule; the Console labels its
--    learnt figures AI). Per customer and item (a product, or all sizes of one product group), from
--    their own delivered orders: 3 or more buys (a setting) give a usual gap, adjusted for pack size
--    (a 5 kg bag lasts five times a 1 kg one). The window opens 2 days (a setting) before the
--    estimated date and stays open until they buy the item; the buy resets it and the gap is learnt
--    again from the newest buys. After twice the usual gap (a setting) without a buy the item stops
--    (habit changed); the long gap is left out of the gaps, so the item is learnt again as soon as it
--    is bought again. core.notify_learn, kept in notify_habits; nothing here changes an order, a
--    price, stock or a person: it only opens and closes windows.
-- 2. The notifier (a scheduled job every 10 minutes, public.run_notifier). During a customer's open
--    window, a message whenever a natural occasion comes: new stock at their store for an item in
--    the window (store news), the morning, the weekend, a dated topic (the season), a festival
--    coming, a cooking idea (a dish from Catalogue > Dishes using a window item); and the monthly
--    message in the first days of the month for everyone (no window needed). Only topics an admin
--    has switched on, only approved sentences from the phrase library (each checked against design
--    guide section 8 by core.notify_phrase_problems; a trigger refuses any other), only while the
--    customer's store is open, only to phones with the app's push token. Pacing (no fixed daily
--    limit): at most N messages per occasion (1), a least time between two messages to one customer
--    (6 hours), never the same topic twice in a row, a customer's items grouped in one message.
--    Words that claim something ("Fresh rice and dals are in today") are used only when it is true:
--    the foods a phrase names must be in stock at the store (for store news: in today's new stock),
--    and {items} names only window items in stock there. Sent by notify-order (type NUDGE, its own
--    Android channel); it reports back what reached the phones (notify_sends_delivered). No
--    permission question and no Fewer / Stop buttons (owner's decision): the phone's own switch for
--    RationMart notifications remains. Off until an admin switches it on (Rules).
-- 3. A tap opens: a product message Search for its word with the customer's usual items first under
--    "Ready for you"; the month the smart monthly list (monthly_list_smart: their usual items and
--    amounts, leaving out what they bought recently, fitting the budget of their monthly plan,
--    "similar" swaps for items out of stock, seasonal extras apart, the total; the customer edits and
--    approves before anything reaches the cart); a festival its page; a cooking idea the dish; an
--    admin message what the admin chose. notify_opened records the tap.
-- 4. Console > Admin > Notifications (admins only; Console 1 = Console 2): overview, the topics (its
--    boundary), serving now, what it has learnt (totals only, never one customer's predictions),
--    adding a topic, AI suggestions of topics and phrases (feature notify_suggest: recorded in
--    ai_recommendations, split into notify_suggestions, each accepted, edited or rejected by an admin;
--    accepting adds it through the same function an admin uses, under that admin), the phrase
--    library, the rules (notify_settings, in the settings log as "notifier") and admin messages
--    (audience, destination, schedule; customers' store hours kept; logged under the admin).
--
-- New: notify_settings, notify_state, notify_item_groups, notify_topics, notify_phrases,
-- notify_habits, notify_sends, notify_admin_messages, notify_suggestions, notify_log; the functions
-- below. Added to an existing table: a row in ai_features (notify_suggest). A trigger on
-- ai_recommendations (notify_suggestions_split, new). Nothing existing is replaced.

-- ---------------------------------------------------------------------------------------------
-- 1. The rules (Console > Admin > Notifications > Rules)
-- ---------------------------------------------------------------------------------------------
create table public.notify_settings (
  id boolean primary key default true check (id),
  -- The sender's switch. Off until an admin switches it on (the estimate keeps learning meanwhile).
  is_on boolean not null default false,
  -- The window.
  min_buys integer not null default 3 check (min_buys between 2 and 10),
  window_days integer not null default 2 check (window_days between 0 and 14),
  habit_factor numeric(3, 1) not null default 2 check (habit_factor between 1.5 and 5),
  pack_adjust boolean not null default true,
  -- Pacing (no fixed daily limit).
  per_occasion integer not null default 1 check (per_occasion between 1 and 3),
  min_gap_hours integer not null default 6 check (min_gap_hours between 1 and 72),
  no_same_hook boolean not null default true,
  group_items boolean not null default true,
  -- When it may send.
  store_hours_only boolean not null default true,
  morning_from time not null default '07:00',
  morning_to time not null default '10:00',
  -- The weekend occasion: from this day and time to that day and time (0 = Sunday ... 6 = Saturday).
  weekend_from_dow integer not null default 5 check (weekend_from_dow between 0 and 6),
  weekend_from time not null default '17:00',
  weekend_to_dow integer not null default 0 check (weekend_to_dow between 0 and 6),
  weekend_to time not null default '12:00',
  month_days integer not null default 3 check (month_days between 1 and 7),
  festival_days integer not null default 10 check (festival_days between 1 and 30),
  -- The smart monthly list leaves out what was bought this recently (unless its window is open).
  monthly_recent_days integer not null default 14 check (monthly_recent_days between 3 and 30),
  -- Not decided (Account > Notifications still has "Offers and new arrivals"): off by default, so the
  -- owner's decision (no consent question of our own) holds; switched on, a customer who chose Offers:
  -- Off gets none of these messages.
  skip_offers_off boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (morning_from < morning_to)
);
insert into public.notify_settings (id) values (true) on conflict do nothing;
alter table public.notify_settings enable row level security;  -- no policies: the functions below
revoke all on table public.notify_settings from public, anon, authenticated;
grant select on table public.notify_settings to service_role;
create trigger log_setting_change after update on public.notify_settings
  for each row execute function core.log_setting_change('notifier');
comment on table public.notify_settings is 'The notifier''s rules (0143, Console > Admin > Notifications > Rules): the window, pacing and when it may send. Fixed rules the team sets, not AI.';

-- The job's own bookkeeping (kept apart so it never shows in the settings log).
create table public.notify_state (
  id boolean primary key default true check (id),
  learned_at timestamptz,
  planned_at timestamptz
);
insert into public.notify_state (id) values (true) on conflict do nothing;
alter table public.notify_state enable row level security;
revoke all on table public.notify_state from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Item groups: what a message may name ("rice and dals") and the word a tap searches for
-- ---------------------------------------------------------------------------------------------
create table public.notify_item_groups (
  key text primary key check (key ~ '^[a-z_]+$'),
  label text not null check (length(trim(label)) between 2 and 60),
  -- How {items} names it in a sentence ("rice", "oil and ghee").
  phrase text not null check (length(trim(phrase)) between 2 and 40),
  -- What a tap searches for.
  search_word text not null check (length(trim(search_word)) between 2 and 40),
  -- Words that, written in a phrase, mean the phrase names this group (then it must be in stock).
  words text[] not null default '{}',
  -- Shelves (and everything under them).
  category_slugs text[] not null default '{}',
  sort_order integer not null default 100
);
alter table public.notify_item_groups enable row level security;
revoke all on table public.notify_item_groups from public, anon, authenticated;
insert into public.notify_item_groups (key, label, phrase, search_word, words, category_slugs, sort_order) values
  ('rice', 'Rice', 'rice', 'rice', '{rice}', '{atta-rice-dal-rice,atta-rice-dal-local-rice}', 10),
  ('atta', 'Atta and flours', 'atta', 'atta', '{atta,flour,flours,besan,rava,sooji,maida}', '{atta-rice-dal-atta,atta-rice-dal-besan-sooji-maida,atta-rice-dal-millet-other-flours}', 20),
  ('dals', 'Dals and pulses', 'dals', 'dal', '{dal,dals,pulses,toor dal,moong,chana,rajma,chole}', '{atta-rice-dal-dal,atta-rice-dal-rajma-chole-others}', 30),
  ('oil_ghee', 'Oil and ghee', 'oil and ghee', 'oil', '{oil,ghee}', '{oil-ghee-masala-oil,oil-ghee-masala-desi-ghee,oil-ghee-masala-cow-ghee}', 40),
  ('spices', 'Spices and masala', 'spices', 'masala', '{spices,masala}', '{oil-ghee-masala-powdered-spices,oil-ghee-masala-whole-spices,oil-ghee-masala-gravy-mixes-pastes,oil-ghee-masala-herbs-seasoning}', 50),
  ('sugar_salt', 'Sugar, salt and jaggery', 'sugar and jaggery', 'sugar', '{sugar,salt,jaggery}', '{oil-ghee-masala-salt-sugar-jaggery}', 60),
  ('milk', 'Milk and curd', 'milk and curd', 'milk', '{milk,curd,yogurt}', '{dairy-bread-eggs-milk,dairy-bread-eggs-curd-yogurt}', 70),
  ('bread_eggs', 'Bread and eggs', 'bread and eggs', 'bread', '{bread,eggs,egg,pav}', '{dairy-bread-eggs-bread-pav,dairy-bread-eggs-eggs,chicken-meat-fish-eggs}', 80),
  ('dairy_more', 'Paneer, butter and batter', 'paneer and batter', 'paneer', '{paneer,butter,cheese,batter,dosa batter}', '{dairy-bread-eggs-paneer-tofu,dairy-bread-eggs-cheese-butter,dairy-bread-eggs-batter,instant-food-idli-dosa-batter}', 90),
  ('vegetables', 'Vegetables', 'vegetables', 'vegetables', '{vegetables,vegetable,veggies,greens,onions,tomatoes,drumsticks}', '{vegetables-fruits-fresh-vegetables,vegetables-fruits-coriander-others,vegetables-fruits-freshly-cut-sprouts,vegetables-fruits-seasonal}', 100),
  ('fruits', 'Fruits', 'fruits', 'fruits', '{fruits,fruit}', '{vegetables-fruits-fresh-fruits,vegetables-fruits-exotics}', 110),
  ('tea_coffee', 'Tea and coffee', 'tea and coffee', 'tea', '{tea,coffee}', '{tea-coffee-milk-drinks}', 120),
  ('breakfast', 'Oats, poha and cereals', 'breakfast basics', 'poha', '{breakfast,oats,poha,cereal,cereals,cornflakes}', '{dry-fruits-cereals-corn-flakes-kids-cereals,dry-fruits-cereals-muesli-granola,dry-fruits-cereals-oats-daliya,dry-fruits-cereals-vermicelli-poha,atta-rice-dal-poha-daliya-others}', 130),
  ('dry_fruits', 'Dry fruits and seeds', 'dry fruits', 'dry fruits', '{dry fruits,nuts,almonds,cashews,raisins,sesame,seeds}', '{dry-fruits-cereals-dry-fruits,dry-fruits-cereals-seeds,dry-fruits-cereals-dates}', 140),
  ('snacks', 'Snacks and biscuits', 'snacks and biscuits', 'snacks', '{snacks,biscuits,namkeen,chips}', '{chips-namkeen,bakery-biscuits}', 150),
  ('home_care', 'Home care', 'home care basics', 'detergent', '{detergent,cleaners,cleaning}', '{cleaners-repellents}', 160),
  ('personal_care', 'Personal care', 'personal care basics', 'soap', '{soap,shampoo,toothpaste}', '{bath-body,hair,skin-face}', 170)
on conflict (key) do nothing;

-- Each shelf's item group (the first group, in order, whose shelves hold it).
create or replace function core.notify_category_groups()
returns table (category_id uuid, group_key text) language sql stable security definer set search_path = public as $$
  select distinct on (cs.id) cs.id, g.key
    from public.notify_item_groups g
    cross join lateral unnest(g.category_slugs) sl
    cross join lateral core.category_subtree(sl) cs(id)
   order by cs.id, g.sort_order, g.key;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Topics: its boundary (Console > Notifications > What it knows)
-- ---------------------------------------------------------------------------------------------
create table public.notify_topics (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_]+$' and length(key) <= 60),
  name text not null check (length(trim(name)) between 2 and 60),
  -- store_news: new stock at the store for a window item; morning / weekend / month / festival: the
  -- occasions in the rules; cooking: a dish using a window item; dates: between two dates every year.
  occasion text not null check (occasion in ('store_news', 'morning', 'weekend', 'month', 'festival', 'cooking', 'dates')),
  date_from text check (date_from is null or date_from ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  date_to text check (date_to is null or date_to ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  -- A time of day (dates and cooking topics); empty: any time the store is open.
  time_from time,
  time_to time,
  -- The item groups it may mention; empty: any.
  mentions text[] not null default '{}',
  -- Seasonal extras for the smart monthly list while the topic is on (dates topics): product words.
  extra_words text[] not null default '{}',
  opens text not null check (opens in ('search', 'monthly', 'festival', 'dish')),
  status text not null default 'paused' check (status in ('on', 'paused')),
  is_system boolean not null default false,
  sort_order integer not null default 100,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (occasion <> 'dates' or (date_from is not null and date_to is not null)),
  check ((time_from is null) = (time_to is null)),
  check (time_from is null or time_from < time_to)
);
alter table public.notify_topics enable row level security;
revoke all on table public.notify_topics from public, anon, authenticated;
insert into public.notify_topics (key, name, occasion, date_from, date_to, time_from, time_to, mentions, extra_words, opens, status, is_system, sort_order) values
  ('store_news', 'Store news and new stock', 'store_news', null, null, null, null, '{}', '{}', 'search', 'on', true, 10),
  ('morning', 'Morning', 'morning', null, null, null, null, '{milk,bread_eggs,dairy_more,breakfast,tea_coffee,fruits}', '{}', 'search', 'on', true, 20),
  ('weekend', 'Weekend', 'weekend', null, null, null, null, '{vegetables,rice,atta,dals,oil_ghee,spices,dairy_more,fruits,sugar_salt}', '{}', 'search', 'on', true, 30),
  ('month', 'Month', 'month', null, null, null, null, '{}', '{}', 'monthly', 'on', true, 40),
  ('winter', 'Season: Winter kitchen', 'dates', '12-01', '02-15', null, null, '{oil_ghee,sugar_salt,dry_fruits,tea_coffee}', '{jaggery,sesame,ghee,almonds}', 'search', 'on', true, 50),
  ('festival', 'Festival', 'festival', null, null, null, null, '{}', '{}', 'festival', 'on', true, 60),
  ('cooking', 'Cooking idea', 'cooking', null, null, '16:00', '19:30', '{vegetables,dals,rice,atta,dairy_more,spices,oil_ghee}', '{}', 'dish', 'on', true, 70)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 4. The section 8 check (design guide: messages we start are indirect and neutral)
-- ---------------------------------------------------------------------------------------------
-- The problems with a sentence, in plain words; none means it passes. p_admin: an admin message,
-- which alone may mention a price or an offer.
create or replace function core.notify_phrase_problems(p_body text, p_admin boolean default false)
returns text[] language plpgsql immutable set search_path = pg_catalog as $$
declare
  v text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
  l text;
  bare text;
  v_out text[] := '{}';
  w text;
begin
  if v = '' then
    return array['Write a sentence.'];
  end if;
  l := lower(v);
  bare := regexp_replace(v, '\{[a-z]+\}', '', 'g');
  if char_length(v) > 110 then
    v_out := v_out || 'Too long: one short sentence (110 characters at most).'::text;
  end if;
  if position('!' in v) > 0 then
    v_out := v_out || 'No exclamation marks.'::text;
  end if;
  if bare ~ '[A-Z]{2,}' then
    v_out := v_out || 'No capitals for emphasis.'::text;
  end if;
  if (select count(*) from regexp_matches(v, '[.?]+(\s|$)', 'g')) > 2 then
    v_out := v_out || 'Keep it to one short sentence (two at most, like "New month, fresh shelves. ...").'::text;
  end if;
  if v !~ '[.?]$' then
    v_out := v_out || 'End with a full stop or a question mark.'::text;
  end if;
  for w in select m[1] from regexp_matches(v, '\{([^}]*)\}', 'g') m loop
    if w not in ('items', 'festival', 'dish') then
      v_out := v_out || format('Unknown word in curly brackets: {%s}. Use {items}, {festival} or {dish}.', w);
    end if;
  end loop;
  -- About the person's habits.
  foreach w in array array['you usually', 'usually buy', 'you always', 'you often', 'you buy', 'you bought', 'you ordered',
                           'your usual', 'your regular', 'we noticed', 'we see you', 'based on your', 'your orders', 'your last order',
                           'your history', 'top-up', 'top up', 'topup', 'running out', 'running low', 'run out', 'ran out',
                           'restock', 'reorder', 'time to order'] loop
    if l ~ ('(^|[^a-z])' || w || '($|[^a-z])') then
      v_out := v_out || format('"%s" talks about the person''s habits.', w);
    end if;
  end loop;
  -- Pressure.
  foreach w in array array['hurry', 'last chance', 'only today', 'today only', 'don''t miss', 'dont miss', 'do not miss', 'limited time',
                           'ends soon', 'ending soon', 'before it goes', 'before it''s gone', 'while stocks last', 'act now', 'order now',
                           'buy now', 'right now', 'grab', 'rush', 'final call', 'last few', 'selling fast'] loop
    if l ~ ('(^|[^a-z])' || w || '($|[^a-z])') then
      v_out := v_out || format('"%s" is a pressure word.', w);
    end if;
  end loop;
  -- Guilt.
  foreach w in array array['we miss you', 'miss you', 'haven''t ordered', 'have not ordered', 'haven''t seen you', 'been a while',
                           'it''s been', 'forgot', 'forgotten', 'where have you been'] loop
    if l ~ ('(^|[^a-z])' || w || '($|[^a-z])') then
      v_out := v_out || format('"%s" makes the person feel guilty.', w);
    end if;
  end loop;
  -- Counts of days.
  if l ~ '\d+\s*(day|days|week|weeks|month|months|hour|hours)([^a-z]|$)'
     or l ~ '(^|[^a-z])(one|two|three|four|five|six|seven|eight|nine|ten|few)\s+(more\s+)?(day|days|weeks)([^a-z]|$)'
     or l ~ '(days|weeks) (left|ago|since)' then
    v_out := v_out || 'No counts of days.'::text;
  end if;
  -- Prices and offers: only an admin's own message.
  if not coalesce(p_admin, false)
     and (position('₹' in l) > 0 or l ~ '(^|[^a-z])rs\.?\s*\d' or l ~ '\d+\s*%'
          or l ~ '(^|[^a-z])(offer|offers|discount|discounts|sale|cashback|coupon|coupons|free|cheap|cheaper|deal|deals|price|prices)($|[^a-z])') then
    v_out := v_out || 'Only an admin message may mention a price or an offer.'::text;
  end if;
  return v_out;
end;
$$;
revoke execute on function core.notify_phrase_problems(text, boolean) from public, anon, authenticated;

-- The item groups a sentence names ("Fresh rice and dals are in today." -> rice, dals).
create or replace function core.notify_phrase_groups(p_body text)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct g.key order by g.key), '{}')
    from public.notify_item_groups g
   where exists (select 1 from unnest(g.words) w
                  where lower(regexp_replace(coalesce(p_body, ''), '\{[a-z]+\}', ' ', 'g')) ~ ('(^|[^a-z])' || lower(w) || '($|[^a-z])'));
$$;

-- Admins: the check as the Console shows it while typing.
create or replace function public.notify_phrase_check(p_body text, p_admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v := core.notify_phrase_problems(p_body, p_admin);
  return jsonb_build_object('ok', cardinality(v) = 0, 'problems', to_jsonb(v), 'names', to_jsonb(core.notify_phrase_groups(p_body)));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The phrase library: only these sentences are ever sent
-- ---------------------------------------------------------------------------------------------
create table public.notify_phrases (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.notify_topics (id) on delete cascade,
  body text not null,
  -- The item groups it names (worked out from the words; they must be in stock when it is sent).
  names text[] not null default '{}',
  status text not null default 'approved' check (status in ('approved', 'retired')),
  -- owner: the owner's approved examples (2 Dec 2026); seed: written with this build in the same tone;
  -- admin: typed by an admin; ai: an AI suggestion an admin accepted (added under that admin).
  source text not null default 'admin' check (source in ('owner', 'seed', 'admin', 'ai')),
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  retired_by uuid references public.profiles (id) on delete set null,
  retired_at timestamptz
);
create index notify_phrases_topic_idx on public.notify_phrases (topic_id) where status = 'approved';
create unique index notify_phrases_one_body on public.notify_phrases (topic_id, lower(body)) where status = 'approved';
alter table public.notify_phrases enable row level security;
revoke all on table public.notify_phrases from public, anon, authenticated;

-- No sentence that fails section 8 can be stored as approved, whichever way it comes in.
create or replace function core.notify_phrases_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.body := btrim(regexp_replace(new.body, '\s+', ' ', 'g'));
  if new.status = 'approved' and cardinality(core.notify_phrase_problems(new.body, false)) > 0 then
    raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
  end if;
  new.names := core.notify_phrase_groups(new.body);
  return new;
end;
$$;
create trigger notify_phrases_check before insert or update of body, status on public.notify_phrases
  for each row execute function core.notify_phrases_check();

insert into public.notify_phrases (topic_id, body, source)
select t.id, v.body, v.source
  from (values
    ('month', 'New month, fresh shelves. Monthly essentials are ready to deliver.', 'owner'),
    ('store_news', 'Fresh rice and dals are in today.', 'owner'),
    ('weekend', 'Getting ready for the weekend? Your kitchen basics are a tap away.', 'owner'),
    ('weekend', 'Weekend cooking plans? Fresh vegetables and basics are in.', 'owner'),
    ('month', 'Month start, full shelves. Kitchen basics are ready to deliver.', 'seed'),
    ('month', 'A new month in the kitchen. The monthly list is ready to check.', 'seed'),
    ('store_news', 'Fresh stock of {items} came in today.', 'seed'),
    ('store_news', 'New stock came in today, with fresh {items}.', 'seed'),
    ('store_news', 'Fresh vegetables came in this morning.', 'seed'),
    ('morning', 'Good morning. Milk, bread and eggs are in.', 'seed'),
    ('morning', 'Good morning. The shelves have fresh {items} today.', 'seed'),
    ('morning', 'A fresh start to the day. Breakfast basics are a tap away.', 'seed'),
    ('weekend', 'Weekend cooking plans? The shelves have fresh {items}.', 'seed'),
    ('weekend', 'A slow weekend morning? Kitchen basics are a tap away.', 'seed'),
    ('winter', 'Cold mornings call for ghee and jaggery. Both are in.', 'seed'),
    ('winter', 'Winter kitchen days. The shelves have {items}.', 'seed'),
    ('festival', '{festival} is coming up. The festive list is ready to plan.', 'seed'),
    ('festival', '{festival} is on its way. The festive basics are a tap away.', 'seed'),
    ('cooking', '{dish} tonight? The shelves have fresh {items}.', 'seed'),
    ('cooking', 'How about {dish} tonight? The shelves have the {items} for it.', 'seed')
  ) v(topic, body, source)
  join public.notify_topics t on t.key = v.topic
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- 6. The estimate: per customer and item, from their own repeat buys
-- ---------------------------------------------------------------------------------------------
-- An item: all sizes of one product group (once the owner said OK), else the product itself.
create table public.notify_habits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_key text not null check (item_key ~ '^[gp]:[0-9a-f-]{36}$'),
  -- The size they bought last (shown first under "Ready for you").
  product_id uuid references public.products (id) on delete set null,
  group_key text references public.notify_item_groups (key) on update cascade on delete set null,
  buys integer not null,
  -- learning: fewer buys than the rule needs; waiting: before the window; open: in the window;
  -- stopped: twice the usual gap went by without a buy (habit changed).
  status text not null check (status in ('learning', 'waiting', 'open', 'stopped')),
  usual_gap_days numeric(8, 2),
  last_bought_at timestamptz not null,
  last_amount numeric not null,
  due_at timestamptz,
  window_opens_at timestamptz,
  stops_at timestamptz,
  -- When the item last came back after a stop (bought again: learnt again).
  relearned_at timestamptz,
  -- Whether the last buy came while its window was open (null: not learnt then).
  last_in_window boolean,
  learned_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
create index notify_habits_open_idx on public.notify_habits (window_opens_at) where status in ('waiting', 'open');
alter table public.notify_habits enable row level security;  -- never read by the apps; the Console sees totals only
revoke all on table public.notify_habits from public, anon, authenticated;
comment on table public.notify_habits is 'The notifier''s estimate per customer and item (0143): a fixed-rule forecast from their own repeat buys (AI "serve"). Totals only in the Console.';

create or replace function core.notify_median(p numeric[])
returns numeric language sql immutable set search_path = pg_catalog as $$
  select percentile_cont(0.5) within group (order by x)::numeric from unnest(p) x;
$$;

-- One item's estimate from its buys (the rates are days per amount bought, or days when pack size is
-- not counted; the newest six make the usual gap, so a change of rhythm is learnt).
create or replace function core.notify_habit_save(p_user uuid, p_key text, p_group text, p_product uuid, p_buys integer,
                                                  p_rates numeric[], p_at timestamptz, p_amount numeric, p_relearned timestamptz,
                                                  p_in_window boolean, p_now timestamptz, p_run timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_n integer := coalesce(cardinality(p_rates), 0);
  v_gap numeric;
  v_due timestamptz;
  v_opens timestamptz;
  v_stops timestamptz;
  v_status text := 'learning';
begin
  select * into s from public.notify_settings where id;
  if v_n >= s.min_buys - 1 then
    v_gap := greatest(1, core.notify_median(p_rates[greatest(1, v_n - 5):v_n]) * case when s.pack_adjust then p_amount else 1 end);
    v_due := p_at + make_interval(secs => v_gap * 86400);
    v_opens := v_due - make_interval(days => s.window_days);
    v_stops := p_at + make_interval(secs => s.habit_factor * v_gap * 86400);
    v_status := case when p_now > v_stops then 'stopped' when p_now >= v_opens then 'open' else 'waiting' end;
  end if;
  insert into public.notify_habits (user_id, item_key, product_id, group_key, buys, status, usual_gap_days, last_bought_at, last_amount,
                                    due_at, window_opens_at, stops_at, relearned_at, last_in_window, learned_at)
  values (p_user, p_key, p_product, p_group, p_buys, v_status, round(v_gap, 2), p_at, p_amount, v_due, v_opens, v_stops, p_relearned, p_in_window, p_run)
  on conflict (user_id, item_key) do update set
    product_id = excluded.product_id, group_key = excluded.group_key, buys = excluded.buys, status = excluded.status,
    usual_gap_days = excluded.usual_gap_days, last_bought_at = excluded.last_bought_at, last_amount = excluded.last_amount,
    due_at = excluded.due_at, window_opens_at = excluded.window_opens_at, stops_at = excluded.stops_at,
    relearned_at = excluded.relearned_at, last_in_window = excluded.last_in_window, learned_at = excluded.learned_at;
end;
$$;

-- Learns every customer's items (p_user null) or one customer's, as of p_now. Delivered orders of the
-- last 400 days (not B2B); buys of one item on the same day count once. Returns the items learnt.
create or replace function core.notify_learn(p_user uuid default null, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  r record;
  v_run timestamptz := clock_timestamp();
  v_user uuid;
  v_key text;
  v_group text;
  v_product uuid;
  v_at timestamptz;
  v_amount numeric;
  v_rates numeric[];
  v_buys integer;
  v_relearned timestamptz;
  v_in_window boolean;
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
             p.id as product_id, cg.group_key,
             oi.quantity * coalesce((select pk.amount from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1), 1) as amount
        from public.orders o
        join public.profiles pr on pr.id = o.user_id and pr.role = 'customer'
        join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
        join public.products p on p.id = oi.product_id
        left join public.product_groups g on g.id = p.group_id and g.status = 'ok'
        left join cg on cg.category_id = p.category_id
       where o.status = 'delivered' and coalesce(o.channel, 'ten_min') <> 'b2b'
         and coalesce(o.delivered_at, o.created_at) <= p_now and o.created_at >= p_now - interval '400 days'
         and (p_user is null or o.user_id = p_user)
    )
    select l.user_id, l.item_key, min(l.at) as at, sum(l.amount) as amount,
           (array_agg(l.product_id order by l.amount desc))[1] as product_id,
           (array_agg(l.group_key order by l.group_key nulls last))[1] as group_key
      from lines l
     group by l.user_id, l.item_key, l.order_id
     order by l.user_id, l.item_key, min(l.at)
  loop
    if v_key is null or r.user_id <> v_user or r.item_key <> v_key then
      if v_key is not null then
        perform core.notify_habit_save(v_user, v_key, v_group, v_product, v_buys, v_rates, v_at, v_amount, v_relearned, v_in_window, p_now, v_run);
        v_n := v_n + 1;
      end if;
      v_user := r.user_id; v_key := r.item_key; v_group := r.group_key; v_product := r.product_id;
      v_at := r.at; v_amount := r.amount; v_rates := '{}'; v_buys := 1; v_relearned := null; v_in_window := null;
      continue;
    end if;
    v_gap := extract(epoch from r.at - v_at) / 86400.0;
    if v_gap < 0.5 then
      -- The same day: one buy.
      v_amount := v_amount + r.amount;
      v_product := r.product_id;
      continue;
    end if;
    v_rate := v_gap / case when s.pack_adjust then greatest(v_amount, 0.0001) else 1 end;
    if cardinality(v_rates) >= s.min_buys - 1 then
      v_expected := core.notify_median(v_rates[greatest(1, cardinality(v_rates) - 5):cardinality(v_rates)])
                    * case when s.pack_adjust then v_amount else 1 end;
      if v_gap > s.habit_factor * v_expected then
        -- The habit had changed (stopped); this buy brings it back. The long gap is not a usual gap.
        v_relearned := r.at;
        v_in_window := false;
      else
        v_in_window := v_gap >= v_expected - s.window_days;
        v_rates := v_rates || v_rate;
      end if;
    else
      v_rates := v_rates || v_rate;
      v_in_window := null;
    end if;
    v_buys := v_buys + 1;
    v_at := r.at;
    v_amount := r.amount;
    v_product := r.product_id;
    v_group := coalesce(r.group_key, v_group);
  end loop;
  if v_key is not null then
    perform core.notify_habit_save(v_user, v_key, v_group, v_product, v_buys, v_rates, v_at, v_amount, v_relearned, v_in_window, p_now, v_run);
    v_n := v_n + 1;
  end if;
  -- Items with no buy left in the period are forgotten.
  delete from public.notify_habits h where (p_user is null or h.user_id = p_user) and h.learned_at < v_run;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. What it sends, admin messages, AI suggestions and the admins' log
-- ---------------------------------------------------------------------------------------------
create table public.notify_admin_messages (
  id uuid primary key default gen_random_uuid(),
  body text not null check (length(body) between 2 and 160),
  -- The audience: every customer, narrowed by a store's area, a section and buyers of a category.
  audience text not null default 'all' check (audience in ('all', 'store', 'section', 'category')),
  store_id uuid references public.stores (id) on delete set null,
  section text check (section in ('ten_min', 'two_day')),
  category_id uuid references public.categories (id) on delete set null,
  -- Where a tap opens: {kind: search|category|product|festival|dish|monthly|home, ...}.
  opens jsonb not null default '{"kind": "home"}',
  send_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'cancelled')),
  reach integer not null default 0,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  finished_at timestamptz
);
alter table public.notify_admin_messages enable row level security;
revoke all on table public.notify_admin_messages from public, anon, authenticated;

create table public.notify_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid references public.stores (id) on delete set null,
  topic_id uuid references public.notify_topics (id) on delete set null,
  admin_message_id uuid references public.notify_admin_messages (id) on delete set null,
  phrase_id uuid references public.notify_phrases (id) on delete set null,
  -- The topic's key, or "admin": never the same hook twice in a row.
  hook text not null,
  -- The natural occasion ("morning:2026-12-03", "weekend:2026-12-04", "month:2026-12").
  occasion text not null,
  item_keys text[] not null default '{}',
  product_ids uuid[] not null default '{}',
  title text not null,
  body text not null,
  opens jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'dropped')),
  planned_at timestamptz not null default now(),
  posted_at timestamptz,
  sent_at timestamptz,
  devices integer,
  opened_at timestamptz,
  error text
);
create index notify_sends_user_idx on public.notify_sends (user_id, planned_at desc);
create index notify_sends_planned_idx on public.notify_sends (planned_at);
create index notify_sends_queued_idx on public.notify_sends (planned_at) where status = 'queued';
create index notify_sends_message_idx on public.notify_sends (admin_message_id) where admin_message_id is not null;
alter table public.notify_sends enable row level security;
revoke all on table public.notify_sends from public, anon, authenticated;

create table public.notify_suggestions (
  id uuid primary key default gen_random_uuid(),
  recommendation_id uuid not null references public.ai_recommendations (id) on delete cascade,
  kind text not null check (kind in ('topic', 'phrase')),
  topic_id uuid references public.notify_topics (id) on delete cascade,
  -- A new topic: {name, date_from, date_to, time_from, time_to, mentions, opens}.
  topic jsonb,
  phrase text not null,
  why text,
  -- The section 8 check, worked out when the suggestion came in (a failing one cannot be accepted as it is).
  problems text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited', 'rejected')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  result_topic_id uuid references public.notify_topics (id) on delete set null,
  result_phrase_id uuid references public.notify_phrases (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.notify_suggestions enable row level security;
revoke all on table public.notify_suggestions from public, anon, authenticated;

create table public.notify_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid references public.profiles (id) on delete set null,
  action text not null,
  topic_id uuid references public.notify_topics (id) on delete set null,
  phrase_id uuid references public.notify_phrases (id) on delete set null,
  message_id uuid references public.notify_admin_messages (id) on delete set null,
  suggestion_id uuid references public.notify_suggestions (id) on delete set null,
  detail jsonb
);
alter table public.notify_log enable row level security;
revoke all on table public.notify_log from public, anon, authenticated;

create or replace function core.notify_log(p_action text, p_topic uuid default null, p_phrase uuid default null, p_message uuid default null,
                                           p_suggestion uuid default null, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notify_log (admin_id, action, topic_id, phrase_id, message_id, suggestion_id, detail)
  values (auth.uid(), p_action, p_topic, p_phrase, p_message, p_suggestion, p_detail);
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Helpers: the customer's store, its hours, what is in stock
-- ---------------------------------------------------------------------------------------------
-- The store of the customer's latest order (B2B left out).
create or replace function core.notify_customer_store(p_user uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select o.store_id from public.orders o
   where o.user_id = p_user and o.status not in ('pending_payment', 'cancelled') and coalesce(o.channel, 'ten_min') <> 'b2b'
   order by o.created_at desc limit 1;
$$;

-- Open at that moment: by its hours, not closed now, not paused, not on a holiday (India day).
create or replace function core.notify_store_open(p_store uuid, p_at timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at, p_at) = 'open'
           and (s.paused_until is null or s.paused_until <= p_at)
           and not exists (select 1 from public.store_holidays h where h.store_id = s.id and h.day = (p_at at time zone 'Asia/Kolkata')::date)
      from public.stores s where s.id = p_store), false);
$$;

-- The product an item is shown as at a store: the size bought last when it is in stock, else the
-- nearest size in stock; null when none is.
create or replace function core.notify_item_product(p_store uuid, p_key text, p_usual uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select p.id
    from public.inventory i
    join public.products p on p.id = i.product_id
   where i.store_id = p_store and i.listed and public.available(i) > 0 and p.is_active and p.orderable and not p.is_basin
     and case when left(p_key, 2) = 'g:' then p.group_id = substr(p_key, 3)::uuid else p.id = substr(p_key, 3)::uuid end
   order by (p.id = p_usual) desc,
            abs(coalesce(p.size_amount, 0) - coalesce((select u.size_amount from public.products u where u.id = p_usual), 0)), p.price
   limit 1;
$$;

-- Today (India day) between two dates of the year ("12-01" to "02-15" runs over the new year).
create or replace function core.notify_in_dates(p_day date, p_from text, p_to text)
returns boolean language sql immutable as $$
  select case when p_from is null or p_to is null then false
              when p_from <= p_to then to_char(p_day, 'MM-DD') between p_from and p_to
              else to_char(p_day, 'MM-DD') >= p_from or to_char(p_day, 'MM-DD') <= p_to end;
$$;

-- "rice", "dals", "oil and ghee" -> "rice, dals, oil and ghee"; "rice", "dals" -> "rice and dals".
create or replace function core.notify_join(p_words text[])
returns text language plpgsql immutable as $$
declare
  v text[] := array(select w from unnest(p_words) with ordinality t(w, o) order by (position(' and ' in w) > 0), o);
  n integer := coalesce(cardinality(v), 0);
begin
  if n = 0 then return ''; end if;
  if n = 1 then return v[1]; end if;
  return array_to_string(v[1:n - 1], ', ') || case when position(' and ' in v[n]) > 0 then ', ' else ' and ' end || v[n];
end;
$$;

-- The sentence with its words filled in, each sentence starting with a capital.
create or replace function core.notify_fill(p_body text, p_items text, p_festival text, p_dish text)
returns text language plpgsql immutable as $$
declare
  v text := p_body;
  m text[];
begin
  v := replace(v, '{items}', coalesce(p_items, ''));
  v := replace(v, '{festival}', coalesce(p_festival, ''));
  v := replace(v, '{dish}', lower(coalesce(p_dish, '')));
  v := btrim(regexp_replace(v, '\s+', ' ', 'g'));
  v := upper(left(v, 1)) || substr(v, 2);
  loop
    m := regexp_match(v, '^(.*?[.?] )([a-z])(.*)$');
    exit when m is null;
    v := m[1] || upper(m[2]) || m[3];
  end loop;
  return v;
end;
$$;

-- What the customer bought after opening a message: the first order within 24 hours of the tap with
-- one of its items (any order for a message without items); its total, or null. A plain count, not
-- a claim that the message caused the order.
create or replace function core.notify_bought_after(p_user uuid, p_opened timestamptz, p_items text[])
returns bigint language sql stable security definer set search_path = public as $$
  select o.total
    from public.orders o
   where p_opened is not null and o.user_id = p_user and o.created_at between p_opened and p_opened + interval '24 hours'
     and o.status not in ('pending_payment', 'cancelled')
     and (coalesce(cardinality(p_items), 0) = 0 or exists (
           select 1 from public.order_items oi join public.products p on p.id = oi.product_id
            where oi.order_id = o.id
              and ((p.group_id is not null and 'g:' || p.group_id::text = any (p_items)) or 'p:' || p.id::text = any (p_items))))
   order by o.created_at limit 1;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. The notifier: who gets which message now
-- ---------------------------------------------------------------------------------------------
-- The customers a message may reach (app installed and the phone allows it: a push token), with
-- their store; p_store, p_section and p_category narrow it (null: any).
create or replace function core.notify_audience(p_store uuid default null, p_section text default null, p_category uuid default null)
returns table (user_id uuid, store_id uuid) language sql stable security definer set search_path = public as $$
  with c as (
    select pr.id as user_id, core.notify_customer_store(pr.id) as store_id
      from public.profiles pr
     where pr.role = 'customer' and exists (select 1 from public.push_tokens t where t.user_id = pr.id)
       and (not (select s.skip_offers_off from public.notify_settings s where s.id)
            or coalesce((select np.offers from public.notification_prefs np where np.user_id = pr.id), 'weekly') <> 'off')
  )
  select c.user_id, c.store_id from c
   where c.store_id is not null
     and (p_store is null or c.store_id = p_store)
     and (p_section is null or exists (select 1 from public.orders o where o.user_id = c.user_id and o.channel = p_section
                                          and o.status = 'delivered' and o.created_at > now() - interval '180 days'))
     and (p_category is null or exists (
           select 1 from public.orders o join public.order_items oi on oi.order_id = o.id join public.products p on p.id = oi.product_id
            where o.user_id = c.user_id and o.status = 'delivered' and o.created_at > now() - interval '180 days'
              and p.category_id in (select core.category_subtree((select cat.slug from public.categories cat where cat.id = p_category)))));
$$;

-- Plans the messages due at p_now and queues them (notify_sends, status queued); returns how many.
-- Admin messages first (store hours kept, pacing not applied: an admin chose to send them), then one
-- message at most per customer: the topic that applies now and was used least recently for them.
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
      from core.notify_audience(m.store_id, m.section, m.category_id) a
     where (not s.store_hours_only or core.notify_store_open(a.store_id, p_now))
       and not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id);
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
    update public.notify_admin_messages
       set status = case when exists (select 1 from core.notify_audience(m.store_id, m.section, m.category_id) a
                                        where not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id))
                         then 'sending' else 'sent' end,
           finished_at = case when exists (select 1 from core.notify_audience(m.store_id, m.section, m.category_id) a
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

  for c in select a.user_id, a.store_id from core.notify_audience() a loop
    continue when s.store_hours_only and not core.notify_store_open(c.store_id, p_now);
    select * into v_last from public.notify_sends x
     where x.user_id = c.user_id and x.status in ('queued', 'sent') order by x.planned_at desc limit 1;
    continue when v_last.id is not null and v_last.planned_at > p_now - make_interval(hours => s.min_gap_hours);

    -- The open window items, in stock at the store, the soonest due first.
    select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                 'opened', h.window_opens_at) order by h.due_at), '[]'::jsonb)
      into v_items
      from public.notify_habits h
      cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
     where h.user_id = c.user_id and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
       and x.pid is not null;
    v_store_groups := array(select g.group_key from notify_tmp_store_groups g where g.store_id = c.store_id);
    v_best := null;

    for t in select * from public.notify_topics tp where tp.status = 'on' order by tp.sort_order, tp.key loop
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
            end,
            p_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The job (every 10 minutes; a fixed schedule the team controls, not AI): learn hourly, plan, then hand
-- the queued messages to notify-order, which pushes them and reports back.
create or replace function public.run_notifier(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_learned integer;
  v_planned integer;
  v_posted integer := 0;
  v_batch jsonb;
begin
  if coalesce((select learned_at from public.notify_state where id), '-infinity') < p_now - interval '1 hour' then
    v_learned := core.notify_learn(null, p_now);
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

-- notify-order (service key): what reached the phones. [{id, devices, error}]
create or replace function public.notify_sends_delivered(p_results jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.notify_sends x
     set status = case when coalesce((r->>'devices')::integer, 0) > 0 then 'sent' else 'failed' end,
         sent_at = now(), devices = coalesce((r->>'devices')::integer, 0), error = left(nullif(r->>'error', ''), 300)
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
   where x.id = (r->>'id')::uuid and x.status = 'queued';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_notifier_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-notifier', '*/10 * * * *', 'select public.run_notifier()');
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-notifier', '*/10 * * * *', 'select public.run_notifier()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 10. The customer's side: a tap, and the smart monthly list
-- ---------------------------------------------------------------------------------------------
-- A tap on one of their messages: noted once; returns where it opens (and its items for "Ready for you").
create or replace function public.notify_opened(p_send_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.notify_sends%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  update public.notify_sends set opened_at = coalesce(opened_at, now())
   where id = p_send_id and user_id = auth.uid()
  returning * into v;
  if v.id is null then
    return null;
  end if;
  return v.opens || jsonb_build_object('send_id', v.id, 'products', to_jsonb(v.product_ids));
end;
$$;

-- A product in stock at the store: its price there (null when not in stock).
create or replace function core.notify_price_here(p_store uuid, p_product uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(i.price_override, p.price)
    from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = p_store and i.product_id = p_product and i.listed and public.available(i) > 0
     and p.is_active and p.orderable and not p.is_basin and core.has_photo(p.images);
$$;

-- The smart monthly list (what the month's message opens, and For you's "Take a look"): the customer's
-- usual items and amounts (their saved monthly list for the section, else what they bought in at
-- least two of the last three months), leaving out what they bought recently (unless its window is
-- open), a "similar" item in stock for one that is out of stock (another size first, else the same
-- shelf), within the budget of their monthly plan, seasonal extras apart (not in the total). Fixed
-- rules, not AI; nothing reaches the cart until the customer approves it on the screen.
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
     order by b.n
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
      if v_pick is null then
        select p.id into v_pick
          from public.inventory i join public.products p on p.id = i.product_id
         where i.store_id = p_store_id and p.category_id = r.category_id and p.id <> r.product_id and not (p.id = any (v_used))
           and i.listed and public.available(i) > 0 and p.is_active and p.orderable and not p.is_basin and core.has_photo(p.images)
         order by (p.unit_label = r.unit_label) desc,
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
     order by coalesce(i.price_override, p.price), p.name limit 1;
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
-- 11. Console > Admin > Notifications (admins only; Console 1 = Console 2)
-- ---------------------------------------------------------------------------------------------
create or replace function core.notify_admin_only()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- Sent, opened and bought after, for a set of messages (a plain count).
create or replace function core.notify_counts(p_sends uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
           'sent', count(*) filter (where x.status = 'sent'),
           'opened', count(*) filter (where x.opened_at is not null),
           'bought', count(b.total),
           'sales', coalesce(sum(b.total), 0))
    from public.notify_sends x
    cross join lateral (select core.notify_bought_after(x.user_id, x.opened_at, x.item_keys) as total) b
   where x.id = any (p_sends);
$$;

-- Everything the page shows apart from the figures by date: the rules, topics, phrases, item groups,
-- suggestions, admin messages and the log.
create or replace function public.admin_notifier()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_week timestamptz := now() - interval '7 days';
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform core.notify_admin_only();
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' || jsonb_build_object('updated_by_name', (select full_name from public.profiles where id = s.updated_by))
                   from public.notify_settings s where s.id),
    'state', (select to_jsonb(st) - 'id' from public.notify_state st where st.id),
    'item_groups', coalesce((select jsonb_agg(to_jsonb(g) order by g.sort_order, g.key) from public.notify_item_groups g), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
                 'phrases', (select count(*) from public.notify_phrases p where p.topic_id = t.id and p.status = 'approved'),
                 'example', (select p.body from public.notify_phrases p where p.topic_id = t.id and p.status = 'approved' order by p.created_at, p.id limit 1),
                 'week', core.notify_counts(array(select x.id from public.notify_sends x where x.topic_id = t.id and x.planned_at >= v_week)),
                 'created_by_name', (select full_name from public.profiles where id = t.created_by))
               order by t.sort_order, t.name) from public.notify_topics t), '[]'::jsonb),
    'phrases', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object(
                 'added_by_name', (select full_name from public.profiles where id = p.added_by),
                 'retired_by_name', (select full_name from public.profiles where id = p.retired_by),
                 'week_sent', (select count(*) from public.notify_sends x where x.phrase_id = p.id and x.status = 'sent' and x.planned_at >= v_week),
                 'week_opened', (select count(*) from public.notify_sends x where x.phrase_id = p.id and x.opened_at is not null and x.planned_at >= v_week),
                 'ever_sent', exists (select 1 from public.notify_sends x where x.phrase_id = p.id))
               order by p.status, p.created_at, p.id) from public.notify_phrases p), '[]'::jsonb),
    'suggestions', coalesce((select jsonb_agg(to_jsonb(sg) || jsonb_build_object(
                 'topic_name', (select name from public.notify_topics where id = sg.topic_id),
                 'decided_by_name', (select full_name from public.profiles where id = sg.decided_by),
                 'service_version', (select r.service_version from public.ai_recommendations r where r.id = sg.recommendation_id))
               order by (sg.status = 'pending') desc, sg.created_at desc)
               from public.notify_suggestions sg where sg.status = 'pending' or sg.decided_at > now() - interval '30 days'), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object(
                 'created_by_name', (select full_name from public.profiles where id = m.created_by),
                 'cancelled_by_name', (select full_name from public.profiles where id = m.cancelled_by),
                 'store_name', (select name from public.stores where id = m.store_id),
                 'category_name', (select name from public.categories where id = m.category_id),
                 'counts', core.notify_counts(array(select x.id from public.notify_sends x where x.admin_message_id = m.id)))
               order by m.send_at desc) from (select * from public.notify_admin_messages order by send_at desc limit 50) m), '[]'::jsonb),
    'festival', (select jsonb_build_object('id', f.id, 'name', f.name, 'day', fd.day)
                   from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
                  where f.active and fd.day >= v_day order by fd.day limit 1),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'admin_name', (select full_name from public.profiles where id = l.admin_id),
                                                         'topic_name', (select name from public.notify_topics where id = l.topic_id), 'detail', l.detail) order by l.at desc)
                       from (select * from public.notify_log order by at desc limit 30) l), '[]'::jsonb));
end;
$$;

-- Overview, for India days p_from to p_to (both included), a store and a topic (null: all).
create or replace function public.admin_notifier_overview(p_from date, p_to date, p_store uuid default null, p_topic uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date - 6)::timestamp) at time zone 'Asia/Kolkata';
  v_to timestamptz := ((coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date) + 1)::timestamp) at time zone 'Asia/Kolkata';
  v_ids uuid[];
begin
  perform core.notify_admin_only();
  v_ids := array(select x.id from public.notify_sends x
                  where x.planned_at >= v_from and x.planned_at < v_to and (p_store is null or x.store_id = p_store)
                    and (p_topic is null or x.topic_id = p_topic));
  return jsonb_build_object(
    'totals', core.notify_counts(v_ids) || jsonb_build_object(
       'in_window', (select count(distinct h.user_id) from public.notify_habits h
                      where h.status in ('waiting', 'open') and h.window_opens_at <= now() and now() <= h.stops_at
                        and (p_store is null or core.notify_customer_store(h.user_id) = p_store)),
       'phones', (select count(distinct t.user_id) from public.push_tokens t join public.profiles pr on pr.id = t.user_id and pr.role = 'customer'
                   where p_store is null or core.notify_customer_store(t.user_id) = p_store),
       'admin_messages', (select count(distinct x.admin_message_id) from public.notify_sends x where x.id = any (v_ids) and x.admin_message_id is not null)),
    'by_topic', coalesce((select jsonb_agg(jsonb_build_object('topic_id', t.id, 'name', t.name, 'key', t.key, 'occasion', t.occasion)
                                   || core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.topic_id = t.id))
                                   order by t.sort_order, t.name)
                            from public.notify_topics t where p_topic is null or t.id = p_topic), '[]'::jsonb),
    'admin', core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.admin_message_id is not null)),
    'back_in_stock', (select count(*) from public.stock_alerts a where a.back_at >= v_from and a.back_at < v_to and (p_store is null or a.store_id = p_store)),
    'by_store', coalesce((select jsonb_agg(jsonb_build_object('store_id', st.id, 'name', st.name, 'kind', st.kind, 'opens_at', st.opens_at, 'closes_at', st.closes_at,
                                   'in_window', (select count(distinct h.user_id) from public.notify_habits h
                                                  where h.status in ('waiting', 'open') and h.window_opens_at <= now() and now() <= h.stops_at
                                                    and core.notify_customer_store(h.user_id) = st.id),
                                   -- Admin messages that waited for the store to open (a quarter of an hour or more).
                                   'held', (select count(*) from public.notify_sends x join public.notify_admin_messages m on m.id = x.admin_message_id
                                             where x.id = any (v_ids) and x.store_id = st.id and x.planned_at > m.send_at + interval '15 minutes'))
                                   || core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.store_id = st.id))
                                   order by st.name)
                            from public.stores st
                           where coalesce(st.kind, '') <> 'retailer' and (p_store is null or st.id = p_store)
                             and exists (select 1 from public.notify_sends x where x.id = any (v_ids) and x.store_id = st.id)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'sent', d.sent, 'opened', d.opened) order by d.day)
                        from (select (x.planned_at at time zone 'Asia/Kolkata')::date as day,
                                     count(*) filter (where x.status = 'sent') as sent, count(*) filter (where x.opened_at is not null) as opened
                                from public.notify_sends x where x.id = any (v_ids) group by 1) d), '[]'::jsonb));
end;
$$;

-- Serving now: counts only, never a name.
create or replace function public.admin_notifier_serving(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_now timestamptz := now();
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_today timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v_next jsonb := '[]'::jsonb;
  t public.notify_topics%rowtype;
  v_at timestamptz;
  v_local timestamp;
  v_wk timestamp;
  w record;
begin
  perform core.notify_admin_only();
  select * into s from public.notify_settings where id;
  drop table if exists pg_temp.notify_tmp_windows;
  create temp table notify_tmp_windows on commit drop as
    select h.user_id, core.notify_customer_store(h.user_id) as store_id, array_agg(distinct h.group_key) filter (where h.group_key is not null) as groups,
           count(*) as items
      from public.notify_habits h
     where h.status in ('waiting', 'open') and h.window_opens_at <= v_now and v_now <= h.stops_at
     group by h.user_id;
  delete from notify_tmp_windows where store_id is null or (p_store is not null and store_id <> p_store);
  -- When each topic next applies (today or within a day); store news waits for new stock.
  for t in select * from public.notify_topics tp where tp.status = 'on' order by tp.sort_order loop
    v_local := v_now at time zone 'Asia/Kolkata';
    v_at := case t.occasion
      when 'morning' then case when v_local::time < s.morning_to then greatest(v_now, (v_day + s.morning_from) at time zone 'Asia/Kolkata')
                               else ((v_day + 1) + s.morning_from) at time zone 'Asia/Kolkata' end
      when 'month' then case when extract(day from v_day) <= s.month_days then v_now end
      when 'festival' then case when exists (select 1 from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
                                              where f.active and fd.day between v_day and v_day + s.festival_days) then v_now end
      when 'dates' then case when core.notify_in_dates(v_day, t.date_from, t.date_to)
                             then greatest(v_now, coalesce((v_day + t.time_from) at time zone 'Asia/Kolkata', v_now)) end
      when 'cooking' then case when t.time_from is null then v_now
                               when v_local::time < t.time_to then greatest(v_now, (v_day + t.time_from) at time zone 'Asia/Kolkata')
                               else ((v_day + 1) + t.time_from) at time zone 'Asia/Kolkata' end
      else null end;
    if t.occasion = 'weekend' then
      v_wk := (v_day - ((extract(dow from v_day)::integer - s.weekend_from_dow + 7) % 7)) + s.weekend_from;
      v_at := case when v_wk at time zone 'Asia/Kolkata' <= v_now
                     and v_now < ((v_wk::date + ((s.weekend_to_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_to) at time zone 'Asia/Kolkata' then v_now
                   when (v_wk + interval '7 days') at time zone 'Asia/Kolkata' <= v_now + interval '1 day' then (v_wk + interval '7 days') at time zone 'Asia/Kolkata'
                   when v_wk at time zone 'Asia/Kolkata' > v_now and v_wk at time zone 'Asia/Kolkata' <= v_now + interval '1 day' then v_wk at time zone 'Asia/Kolkata'
              end;
    end if;
    continue when t.occasion <> 'store_news' and (v_at is null or v_at > v_now + interval '1 day');
    for w in
      select st.id, st.name, count(*) as customers,
             (select array_agg(distinct gk) from notify_tmp_windows w2 cross join unnest(w2.groups) gk
               where w2.store_id = st.id and (cardinality(t.mentions) = 0 or gk = any (t.mentions))) as groups
        from notify_tmp_windows nw join public.stores st on st.id = nw.store_id
       where t.occasion = 'month' or cardinality(t.mentions) = 0 or nw.groups && t.mentions
       group by st.id, st.name
       order by st.name
    loop
      v_next := v_next || jsonb_build_object('at', v_at, 'topic', t.name, 'topic_key', t.key, 'store_id', w.id, 'store', w.name,
                  'customers', w.customers,
                  'groups', coalesce((select jsonb_agg(g.label order by g.sort_order) from public.notify_item_groups g where g.key = any (w.groups)), '[]'::jsonb),
                  'phrase', (select p.body from public.notify_phrases p where p.topic_id = t.id and p.status = 'approved' order by p.created_at, p.id limit 1),
                  'status', case when not s.is_on then 'paused'
                                 when t.occasion = 'store_news' then 'waiting_stock'
                                 when s.store_hours_only and not core.notify_store_open(w.id, coalesce(v_at, v_now)) then 'held'
                                 else 'scheduled' end);
    end loop;
  end loop;
  return jsonb_build_object(
    'on', s.is_on,
    'windows_customers', (select count(*) from notify_tmp_windows),
    'windows_items', (select coalesce(sum(items), 0) from notify_tmp_windows),
    'sent_today', (select count(*) from public.notify_sends x where x.status = 'sent' and x.planned_at >= v_today and (p_store is null or x.store_id = p_store)),
    'opened_today', (select count(*) from public.notify_sends x where x.opened_at is not null and x.planned_at >= v_today and (p_store is null or x.store_id = p_store)),
    'queued', (select count(*) from public.notify_sends x where x.status = 'queued' and (p_store is null or x.store_id = p_store)),
    'held', (select count(*) from notify_tmp_windows nw where s.store_hours_only and not core.notify_store_open(nw.store_id, v_now)),
    'next', v_next);
end;
$$;

-- What it has learnt: totals only (never one customer's predictions).
create or replace function public.admin_notifier_learnt()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := (date_trunc('month', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
begin
  perform core.notify_admin_only();
  return jsonb_build_object(
    'service', 'notify-estimate, version 1',
    'customers', (select count(distinct user_id) from public.notify_habits where status <> 'learning'),
    'habits', (select count(*) from public.notify_habits where status <> 'learning'),
    'learning', (select count(*) from public.notify_habits where status = 'learning'),
    'open', (select count(*) from public.notify_habits where status in ('waiting', 'open') and window_opens_at <= now() and now() <= stops_at),
    'in_window_30', (select jsonb_build_object('yes', count(*) filter (where last_in_window), 'of', count(*))
                       from public.notify_habits where last_in_window is not null and last_bought_at > now() - interval '30 days'),
    'stopped_month', (select count(*) from public.notify_habits where stops_at >= v_month and stops_at <= now() and status = 'stopped'),
    'relearned_month', (select count(*) from public.notify_habits where relearned_at >= v_month),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'label', g.label, 'habits', x.habits, 'median_gap', x.median_gap, 'open', x.open,
                                                          'in_window_yes', x.yes, 'in_window_of', x.of_, 'stopped_month', x.stopped, 'relearned_month', x.relearned)
                                       order by g.sort_order)
                          from public.notify_item_groups g
                          join (select h.group_key,
                                       count(*) filter (where h.status <> 'learning') as habits,
                                       round(core.notify_median(array_agg(h.usual_gap_days) filter (where h.usual_gap_days is not null))) as median_gap,
                                       count(*) filter (where h.status in ('waiting', 'open') and h.window_opens_at <= now() and now() <= h.stops_at) as open,
                                       count(*) filter (where h.last_in_window and h.last_bought_at > now() - interval '30 days') as yes,
                                       count(*) filter (where h.last_in_window is not null and h.last_bought_at > now() - interval '30 days') as of_,
                                       count(*) filter (where h.status = 'stopped' and h.stops_at >= v_month) as stopped,
                                       count(*) filter (where h.relearned_at >= v_month) as relearned
                                  from public.notify_habits h where h.group_key is not null group by h.group_key) x on x.group_key = g.key
                         where x.habits > 0), '[]'::jsonb));
end;
$$;

-- The rules. Unknown keys are ignored; values out of range are refused (BAD_RULES).
create or replace function public.admin_notifier_save_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.notify_settings%rowtype;
begin
  perform core.notify_admin_only();
  begin
    select * into v from jsonb_populate_record((select s from public.notify_settings s where s.id), p_rules);
    update public.notify_settings set
      is_on = v.is_on, min_buys = v.min_buys, window_days = v.window_days, habit_factor = v.habit_factor, pack_adjust = v.pack_adjust,
      per_occasion = v.per_occasion, min_gap_hours = v.min_gap_hours, no_same_hook = v.no_same_hook, group_items = v.group_items,
      store_hours_only = v.store_hours_only, morning_from = v.morning_from, morning_to = v.morning_to,
      weekend_from_dow = v.weekend_from_dow, weekend_from = v.weekend_from, weekend_to_dow = v.weekend_to_dow, weekend_to = v.weekend_to,
      month_days = v.month_days, festival_days = v.festival_days, monthly_recent_days = v.monthly_recent_days, skip_offers_off = v.skip_offers_off,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation
            or invalid_datetime_format or datetime_field_overflow then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  -- The window rules changed: learn again now, so the Console's figures follow at once.
  if p_rules ?| array['min_buys', 'window_days', 'habit_factor', 'pack_adjust'] then
    perform core.notify_learn(null, now());
    update public.notify_state set learned_at = now() where id;
  end if;
  return public.admin_notifier();
end;
$$;

-- Adds an approved sentence to a topic, under the admin (an AI suggestion accepted comes this way too).
create or replace function public.admin_notifier_add_phrase(p_topic uuid, p_body text, p_suggestion uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_rec uuid := (select recommendation_id from public.notify_suggestions where id = p_suggestion);
begin
  perform core.notify_admin_only();
  if not exists (select 1 from public.notify_topics where id = p_topic) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if cardinality(core.notify_phrase_problems(p_body, false)) > 0 then
    raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.notify_phrases where topic_id = p_topic and status = 'approved'
               and lower(body) = lower(btrim(regexp_replace(p_body, '\s+', ' ', 'g')))) then
    raise exception 'PHRASE_EXISTS' using errcode = 'P0001';
  end if;
  insert into public.notify_phrases (topic_id, body, source, recommendation_id, added_by)
  values (p_topic, p_body, case when p_suggestion is null then 'admin' else 'ai' end, v_rec, auth.uid())
  returning id into v_id;
  perform core.notify_log('phrase_added', p_topic, v_id, null, p_suggestion, jsonb_build_object('body', p_body));
  return v_id;
end;
$$;

-- Edits a sentence: one never sent is changed in place; one already sent is retired and the new
-- wording added (so the figures stay with the words that were sent).
create or replace function public.admin_notifier_edit_phrase(p_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  p public.notify_phrases%rowtype;
  v_id uuid;
begin
  perform core.notify_admin_only();
  select * into p from public.notify_phrases where id = p_id and status = 'approved';
  if p.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if cardinality(core.notify_phrase_problems(p_body, false)) > 0 then
    raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.notify_sends where phrase_id = p_id) then
    update public.notify_phrases set status = 'retired', retired_by = auth.uid(), retired_at = now() where id = p_id;
    insert into public.notify_phrases (topic_id, body, source, added_by) values (p.topic_id, p_body, 'admin', auth.uid()) returning id into v_id;
  else
    update public.notify_phrases set body = p_body, updated_by = auth.uid(), updated_at = now() where id = p_id;
    v_id := p_id;
  end if;
  perform core.notify_log('phrase_edited', p.topic_id, v_id, null, null, jsonb_build_object('before', p.body, 'after', p_body));
  return v_id;
end;
$$;

create or replace function public.admin_notifier_retire_phrase(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.notify_phrases%rowtype;
begin
  perform core.notify_admin_only();
  update public.notify_phrases set status = 'retired', retired_by = auth.uid(), retired_at = now()
   where id = p_id and status = 'approved' returning * into p;
  if p.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform core.notify_log('phrase_retired', p.topic_id, p.id, null, null, jsonb_build_object('body', p.body));
end;
$$;

-- A topic: a new one (dates every year, starts paused, with its first sentences) or a change to one.
-- p: {name, date_from, date_to, time_from, time_to, mentions, extra_words, opens}.
create or replace function public.admin_notifier_save_topic(p_id uuid, p jsonb, p_phrases text[] default '{}', p_suggestion uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  t public.notify_topics%rowtype;
  v_id uuid := p_id;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_mentions text[] := array(select jsonb_array_elements_text(coalesce(p->'mentions', '[]'::jsonb)));
  v_words text[] := array(select lower(btrim(w)) from jsonb_array_elements_text(coalesce(p->'extra_words', '[]'::jsonb)) w where btrim(w) <> '');
  v_body text;
  v_key text;
begin
  perform core.notify_admin_only();
  if length(v_name) not between 2 and 60 or exists (select 1 from unnest(v_mentions) m where not exists (select 1 from public.notify_item_groups g where g.key = m)) then
    raise exception 'BAD_TOPIC' using errcode = 'P0001';
  end if;
  foreach v_body in array coalesce(p_phrases, '{}') loop
    if cardinality(core.notify_phrase_problems(v_body, false)) > 0 then
      raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
    end if;
  end loop;
  begin
    if p_id is null then
      if coalesce(cardinality(p_phrases), 0) = 0 then
        raise exception 'PHRASE_NEEDED' using errcode = 'P0001';
      end if;
      v_key := left(trim(both '_' from regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g')), 40);
      v_key := coalesce(nullif(v_key, ''), 'topic');
      if exists (select 1 from public.notify_topics where key = v_key) then
        v_key := v_key || '_' || substr(md5(gen_random_uuid()::text), 1, 6);
      end if;
      insert into public.notify_topics (key, name, occasion, date_from, date_to, time_from, time_to, mentions, extra_words, opens, status, created_by, updated_by)
      values (v_key, v_name, 'dates', nullif(p->>'date_from', ''), nullif(p->>'date_to', ''), nullif(p->>'time_from', '')::time, nullif(p->>'time_to', '')::time,
              v_mentions, v_words, coalesce(nullif(p->>'opens', ''), 'search'), 'paused', auth.uid(), auth.uid())
      returning id into v_id;
      foreach v_body in array p_phrases loop
        perform public.admin_notifier_add_phrase(v_id, v_body, p_suggestion);
      end loop;
      perform core.notify_log('topic_added', v_id, null, null, p_suggestion, p);
    else
      select * into t from public.notify_topics where id = p_id;
      if t.id is null then
        raise exception 'NOT_FOUND' using errcode = 'P0001';
      end if;
      -- A built-in topic keeps its occasion and where a tap opens; its name, foods, dates and times can change.
      update public.notify_topics set
        name = v_name,
        date_from = case when t.occasion = 'dates' then coalesce(nullif(p->>'date_from', ''), t.date_from) else null end,
        date_to = case when t.occasion = 'dates' then coalesce(nullif(p->>'date_to', ''), t.date_to) else null end,
        time_from = case when t.occasion in ('dates', 'cooking') then nullif(p->>'time_from', '')::time else null end,
        time_to = case when t.occasion in ('dates', 'cooking') then nullif(p->>'time_to', '')::time else null end,
        mentions = case when t.occasion = 'month' then '{}' else v_mentions end,
        extra_words = case when p ? 'extra_words' then v_words else t.extra_words end,
        opens = case when t.is_system then t.opens else coalesce(nullif(p->>'opens', ''), t.opens) end,
        updated_by = auth.uid(), updated_at = now()
       where id = p_id;
      perform core.notify_log('topic_changed', p_id, null, null, null, jsonb_build_object('before', to_jsonb(t) - 'id', 'after', p));
    end if;
  exception when check_violation or invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
    raise exception 'BAD_TOPIC' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.admin_notifier_topic_status(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.notify_admin_only();
  if p_on and not exists (select 1 from public.notify_phrases where topic_id = p_id and status = 'approved') then
    raise exception 'PHRASE_NEEDED' using errcode = 'P0001';
  end if;
  update public.notify_topics set status = case when p_on then 'on' else 'paused' end, updated_by = auth.uid(), updated_at = now() where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform core.notify_log(case when p_on then 'topic_on' else 'topic_paused' end, p_id);
end;
$$;

-- An admin's decision on an AI suggestion. Accept and Edit add it through the admin's own functions
-- (under that admin); a phrase that fails the section 8 check cannot be accepted as it is.
create or replace function public.admin_notifier_decide(p_id uuid, p_decision text, p_phrase text default null, p_topic jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  sg public.notify_suggestions%rowtype;
  v_phrase text;
  v_topic uuid;
  v_phrase_id uuid;
begin
  perform core.notify_admin_only();
  select * into sg from public.notify_suggestions where id = p_id for update;
  if sg.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if sg.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_decision not in ('accepted', 'edited', 'rejected') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_decision <> 'rejected' then
    v_phrase := case when p_decision = 'edited' then coalesce(nullif(btrim(p_phrase), ''), sg.phrase) else sg.phrase end;
    if cardinality(core.notify_phrase_problems(v_phrase, false)) > 0 then
      raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
    end if;
    if sg.kind = 'phrase' then
      v_phrase_id := public.admin_notifier_add_phrase(sg.topic_id, v_phrase, sg.id);
      v_topic := sg.topic_id;
    else
      v_topic := public.admin_notifier_save_topic(null, case when p_decision = 'edited' and p_topic is not null then p_topic else sg.topic end, array[v_phrase], sg.id);
    end if;
  end if;
  update public.notify_suggestions set status = p_decision, decided_by = auth.uid(), decided_at = now(),
         result_topic_id = case when kind = 'topic' then v_topic end, result_phrase_id = v_phrase_id
   where id = p_id;
  perform core.notify_log('suggestion_' || p_decision, v_topic, v_phrase_id, null, p_id, jsonb_build_object('phrase', coalesce(v_phrase, sg.phrase)));
  -- The AI record: decided once every suggestion in it is.
  if not exists (select 1 from public.notify_suggestions where recommendation_id = sg.recommendation_id and status = 'pending') then
    update public.ai_recommendations r
       set status = case when exists (select 1 from public.notify_suggestions x where x.recommendation_id = r.id and x.status = 'edited') then 'edited'
                         when exists (select 1 from public.notify_suggestions x where x.recommendation_id = r.id and x.status = 'accepted') then 'accepted'
                         else 'rejected' end,
           decided_by = auth.uid(), decided_at = now()
     where r.id = sg.recommendation_id and r.status = 'pending';
  end if;
  return jsonb_build_object('topic_id', v_topic, 'phrase_id', v_phrase_id);
end;
$$;

-- Admin messages: how many phones the audience reaches now.
create or replace function public.admin_notifier_reach(p_store uuid default null, p_section text default null, p_category uuid default null)
returns integer language plpgsql stable security definer set search_path = public as $$
begin
  perform core.notify_admin_only();
  return (select count(*) from core.notify_audience(p_store, p_section, p_category));
end;
$$;

-- An admin message, after the confirmation box. p: {body, audience, store_id, section, category_id,
-- opens: {kind, q?, slug?, festival_id?, dish_id?}, send_at (null: now)}. Logged under the admin.
create or replace function public.admin_notifier_send_message(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(regexp_replace(coalesce(p->>'body', ''), '\s+', ' ', 'g'));
  v_opens jsonb := coalesce(p->'opens', '{"kind": "home"}'::jsonb);
  v_kind text := v_opens->>'kind';
  v_at timestamptz;
  v_id uuid;
  v_store uuid := nullif(p->>'store_id', '')::uuid;
  v_section text := nullif(p->>'section', '');
  v_category uuid := nullif(p->>'category_id', '')::uuid;
begin
  perform core.notify_admin_only();
  if cardinality(core.notify_phrase_problems(v_body, true)) > 0 then
    raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
  end if;
  if v_kind is null or v_kind not in ('search', 'category', 'product', 'festival', 'dish', 'monthly', 'home')
     or (v_kind = 'search' and length(btrim(coalesce(v_opens->>'q', ''))) < 2)
     or (v_kind in ('category', 'product') and coalesce(v_opens->>'slug', '') = '')
     or (v_kind = 'festival' and not exists (select 1 from public.festivals where id::text = v_opens->>'festival_id'))
     or (v_kind = 'dish' and not exists (select 1 from public.dishes where id::text = v_opens->>'dish_id')) then
    raise exception 'BAD_DESTINATION' using errcode = 'P0001';
  end if;
  begin
    v_at := coalesce(nullif(p->>'send_at', '')::timestamptz, now());
  exception when others then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if v_at < now() - interval '5 minutes' or v_at > now() + interval '60 days' then
    raise exception 'BAD_TIME' using errcode = 'P0001';
  end if;
  insert into public.notify_admin_messages (body, audience, store_id, section, category_id, opens, send_at, reach, created_by)
  values (v_body, coalesce(nullif(p->>'audience', ''), 'all'), v_store, v_section, v_category,
          jsonb_strip_nulls(jsonb_build_object('kind', v_kind, 'q', nullif(btrim(v_opens->>'q'), ''), 'slug', v_opens->>'slug',
                                               'festival_id', v_opens->>'festival_id', 'dish_id', v_opens->>'dish_id', 'label', v_opens->>'label')),
          v_at, (select count(*) from core.notify_audience(v_store, v_section, v_category)), auth.uid())
  returning id into v_id;
  perform core.notify_log(case when v_at > now() + interval '1 minute' then 'message_scheduled' else 'message_sent' end, null, null, v_id, null,
                          jsonb_build_object('body', v_body, 'send_at', v_at));
  return v_id;
end;
$$;

-- A scheduled message can be cancelled until it starts going out.
create or replace function public.admin_notifier_cancel_message(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.notify_admin_only();
  update public.notify_admin_messages set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now()
   where id = p_id and status = 'scheduled';
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform core.notify_log('message_cancelled', null, null, p_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. AI suggestions to widen it (feature notify_suggest; nothing is added without an admin)
-- ---------------------------------------------------------------------------------------------
-- The AI plan (0097): local only, the text model; off until an admin switches it on.
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, local_model, daily_allowance, notes) values
  ('notify_suggest', 'Notifications: topic and phrase ideas',
   'In Console > Admin > Notifications, suggests new topics and sentences for the reminders from the catalogue, the festival calendar and search totals (no customer''s data). Each suggestion is checked against design guide section 8 and waits for an admin: Accept or Edit adds it as approved under that admin; the AI never sends its own words.',
   'Share of suggestions accepted or edited; none that fails the section 8 check accepted.', 'Admins write topics and sentences themselves.', 2, '{local}', 'qwen3.5:4b', 20,
   'Read-only context through ai_notify_context (topics, phrases, item groups, festivals coming, search totals).')
on conflict (key) do nothing;

-- The AI role's context: no customer data, only the catalogue's groups, the topics and their
-- sentences, festivals coming and search totals (this month against the month before).
create or replace function public.ai_notify_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.notify_admin_only();
  return jsonb_build_object(
    'today', (now() at time zone 'Asia/Kolkata')::date,
    'topics', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'occasion', t.occasion, 'date_from', t.date_from, 'date_to', t.date_to,
                                                         'mentions', t.mentions, 'status', t.status,
                                                         'phrases', coalesce((select jsonb_agg(p.body order by p.created_at) from public.notify_phrases p
                                                                               where p.topic_id = t.id and p.status = 'approved'), '[]'::jsonb))
                                      order by t.sort_order) from public.notify_topics t), '[]'::jsonb),
    'item_groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'label', g.label) order by g.sort_order) from public.notify_item_groups g), '[]'::jsonb),
    'festivals', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'day', fd.day) order by fd.day)
                             from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
                            where f.active and fd.day between current_date and current_date + 90), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(jsonb_build_object('query', q.query, 'last_30_days', q.now_n, 'the_30_before', q.before_n) order by q.now_n desc)
                            from (select lower(btrim(e.query)) as query,
                                         count(*) filter (where e.created_at > now() - interval '30 days') as now_n,
                                         count(*) filter (where e.created_at <= now() - interval '30 days') as before_n
                                    from public.analytics_events e
                                   where e.event = 'search' and e.created_at > now() - interval '60 days' and length(btrim(coalesce(e.query, ''))) between 2 and 40
                                   group by 1 having count(*) filter (where e.created_at > now() - interval '30 days') >= 3
                                   order by 2 desc limit 30) q), '[]'::jsonb));
end;
$$;

-- Each AI answer is split into suggestions an admin decides one by one, each checked against section 8.
create or replace function public.notify_suggestions_split()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  v_topic uuid;
  v_phrase text;
begin
  for x in select * from jsonb_array_elements(coalesce(new.output->'suggestions', '[]'::jsonb)) limit 12 loop
    v_phrase := left(btrim(coalesce(x->>'phrase', '')), 200);
    continue when v_phrase = '';
    if x->>'kind' = 'phrase' then
      select id into v_topic from public.notify_topics where key = x->>'topic_key';
      continue when v_topic is null;
      insert into public.notify_suggestions (recommendation_id, kind, topic_id, phrase, why, problems)
      values (new.id, 'phrase', v_topic, v_phrase, left(x->>'why', 400), core.notify_phrase_problems(v_phrase, false));
    elsif x->>'kind' = 'topic' and jsonb_typeof(x->'topic') = 'object' then
      insert into public.notify_suggestions (recommendation_id, kind, topic, phrase, why, problems)
      values (new.id, 'topic',
              jsonb_build_object('name', left(btrim(coalesce(x->'topic'->>'name', '')), 60), 'date_from', x->'topic'->>'date_from', 'date_to', x->'topic'->>'date_to',
                                 'time_from', x->'topic'->>'time_from', 'time_to', x->'topic'->>'time_to',
                                 'mentions', coalesce((select jsonb_agg(m) from jsonb_array_elements_text(coalesce(x->'topic'->'mentions', '[]'::jsonb)) m
                                                        where exists (select 1 from public.notify_item_groups g where g.key = m)), '[]'::jsonb),
                                 'opens', 'search'),
              v_phrase, left(x->>'why', 400), core.notify_phrase_problems(v_phrase, false));
    end if;
  end loop;
  return null;
end;
$$;
create trigger notify_suggestions_split after insert on public.ai_recommendations
  for each row when (new.feature = 'notify_suggest' and new.status = 'pending' and new.output ? 'suggestions')
  execute function public.notify_suggestions_split();

-- ---------------------------------------------------------------------------------------------
-- 13. Who may call what
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.notify_category_groups(), core.notify_phrase_groups(text), core.notify_phrases_check(), core.notify_median(numeric[]),
  core.notify_habit_save(uuid, text, text, uuid, integer, numeric[], timestamptz, numeric, timestamptz, boolean, timestamptz, timestamptz),
  core.notify_learn(uuid, timestamptz), core.notify_log(text, uuid, uuid, uuid, uuid, jsonb), core.notify_customer_store(uuid),
  core.notify_store_open(uuid, timestamptz), core.notify_item_product(uuid, text, uuid), core.notify_in_dates(date, text, text),
  core.notify_join(text[]), core.notify_fill(text, text, text, text), core.notify_bought_after(uuid, timestamptz, text[]),
  core.notify_audience(uuid, text, uuid), core.notify_plan(timestamptz), core.notify_price_here(uuid, uuid), core.notify_admin_only(),
  core.notify_counts(uuid[])
  from public, anon, authenticated;
-- The job and the delivery report: the database's timetable and notify-order (service key) only.
revoke execute on function public.run_notifier(timestamptz), public.notify_sends_delivered(jsonb), public.schedule_notifier_job(),
  public.notify_suggestions_split()
  from public, anon, authenticated;
grant execute on function public.notify_sends_delivered(jsonb) to service_role;
-- Customers: their own tap, their own monthly list.
revoke execute on function public.notify_opened(uuid), public.monthly_list_smart(uuid, text) from public, anon;
grant execute on function public.notify_opened(uuid), public.monthly_list_smart(uuid, text) to authenticated;
-- Admins (each function checks).
revoke execute on function public.notify_phrase_check(text, boolean), public.admin_notifier(), public.admin_notifier_overview(date, date, uuid, uuid),
  public.admin_notifier_serving(uuid), public.admin_notifier_learnt(), public.admin_notifier_save_rules(jsonb),
  public.admin_notifier_add_phrase(uuid, text, uuid), public.admin_notifier_edit_phrase(uuid, text), public.admin_notifier_retire_phrase(uuid),
  public.admin_notifier_save_topic(uuid, jsonb, text[], uuid), public.admin_notifier_topic_status(uuid, boolean),
  public.admin_notifier_decide(uuid, text, text, jsonb), public.admin_notifier_reach(uuid, text, uuid),
  public.admin_notifier_send_message(jsonb), public.admin_notifier_cancel_message(uuid)
  from public, anon;
grant execute on function public.notify_phrase_check(text, boolean), public.admin_notifier(), public.admin_notifier_overview(date, date, uuid, uuid),
  public.admin_notifier_serving(uuid), public.admin_notifier_learnt(), public.admin_notifier_save_rules(jsonb),
  public.admin_notifier_add_phrase(uuid, text, uuid), public.admin_notifier_edit_phrase(uuid, text), public.admin_notifier_retire_phrase(uuid),
  public.admin_notifier_save_topic(uuid, jsonb, text[], uuid), public.admin_notifier_topic_status(uuid, boolean),
  public.admin_notifier_decide(uuid, text, text, jsonb), public.admin_notifier_reach(uuid, text, uuid),
  public.admin_notifier_send_message(jsonb), public.admin_notifier_cancel_message(uuid)
  to authenticated, service_role;
-- The AI role: its read-only context (people cannot run it directly).
revoke execute on function public.ai_notify_context() from public, anon, authenticated, service_role;
grant execute on function public.ai_notify_context() to ai_service;
