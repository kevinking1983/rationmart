-- 0174: automatic B2B prices from authentic sources (build "b2bprice", pause of 5 Dec 2026; docs/TODO.md
-- "Automatic B2B prices from authentic sources", with next-level review point 130; research in
-- docs/b2b-pricing-research.md).
--
-- A fixed rule the owner configures in Console > Settings (CLAUDE.md "Not AI"). B2B (wholesale shops) only.
--
-- 1. Settings (b2b_auto_price_settings, one row): the On/Off switch (Off by default), how often the sources are
--    read (every hour by default) and the move that waits for a person (30% by default). Off: every B2B price
--    stays frozen as it is at that moment; only a person changes it.
-- 2. The formula per group (b2b_price_groups): which source (Agmarknet mandi modal price through data.gov.in, or
--    the Department of Consumer Affairs' daily retail price), the margin % on the source's price per kg (or
--    litre) and the rounding. Each group lists its commodities (market_commodities, 0078: about 20 loose staples
--    and vegetables). Starting values (the owner changes them): vegetables at the mandi price + 25%, staples at
--    the retail price + 0%, both rounded to the rupee.
-- 3. Which B2B products are automatic: a wholesale shop's listed loose or unbranded item whose name and size
--    match a commodity (the same matching as the Market prices button, 0078 and ai-assist/market_prices.ts) in
--    a group. Every other B2B product is on the B2B "backup line" (admin_b2b_backup_line), priced by hand.
-- 4. The timed job (ration-b2b-prices, every hour at minute 13): while the switch is On and a fetch is due, it
--    starts the b2b-prices Edge Function through pg_net with the functions' address and key from Vault, as the
--    other timed functions are started. The function reads the sources (the data.gov.in key from the server's
--    environment, DATA_GOV_IN_API_KEY, never stored here) and hands the rates to b2b_auto_prices_ingest, which
--    keeps them (market_prices, 0078) and runs the rule. The Console's "Read the sources now" asks for one run.
-- 5. The rule, per shop and item: the source's latest price (the middle one when several markets report that
--    day) x (1 + margin %) for the item's size, rounded; never above MRP (capped), never below cost (raised to
--    the cost). A source that has not updated (the same price and date, the same formula as last time): the
--    last price stays, whatever a person set since; the Console shows the source's date. A move of more than
--    the setting (30%) from today's price in one fetch is held for a person (b2b_price_holds): Accept (the
--    held price), Reject (the old price stays) or type the real price for that moment only. The next fetch
--    carries on from today's price (the typed one), and a newer fetch within the limit replaces a held one.
--    An item whose cost is above its MRP is always held (both rules cannot hold).
-- 6. Every price change is logged (price_changes, 0078) with who or what made it: the rule (rule =
--    'b2b_auto_prices', no person) or the person (changed_by), and the held move a person decided
--    (b2b_hold_id). Accept and the typed price go through the function a person uses on Inventory
--    (price_apply: partner_set_listing or partner_update_item) under that person's login.
--
-- Nothing here is AI. As in 0062, nothing runs through PUBLIC: the Console's functions are for logins (each
-- checks is_admin), the Edge Function's two for the service key, the job's for the database itself.
--
-- New: b2b_auto_price_settings, b2b_price_groups, b2b_price_runs, b2b_auto_price_items, b2b_price_holds;
-- core.b2b_auto_lines, core.b2b_latest_rate, core.b2b_formula_price, core.b2b_price_set, core.b2b_auto_prices_apply,
-- core.b2b_prices_kickable, core.kick_b2b_prices; public.b2b_auto_prices_context, public.b2b_auto_prices_ingest,
-- public.run_b2b_auto_prices, public.schedule_b2b_prices_job, public.admin_b2b_auto_prices,
-- public.admin_b2b_backup_line, public.admin_set_b2b_auto_prices, public.admin_set_b2b_price_group,
-- public.admin_b2b_price_hold_decide, public.admin_b2b_set_price, public.admin_b2b_prices_run_now; the timed
-- job ration-b2b-prices.
-- Altered: price_changes (new columns rule, b2b_hold_id).
-- Replaced (latest definitions in brackets): public.price_changes_inventory (0078) and
-- public.price_changes_products (0078): the same, plus the two new columns.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings (Console > Settings > Prices and money > Automatic B2B prices)
-- ---------------------------------------------------------------------------------------------
create table public.b2b_auto_price_settings (
  id boolean primary key default true check (id),
  -- Off: every B2B price stays as it is; only a person changes it.
  enabled boolean not null default false,
  -- The sources are read every this many hours (the job looks every hour).
  every_hours smallint not null default 1 check (every_hours between 1 and 24),
  -- A move of more than this % from today's price in one fetch waits for a person.
  hold_move_pct numeric(5, 2) not null default 30 check (hold_move_pct >= 1 and hold_move_pct <= 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.b2b_auto_price_settings (id) values (true) on conflict do nothing;
alter table public.b2b_auto_price_settings enable row level security;  -- no policies: the functions below
revoke all on table public.b2b_auto_price_settings from public, anon, authenticated;
grant select on table public.b2b_auto_price_settings to service_role;
create trigger log_setting_change after update on public.b2b_auto_price_settings
  for each row execute function core.log_setting_change('b2b_auto_prices');
comment on table public.b2b_auto_price_settings is 'Automatic B2B prices (0174): the On/Off switch (Off: prices frozen), how often the sources are read, the move held for a person. A fixed rule the owner sets, not AI.';

create table public.b2b_price_groups (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (char_length(name) between 2 and 80),
  -- agmarknet: the mandi modal price (wholesale) through data.gov.in; dca: the Department of Consumer Affairs' retail price.
  source text not null check (source in ('agmarknet', 'dca')),
  -- On the source's price per kg or litre; may be below zero (a price under the source's).
  margin_pct numeric(6, 2) not null default 0 check (margin_pct >= -50 and margin_pct <= 200),
  -- Rounded to the nearest this many paise: 1 (none), 50 paise, 1, 5 or 10 rupees.
  round_to integer not null default 100 check (round_to in (1, 50, 100, 500, 1000)),
  commodities text[] not null default '{}',
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.b2b_price_groups enable row level security;
revoke all on table public.b2b_price_groups from public, anon, authenticated;
grant select on table public.b2b_price_groups to service_role;
insert into public.b2b_price_groups (key, name, source, margin_pct, round_to, commodities, sort_order) values
  ('vegetables', 'Vegetables', 'agmarknet', 25, 100, array['potato', 'onion', 'tomato'], 1),
  ('staples', 'Staples (rice, atta, dals, sugar, oils, milk, gur, tea, salt)', 'dca', 0, 100,
   array['rice', 'wheat', 'atta', 'gram_dal', 'tur_dal', 'urad_dal', 'moong_dal', 'masoor_dal', 'sugar', 'milk', 'groundnut_oil',
         'mustard_oil', 'sunflower_oil', 'soya_oil', 'palm_oil', 'gur', 'tea_loose', 'salt'], 2)
on conflict (key) do nothing;
create trigger log_setting_change after update on public.b2b_price_groups
  for each row execute function core.log_setting_change('b2b_price_groups', 'key');
comment on table public.b2b_price_groups is 'Automatic B2B prices (0174): the formula per group of commodities: the source, the margin % on its price per kg or litre, the rounding.';

-- ---------------------------------------------------------------------------------------------
-- 2. What the rule did: each run, each automatic item, each move held for a person
-- ---------------------------------------------------------------------------------------------
create table public.b2b_price_runs (
  id bigserial primary key,
  trigger text not null check (trigger in ('schedule', 'button')),
  asked_by uuid references public.profiles (id) on delete set null,
  asked_at timestamptz not null default now(),
  finished_at timestamptz,
  -- Whether the switch was On when the rates came (Off: rates kept, no price changed).
  rule_on boolean,
  -- Whether the server has the data.gov.in key (only Present or Missing; never the key).
  key_present boolean,
  -- Each source's result: [{area, name, url, ok, error, quotes, date}].
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  quotes integer not null default 0,
  changed integer not null default 0,
  held integer not null default 0,
  same integer not null default 0,
  not_updated integer not null default 0,
  no_source integer not null default 0,
  capped integer not null default 0
);
create index b2b_price_runs_asked_idx on public.b2b_price_runs (asked_at desc);
alter table public.b2b_price_runs enable row level security;
revoke all on table public.b2b_price_runs from public, anon, authenticated;
comment on table public.b2b_price_runs is 'Automatic B2B prices (0174): each reading of the sources, what each source answered and what the rule did.';

create table public.b2b_auto_price_items (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  commodity text not null,
  group_key text,
  source text check (source is null or source in ('agmarknet', 'dca')),
  place text,
  source_date date,
  source_price bigint,           -- paise per kg or litre, as the source said
  -- What the last decision was made from (source, date, price, margin, rounding, size): the same again is a
  -- source that has not updated, and the last price stays.
  basis text,
  formula_price bigint,          -- the formula's price for the item's size, before MRP and cost
  rule_price bigint,             -- after MRP and cost: what the rule set or held
  cap text check (cap is null or cap in ('mrp', 'cost', 'cost_above_mrp')),
  outcome text check (outcome is null or outcome in ('changed', 'same', 'held', 'no_source', 'accepted', 'rejected', 'typed')),
  checked_at timestamptz not null default now(),
  changed_at timestamptz,
  primary key (store_id, product_id)
);
alter table public.b2b_auto_price_items enable row level security;
revoke all on table public.b2b_auto_price_items from public, anon, authenticated;
comment on table public.b2b_auto_price_items is 'Automatic B2B prices (0174): per wholesale shop and automatic item, the source price the rule last used (with its date), the formula price, the cap and what happened.';

create table public.b2b_price_holds (
  id bigserial primary key,
  run_id bigint references public.b2b_price_runs (id) on delete set null,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  commodity text not null,
  group_key text,
  source text not null,
  place text,
  source_date date not null,
  source_price bigint not null,
  basis text not null,
  price_before bigint not null,  -- today's price when held
  proposed_price bigint not null check (proposed_price > 0),
  move_pct numeric(8, 2) not null,
  cap text check (cap is null or cap in ('mrp', 'cost', 'cost_above_mrp')),
  reason text not null check (reason in ('move', 'cost_above_mrp')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'typed', 'superseded')),
  decided_price bigint,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create unique index b2b_price_holds_one_pending on public.b2b_price_holds (store_id, product_id) where status = 'pending';
create index b2b_price_holds_created_idx on public.b2b_price_holds (created_at desc);
alter table public.b2b_price_holds enable row level security;
revoke all on table public.b2b_price_holds from public, anon, authenticated;
comment on table public.b2b_price_holds is 'Automatic B2B prices (0174): a move over the limit (or an item whose cost is above MRP), held for a person: accepted, rejected (the old price stays), typed (the real price for that moment) or superseded by a newer fetch.';

-- ---------------------------------------------------------------------------------------------
-- 3. The price log names the rule or the held move (replacing 0078's two triggers' functions)
-- ---------------------------------------------------------------------------------------------
alter table public.price_changes
  add column rule text check (rule is null or rule = 'b2b_auto_prices'),
  add column b2b_hold_id bigint;
comment on column public.price_changes.rule is 'A change made by a fixed rule, not a person (0174: b2b_auto_prices, the automatic B2B prices); changed_by is then null.';
comment on column public.price_changes.b2b_hold_id is 'The held B2B move a person accepted or typed a price for (0174, b2b_price_holds).';

-- 0078's, with the rule and the held move.
create or replace function public.price_changes_inventory()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ration bigint := (select price from public.products where id = new.product_id);
begin
  if tg_op = 'INSERT' and new.price_override is null then
    return null;
  end if;
  insert into public.price_changes (target, store_id, product_id, price_before, price_after, with_list, suggestion_id, changed_by, rule, b2b_hold_id)
  values ('store', new.store_id, new.product_id,
          case when tg_op = 'UPDATE' then coalesce(old.price_override, v_ration) end, coalesce(new.price_override, v_ration),
          coalesce(current_setting('ration.list_sync', true), '') = 'on',
          nullif(current_setting('ration.price_suggestion', true), '')::bigint,
          -- A rule's change is no person's, whoever's login the database call came with.
          case when coalesce(current_setting('ration.price_rule', true), '') = '' then public.price_change_actor() end,
          nullif(current_setting('ration.price_rule', true), ''), nullif(current_setting('ration.b2b_hold', true), '')::bigint);
  return null;
end;
$$;

-- 0078's, with the rule and the held move.
create or replace function public.price_changes_products()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.price_changes (target, store_id, product_id, price_before, price_after, suggestion_id, changed_by, rule, b2b_hold_id)
  values ('ration_price', new.owner_store_id, new.id, old.price, new.price,
          nullif(current_setting('ration.price_suggestion', true), '')::bigint,
          -- A rule's change is no person's, whoever's login the database call came with.
          case when coalesce(current_setting('ration.price_rule', true), '') = '' then public.price_change_actor() end,
          nullif(current_setting('ration.price_rule', true), ''), nullif(current_setting('ration.b2b_hold', true), '')::bigint);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Which B2B items are automatic, the source's price, the formula
-- ---------------------------------------------------------------------------------------------

-- A wholesale shop's listed (or waiting for stock) loose or unbranded items whose name and size match a
-- commodity in a B2B group, as ai-assist's Market prices matches them (market_prices.ts commodityFor: the first
-- commodity by key with one of its words in the name and none of its excluded words; then the item must be
-- sold by weight for a kg commodity, by volume for a litre one). p_area: one price area (null: every area).
create or replace function core.b2b_auto_lines(p_area text default null)
returns table (store_id uuid, product_id uuid, price_area text, commodity text, group_key text, size numeric, per text)
language sql stable security definer set search_path = public as $$
  with items as (
    select i.store_id, p.id as product_id,
           coalesce(s.price_area, (select a.code from public.price_areas a where a.is_default)) as price_area,
           coalesce(p.size_amount::numeric, (select u.amount from public.unit_amount(p.unit_label) u)) as size,
           coalesce(p.size_unit, (select case u.base when 'pc' then 'piece' else u.base end from public.unit_amount(p.unit_label) u)) as unit,
           regexp_split_to_array(btrim(regexp_replace(lower(replace(p.name, '&amp;', '&')), '[^a-z0-9]+', ' ', 'g')), ' ') as words
      from public.inventory i
      join public.stores s on s.id = i.store_id and s.kind = 'retailer'
      join public.products p on p.id = i.product_id and p.is_active and not p.is_basin
      left join public.product_groups g on g.id = p.group_id
     where (i.listed or i.waiting_for_stock)
       -- Branded selling prices never come from these rates (as 0078's Market prices).
       and (p.brand_id is null or g.kind = 'loose')
  )
  select it.store_id, it.product_id, it.price_area, m.key, gr.key, it.size, m.per
    from items it
    cross join lateral (
      select c.key, c.per from public.market_commodities c
       where c.active and c.words && it.words and not (c.exclude_words && it.words)
       order by c.key limit 1) m
    join public.b2b_price_groups gr on m.key = any (gr.commodities)
   where (p_area is null or it.price_area = p_area)
     and it.size > 0 and it.unit = case m.per when 'kg' then 'g' else 'ml' end;
$$;

-- A source's latest price for a commodity in an area: its latest date, and the middle price when several
-- markets reported that day (as market_prices.ts marketLines).
create or replace function core.b2b_latest_rate(p_area text, p_commodity text, p_source text)
returns table (price_date date, price bigint, places integer, place text, source_url text)
language sql stable security definer set search_path = public as $$
  select m.price_date, round(percentile_cont(0.5) within group (order by m.price))::bigint, count(*)::integer,
         case when count(*) = 1 then min(m.place) else min(m.place) || ' and ' || (count(*) - 1) || ' more' end, min(m.source_url)
    from public.market_prices m
   where m.price_area = p_area and m.commodity = p_commodity and m.source = p_source
     and m.price_date = (select max(x.price_date) from public.market_prices x
                          where x.price_area = p_area and x.commodity = p_commodity and x.source = p_source)
   group by m.price_date;
$$;

-- The formula: the source's price per kg or litre plus the margin, for the item's size (grams or millilitres),
-- rounded to the nearest p_round paise (never below one step).
create or replace function core.b2b_formula_price(p_rate bigint, p_size numeric, p_margin numeric, p_round integer)
returns bigint language sql immutable set search_path = pg_catalog as $$
  select greatest(p_round, (round(p_rate * (1 + p_margin / 100) * p_size / 1000 / p_round) * p_round))::bigint;
$$;

-- The rule's own change of one price (no person): the shop's own item's price, else the shop's price for the
-- item. Logged in price_changes with rule = 'b2b_auto_prices'.
create or replace function core.b2b_price_set(p_store_id uuid, p_product_id uuid, p_price bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid := (select owner_store_id from public.products where id = p_product_id);
  v_override bigint := (select price_override from public.inventory where store_id = p_store_id and product_id = p_product_id);
begin
  perform set_config('ration.price_rule', 'b2b_auto_prices', true);
  if v_owner = p_store_id and v_override is null then
    update public.products set price = p_price, updated_at = now() where id = p_product_id;
  else
    update public.inventory set price_override = p_price, updated_at = now() where store_id = p_store_id and product_id = p_product_id;
  end if;
  perform set_config('ration.price_rule', '', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The rule
-- ---------------------------------------------------------------------------------------------
-- Runs the rule for every automatic item of an area's wholesale shops from the rates kept. Answers the counts.
create or replace function core.b2b_auto_prices_apply(p_area text, p_run_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_auto_price_settings%rowtype;
  g public.b2b_price_groups%rowtype;
  l record;
  r record;
  it public.b2b_auto_price_items%rowtype;
  v_hold public.b2b_price_holds%rowtype;
  v_basis text;
  v_formula bigint;
  v_price bigint;
  v_cap text;
  v_reason text;
  v_now bigint;
  v_cost bigint;
  v_mrp bigint;
  v_move numeric;
  v_outcome text;
  n_changed integer := 0;
  n_held integer := 0;
  n_same integer := 0;
  n_stale integer := 0;
  n_none integer := 0;
  n_capped integer := 0;
begin
  select * into s from public.b2b_auto_price_settings where id;
  for l in select * from core.b2b_auto_lines(p_area) order by store_id, product_id loop
    select * into g from public.b2b_price_groups where key = l.group_key;
    select * into it from public.b2b_auto_price_items where store_id = l.store_id and product_id = l.product_id;
    select * into r from core.b2b_latest_rate(p_area, l.commodity, g.source);
    if r.price is null then
      -- No price from this source yet: nothing changes.
      insert into public.b2b_auto_price_items (store_id, product_id, commodity, group_key, source, outcome, checked_at)
      values (l.store_id, l.product_id, l.commodity, l.group_key, g.source, 'no_source', now())
      on conflict (store_id, product_id) do update
        set commodity = excluded.commodity, group_key = excluded.group_key, checked_at = now(),
            outcome = case when b2b_auto_price_items.basis is null then 'no_source' else b2b_auto_price_items.outcome end;
      n_none := n_none + 1;
      continue;
    end if;
    v_basis := concat_ws('|', g.source, r.price_date, r.price, g.margin_pct, g.round_to, l.size);
    -- The source has not updated (or answered an older day): the last price stays, whatever a person set since.
    if it.basis = v_basis or (it.source = g.source and it.source_date > r.price_date) then
      update public.b2b_auto_price_items set checked_at = now() where store_id = l.store_id and product_id = l.product_id;
      n_stale := n_stale + 1;
      continue;
    end if;

    v_formula := core.b2b_formula_price(r.price, l.size, g.margin_pct, g.round_to);
    v_mrp := (select mrp from public.products where id = l.product_id);
    v_cost := public.price_cost(l.store_id, null, l.product_id);
    v_price := v_formula;
    v_cap := null;
    v_reason := null;
    if v_cost is not null and v_cost > v_mrp then
      -- Never above MRP and never below cost cannot both hold: a person decides.
      v_price := least(v_formula, v_mrp);
      v_cap := 'cost_above_mrp';
      v_reason := 'cost_above_mrp';
    elsif v_price > v_mrp then
      v_price := v_mrp;
      v_cap := 'mrp';
    elsif v_cost is not null and v_price < v_cost then
      v_price := v_cost;
      v_cap := 'cost';
    end if;
    if v_cap is not null then
      n_capped := n_capped + 1;
    end if;
    v_now := public.price_now(l.store_id, null, l.product_id);
    v_move := round(abs(v_price - v_now) * 100.0 / greatest(v_now, 1), 2);
    if v_reason is null and v_move > s.hold_move_pct then
      v_reason := 'move';
    end if;

    select * into v_hold from public.b2b_price_holds where store_id = l.store_id and product_id = l.product_id and status = 'pending' for update;
    if v_reason is not null and v_price <> v_now then
      -- Held for a person; a newer fetch replaces a held one.
      if v_hold.id is not null then
        update public.b2b_price_holds set status = 'superseded', decided_at = now(), note = 'A newer fetch replaced it.' where id = v_hold.id;
      end if;
      insert into public.b2b_price_holds (run_id, store_id, product_id, commodity, group_key, source, place, source_date, source_price, basis,
                                          price_before, proposed_price, move_pct, cap, reason)
      values (p_run_id, l.store_id, l.product_id, l.commodity, l.group_key, g.source, r.place, r.price_date, r.price, v_basis,
              v_now, v_price, v_move, v_cap, v_reason);
      v_outcome := 'held';
      n_held := n_held + 1;
    else
      if v_hold.id is not null then
        update public.b2b_price_holds set status = 'superseded', decided_at = now(), note = 'A newer fetch came back within the limit.' where id = v_hold.id;
      end if;
      if v_price <> v_now then
        perform core.b2b_price_set(l.store_id, l.product_id, v_price);
        v_outcome := 'changed';
        n_changed := n_changed + 1;
      else
        v_outcome := 'same';
        n_same := n_same + 1;
      end if;
    end if;
    insert into public.b2b_auto_price_items (store_id, product_id, commodity, group_key, source, place, source_date, source_price, basis,
                                             formula_price, rule_price, cap, outcome, checked_at, changed_at)
    values (l.store_id, l.product_id, l.commodity, l.group_key, g.source, r.place, r.price_date, r.price, v_basis,
            v_formula, v_price, v_cap, v_outcome, now(), case when v_outcome = 'changed' then now() end)
    on conflict (store_id, product_id) do update
      set commodity = excluded.commodity, group_key = excluded.group_key, source = excluded.source, place = excluded.place,
          source_date = excluded.source_date, source_price = excluded.source_price, basis = excluded.basis,
          formula_price = excluded.formula_price, rule_price = excluded.rule_price, cap = excluded.cap, outcome = excluded.outcome,
          checked_at = now(), changed_at = coalesce(excluded.changed_at, b2b_auto_price_items.changed_at);
  end loop;
  return jsonb_build_object('changed', n_changed, 'held', n_held, 'same', n_same, 'not_updated', n_stale, 'no_source', n_none, 'capped', n_capped);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The Edge Function's two calls (service key)
-- ---------------------------------------------------------------------------------------------

-- What b2b-prices reads: the switch, the areas of the wholesale shops with an automatic item (with the names
-- the sources use for them) and the commodities of the groups.
create or replace function public.b2b_auto_prices_context()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', (select enabled from public.b2b_auto_price_settings where id),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'state', a.state, 'dca_centre', a.dca_centre,
                                                           'mandi_district', a.mandi_district) order by a.code)
                         from public.price_areas a where a.code in (select l.price_area from core.b2b_auto_lines(null) l)), '[]'::jsonb),
    'commodities', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'per', c.per, 'dca_names', to_jsonb(c.dca_names),
                                                                 'mandi_names', to_jsonb(c.mandi_names), 'words', to_jsonb(c.words),
                                                                 'exclude_words', to_jsonb(c.exclude_words)) order by c.key)
                               from public.market_commodities c
                              where c.active and exists (select 1 from public.b2b_price_groups g where c.key = any (g.commodities))), '[]'::jsonb));
$$;

-- b2b-prices hands over one area's rates (p_quotes: [{source, commodity, place, date, price, min, max,
-- source_url}], paise per kg or litre) and what each source answered (p_sources). The rates are kept
-- (market_prices) whether the switch is On or Off; the rule runs only while it is On. p_area null: no
-- wholesale shop has an automatic item (the run is only recorded). Answers the run.
create or replace function public.b2b_auto_prices_ingest(p_run_id bigint, p_area text, p_quotes jsonb, p_sources jsonb, p_key_present boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_run public.b2b_price_runs%rowtype;
  v_on boolean := coalesce((select enabled from public.b2b_auto_price_settings where id), false);
  v_quotes integer := 0;
  v_counts jsonb := '{}'::jsonb;
begin
  if p_area is not null and not exists (select 1 from public.price_areas where code = p_area) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_run from public.b2b_price_runs where id = p_run_id for update;
  if not found then
    insert into public.b2b_price_runs (trigger) values ('schedule') returning * into v_run;
  end if;
  if p_area is not null then
    with q as (
      select x->>'commodity' as commodity, x->>'source' as source, left(coalesce(nullif(btrim(x->>'place'), ''), '-'), 120) as place,
             x->>'date' as day, x->>'price' as price, x->>'min' as min_price, x->>'max' as max_price, x->>'source_url' as url
        from jsonb_array_elements(case when jsonb_typeof(p_quotes) = 'array' then p_quotes else '[]'::jsonb end) x
    ), ok as (
      insert into public.market_prices (price_area, commodity, source, place, price_date, price, min_price, max_price, per, source_url, fetched_at)
      select p_area, c.key, q.source, q.place, q.day::date, q.price::bigint,
             case when q.min_price ~ '^[0-9]{1,9}$' then nullif(q.min_price::bigint, 0) end,
             case when q.max_price ~ '^[0-9]{1,9}$' then nullif(q.max_price::bigint, 0) end,
             c.per, case when q.url ~* '^https?://' then left(q.url, 300) end, now()
        from q join public.market_commodities c on c.key = q.commodity
       where q.source in ('dca', 'agmarknet') and q.price ~ '^[0-9]{1,9}$' and q.price::bigint > 0
         and q.day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and q.day::date between core.ist_today() - 366 and core.ist_today()
      on conflict (price_area, commodity, source, place, price_date) do update
        set price = excluded.price, min_price = excluded.min_price, max_price = excluded.max_price, source_url = excluded.source_url, fetched_at = now()
      returning 1
    )
    select count(*) into v_quotes from ok;
    if v_on then
      v_counts := core.b2b_auto_prices_apply(p_area, v_run.id);
    end if;
  end if;
  update public.b2b_price_runs
     set finished_at = now(), rule_on = v_on, key_present = coalesce(p_key_present, key_present),
         sources = sources || coalesce((select jsonb_agg(x || jsonb_build_object('area', p_area))
                                          from jsonb_array_elements(case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end) x
                                         where jsonb_typeof(x) = 'object'), '[]'::jsonb),
         quotes = quotes + v_quotes,
         changed = changed + coalesce((v_counts->>'changed')::int, 0),
         held = held + coalesce((v_counts->>'held')::int, 0),
         same = same + coalesce((v_counts->>'same')::int, 0),
         not_updated = not_updated + coalesce((v_counts->>'not_updated')::int, 0),
         no_source = no_source + coalesce((v_counts->>'no_source')::int, 0),
         capped = capped + coalesce((v_counts->>'capped')::int, 0)
   where id = v_run.id
  returning * into v_run;
  return to_jsonb(v_run) - 'asked_by';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. The timed job: starts b2b-prices through pg_net (the functions' address and key in Vault)
-- ---------------------------------------------------------------------------------------------
create or replace function core.b2b_prices_kickable()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return false;
  end if;
  return exists (select 1 from vault.decrypted_secrets where name = 'ration_functions_url' and decrypted_secret is not null)
     and exists (select 1 from vault.decrypted_secrets where name = 'ration_service_role_key' and decrypted_secret is not null);
end;
$$;

-- Asks b2b-prices for one run (pg_net sends it after the commit).
create or replace function core.kick_b2b_prices(p_run_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if not core.b2b_prices_kickable() then
    return false;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_url using 'ration_functions_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_key using 'ration_service_role_key';
  -- The sources are slow at times (15 s each in the function): a minute before pg_net gives up.
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    using v_url || '/b2b-prices', jsonb_build_object('run_id', p_run_id), jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key);
  return true;
end;
$$;

-- Every hour: while the switch is On and a reading is due (every_hours since the last scheduled one), asks
-- b2b-prices for a run. Off: nothing (every price stays). Answers what it did.
create or replace function public.run_b2b_auto_prices()
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_auto_price_settings%rowtype;
  v_id bigint;
begin
  select * into s from public.b2b_auto_price_settings where id;
  if not coalesce(s.enabled, false) then
    return 'off';
  end if;
  -- (Ten minutes early still counts, so an hourly job never skips an hour on a late start.)
  if exists (select 1 from public.b2b_price_runs where trigger = 'schedule' and asked_at > now() - make_interval(hours => s.every_hours) + interval '10 minutes') then
    return 'not due';
  end if;
  if not core.b2b_prices_kickable() then
    return 'not available';
  end if;
  insert into public.b2b_price_runs (trigger) values ('schedule') returning id into v_id;
  perform core.kick_b2b_prices(v_id);
  return 'asked';
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_b2b_prices_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-b2b-prices', '13 * * * *', 'select public.run_b2b_auto_prices()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform public.schedule_b2b_prices_job();
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 8. The Console (admins): the page, the settings, the held moves, the backup line
-- ---------------------------------------------------------------------------------------------
create or replace function core.b2b_require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- The settings and the groups, as the Settings card shows them.
create or replace function core.b2b_auto_price_settings_json()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'every_hours', s.every_hours, 'hold_move_pct', s.hold_move_pct, 'updated_at', s.updated_at,
    'groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'name', g.name, 'source', g.source, 'margin_pct', g.margin_pct,
                                                            'round_to', g.round_to, 'commodities', to_jsonb(g.commodities),
                                                            'labels', (select coalesce(jsonb_agg(c.label order by c.label), '[]'::jsonb)
                                                                         from public.market_commodities c where c.key = any (g.commodities)))
                                         order by g.sort_order, g.key) from public.b2b_price_groups g), '[]'::jsonb),
    'commodities', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'per', c.per,
                                                                 'mandi', cardinality(c.mandi_names) > 0, 'dca', cardinality(c.dca_names) > 0) order by c.label)
                               from public.market_commodities c where c.active), '[]'::jsonb))
    from public.b2b_auto_price_settings s where s.id;
$$;

-- Console > Inventory > B2B prices: the switch and the key, the latest rates with their dates, the automatic
-- items (source, formula, caps, today's price), the moves waiting for a person and the last decided ones, the
-- last runs, and the last B2B price changes with who or what made each.
create or replace function public.admin_b2b_auto_prices()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_last public.b2b_price_runs%rowtype;
begin
  perform core.b2b_require_admin();
  select * into v_last from public.b2b_price_runs where finished_at is not null order by finished_at desc, id desc limit 1;
  return jsonb_build_object(
    'settings', core.b2b_auto_price_settings_json(),
    'today', core.ist_today(),
    'key', case when v_last.id is null then 'not_checked' when v_last.key_present then 'present' else 'missing' end,
    'kickable', core.b2b_prices_kickable(),
    'runs', coalesce((select jsonb_agg(to_jsonb(x) - 'asked_by' || jsonb_build_object('asked_by_name', p.full_name) order by x.asked_at desc, x.id desc)
                        from (select * from public.b2b_price_runs order by asked_at desc, id desc limit 10) x
                        left join public.profiles p on p.id = x.asked_by), '[]'::jsonb),
    -- The latest rate of each commodity of a group from each source, in the areas of the wholesale shops.
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object('area', a.code, 'area_name', a.name, 'commodity', c.key, 'label', c.label, 'per', c.per, 'source', src.source,
                                          'used', exists (select 1 from public.b2b_price_groups g where c.key = any (g.commodities) and g.source = src.source),
                                          'price_date', r.price_date, 'price', r.price, 'places', r.places, 'place', r.place, 'source_url', r.source_url)
                       order by a.code, c.label, src.source)
        from public.price_areas a
        cross join public.market_commodities c
        cross join (values ('agmarknet'), ('dca')) src (source)
        cross join lateral core.b2b_latest_rate(a.code, c.key, src.source) r
       where c.active and exists (select 1 from public.b2b_price_groups g where c.key = any (g.commodities))
         and a.code in (select coalesce(s.price_area, (select d.code from public.price_areas d where d.is_default)) from public.stores s where s.kind = 'retailer')), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'store_id', l.store_id, 'store_code', st.code, 'store_name', st.name, 'product_id', p.id, 'name', p.name, 'unit_label', p.unit_label,
               'commodity', l.commodity, 'label', c.label, 'per', l.per, 'group_key', l.group_key, 'group_name', g.name,
               'source', coalesce(it.source, g.source), 'place', it.place, 'source_date', it.source_date, 'source_price', it.source_price,
               'formula_price', it.formula_price, 'rule_price', it.rule_price, 'cap', it.cap, 'outcome', it.outcome,
               'checked_at', it.checked_at, 'changed_at', it.changed_at,
               'price', public.price_now(l.store_id, null, p.id), 'mrp', p.mrp, 'cost', public.price_cost(l.store_id, null, p.id),
               'hold_id', (select h.id from public.b2b_price_holds h where h.store_id = l.store_id and h.product_id = p.id and h.status = 'pending'))
             order by st.code, c.label, p.size_sort, p.name)
        from core.b2b_auto_lines(null) l
        join public.stores st on st.id = l.store_id
        join public.products p on p.id = l.product_id
        join public.market_commodities c on c.key = l.commodity
        join public.b2b_price_groups g on g.key = l.group_key
        left join public.b2b_auto_price_items it on it.store_id = l.store_id and it.product_id = l.product_id), '[]'::jsonb),
    'holds', coalesce((
      select jsonb_agg(to_jsonb(h) - 'basis' || jsonb_build_object('store_code', st.code, 'store_name', st.name, 'name', p.name, 'unit_label', p.unit_label,
                                                                     'label', c.label, 'per', c.per, 'price', public.price_now(h.store_id, null, h.product_id), 'mrp', p.mrp,
                                                                     'cost', public.price_cost(h.store_id, null, h.product_id), 'decided_by_name', pr.full_name)
             order by h.status <> 'pending', h.created_at desc)
        from (select * from public.b2b_price_holds where status = 'pending'
              union all
              (select * from public.b2b_price_holds where status <> 'pending' order by coalesce(decided_at, created_at) desc limit 20)) h
        join public.stores st on st.id = h.store_id
        join public.products p on p.id = h.product_id
        left join public.market_commodities c on c.key = h.commodity
        left join public.profiles pr on pr.id = h.decided_by), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'at', x.changed_at, 'store_code', st.code, 'name', p.name, 'unit_label', p.unit_label,
                                          'before', x.price_before, 'after', x.price_after, 'rule', x.rule, 'hold_id', x.b2b_hold_id,
                                          'by_name', pr.full_name, 'by_phone', pr.phone) order by x.changed_at desc, x.id desc)
        from (select c.* from public.price_changes c
               where c.store_id in (select s.id from public.stores s where s.kind = 'retailer')
               order by c.changed_at desc, c.id desc limit 50) x
        join public.stores st on st.id = x.store_id
        join public.products p on p.id = x.product_id
        left join public.profiles pr on pr.id = x.changed_by), '[]'::jsonb));
end;
$$;

-- The B2B backup line: the wholesale shops' listed items with no authentic price source, priced by hand.
-- p_query: words in the name; p_store_id: one shop. Answers {total, items: [...]}, 100 at a time.
create or replace function public.admin_b2b_backup_line(p_query text default null, p_store_id uuid default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  perform core.b2b_require_admin();
  return (
    with auto as (select l.store_id, l.product_id from core.b2b_auto_lines(null) l),
    rows as (
      select i.store_id, st.code as store_code, st.name as store_name, p.id as product_id, p.name, p.unit_label, p.mrp,
             coalesce(i.price_override, p.price) as price, public.price_cost(i.store_id, null, p.id) as cost, i.listed,
             coalesce(p.owner_store_id = i.store_id, false) as own_item, coalesce(b.name, '') as brand, p.size_sort
        from public.inventory i
        join public.stores st on st.id = i.store_id and st.kind = 'retailer'
        join public.products p on p.id = i.product_id and p.is_active and not p.is_basin
        left join public.brands b on b.id = p.brand_id
       where (i.listed or i.waiting_for_stock)
         and (p_store_id is null or i.store_id = p_store_id)
         and (v_q is null or p.name ilike '%' || v_q || '%' or b.name ilike '%' || v_q || '%')
         and not exists (select 1 from auto a where a.store_id = i.store_id and a.product_id = i.product_id)
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'items', coalesce((select jsonb_agg(to_jsonb(x) - 'size_sort' order by x.store_code, x.name, x.size_sort)
                           from (select * from rows order by store_code, name, size_sort, product_id limit 100 offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) order by s.code)
                            from public.stores s where s.kind = 'retailer'), '[]'::jsonb)));
end;
$$;

-- Settings: p_patch {enabled, every_hours, hold_move_pct}. Logged (log_setting_change). Refusals: FORBIDDEN, BAD_REQUEST.
create or replace function public.admin_set_b2b_auto_prices(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_auto_price_settings%rowtype;
begin
  perform core.b2b_require_admin();
  select * into s from public.b2b_auto_price_settings where id for update;
  begin
    if p_patch ? 'enabled' then s.enabled := (p_patch->>'enabled')::boolean; end if;
    if p_patch ? 'every_hours' then s.every_hours := (p_patch->>'every_hours')::smallint; end if;
    if p_patch ? 'hold_move_pct' then s.hold_move_pct := (p_patch->>'hold_move_pct')::numeric; end if;
  exception when others then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if s.enabled is null or s.every_hours is null or s.every_hours not between 1 and 24 or s.hold_move_pct is null or s.hold_move_pct < 1 or s.hold_move_pct > 100 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.b2b_auto_price_settings
     set enabled = s.enabled, every_hours = s.every_hours, hold_move_pct = s.hold_move_pct, updated_at = now(), updated_by = auth.uid()
   where id;
  return core.b2b_auto_price_settings_json();
end;
$$;

-- One group's formula: p_patch {name, source, margin_pct, round_to, commodities}. A commodity belongs to one
-- group at most. Refusals: FORBIDDEN, NOT_FOUND, BAD_REQUEST, UNKNOWN_COMMODITY, COMMODITY_IN_OTHER_GROUP:<key>.
create or replace function public.admin_set_b2b_price_group(p_key text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g public.b2b_price_groups%rowtype;
  v_other text;
begin
  perform core.b2b_require_admin();
  select * into g from public.b2b_price_groups where key = p_key for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  begin
    if p_patch ? 'name' then g.name := btrim(p_patch->>'name'); end if;
    if p_patch ? 'source' then g.source := p_patch->>'source'; end if;
    if p_patch ? 'margin_pct' then g.margin_pct := (p_patch->>'margin_pct')::numeric; end if;
    if p_patch ? 'round_to' then g.round_to := (p_patch->>'round_to')::integer; end if;
    if p_patch ? 'commodities' then
      g.commodities := array(select distinct x from jsonb_array_elements_text(p_patch->'commodities') x order by x);
    end if;
  exception when others then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if g.name is null or char_length(g.name) not between 2 and 80 or g.source not in ('agmarknet', 'dca')
     or g.margin_pct is null or g.margin_pct < -50 or g.margin_pct > 200 or g.round_to not in (1, 50, 100, 500, 1000) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(g.commodities) x where not exists (select 1 from public.market_commodities c where c.key = x)) then
    raise exception 'UNKNOWN_COMMODITY' using errcode = 'P0001';
  end if;
  select x into v_other from unnest(g.commodities) x
   where exists (select 1 from public.b2b_price_groups o where o.key <> g.key and x = any (o.commodities)) limit 1;
  if v_other is not null then
    raise exception 'COMMODITY_IN_OTHER_GROUP:%', v_other using errcode = 'P0001';
  end if;
  update public.b2b_price_groups
     set name = g.name, source = g.source, margin_pct = g.margin_pct, round_to = g.round_to, commodities = g.commodities,
         updated_at = now(), updated_by = auth.uid()
   where key = g.key;
  return core.b2b_auto_price_settings_json();
end;
$$;

-- A person's price for one wholesale shop's item, through Inventory's own function (price_apply, 0078), under
-- that person's login. p_hold: the held move it decides (logged with it).
create or replace function core.b2b_person_price(p_store_id uuid, p_product_id uuid, p_price bigint, p_hold bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_prev text := coalesce(current_setting('ration.b2b_hold', true), '');
  v_res jsonb;
begin
  if p_price = public.price_now(p_store_id, null, p_product_id) then
    return jsonb_build_object('via', 'unchanged', 'price', p_price);
  end if;
  perform set_config('ration.b2b_hold', coalesce(p_hold::text, ''), true);
  v_res := public.price_apply(p_store_id, null, p_product_id, p_price);
  perform set_config('ration.b2b_hold', v_prev, true);
  return v_res;
end;
$$;

-- A held move: 'accept' (the held price), 'reject' (the old price stays) or 'type' (p_price: the real price for
-- that moment only; never above MRP, never below cost). The next fetch carries on from the price it leaves.
-- Refusals: FORBIDDEN, BAD_REQUEST, NOT_FOUND, INVALID_TRANSITION (decided already or replaced by a newer
-- fetch), PRICE_ABOVE_MRP, BELOW_COST.
create or replace function public.admin_b2b_price_hold_decide(p_id bigint, p_decision text, p_price bigint default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h public.b2b_price_holds%rowtype;
  v_price bigint;
  v_cost bigint;
  v_applied jsonb := null;
  v_status text;
begin
  perform core.b2b_require_admin();
  if p_decision is null or p_decision not in ('accept', 'reject', 'type') or (p_decision = 'type' and (p_price is null or p_price <= 0)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into h from public.b2b_price_holds where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if h.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  v_status := case p_decision when 'accept' then 'accepted' when 'reject' then 'rejected' else 'typed' end;
  if p_decision <> 'reject' then
    v_price := case when p_decision = 'accept' then h.proposed_price else p_price end;
    if v_price > (select mrp from public.products where id = h.product_id) then
      raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
    end if;
    v_cost := public.price_cost(h.store_id, null, h.product_id);
    if p_decision = 'type' and v_cost is not null and v_price < v_cost then
      raise exception 'BELOW_COST' using errcode = 'P0001';
    end if;
    v_applied := core.b2b_person_price(h.store_id, h.product_id, v_price, h.id);
  end if;
  update public.b2b_price_holds
     set status = v_status, decided_price = v_price, decided_by = auth.uid(), decided_at = now(), note = left(nullif(btrim(p_note), ''), 300)
   where id = h.id;
  -- The fetch it came from counts as used: the next fetch with a newer price carries on from the price now.
  update public.b2b_auto_price_items
     set outcome = v_status, basis = h.basis, source = h.source, place = h.place, source_date = h.source_date, source_price = h.source_price,
         rule_price = coalesce(v_price, rule_price), changed_at = case when v_price is not null then now() else changed_at end
   where store_id = h.store_id and product_id = h.product_id;
  return jsonb_build_object('id', h.id, 'status', v_status, 'price', public.price_now(h.store_id, null, h.product_id), 'applied', v_applied);
end;
$$;

-- A price typed by hand for a wholesale shop's item (the backup line, or an automatic item between fetches),
-- through Inventory's own function under the person's login. Refusals: FORBIDDEN, BAD_REQUEST, NOT_FOUND
-- (not a wholesale shop's item), PRICE_ABOVE_MRP.
create or replace function public.admin_b2b_set_price(p_store_id uuid, p_product_id uuid, p_price bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.b2b_require_admin();
  if p_price is null or p_price <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.inventory i join public.stores s on s.id = i.store_id and s.kind = 'retailer'
                  where i.store_id = p_store_id and i.product_id = p_product_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_price > (select mrp from public.products where id = p_product_id) then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  return core.b2b_person_price(p_store_id, p_product_id, p_price, null) || jsonb_build_object('price', public.price_now(p_store_id, null, p_product_id));
end;
$$;

-- "Read the sources now": one run of b2b-prices (whether the switch is On or Off: Off keeps the rates and
-- changes no price). Refusals: FORBIDDEN, NOT_AVAILABLE (no pg_net or the functions' address: a system being
-- set up), BUSY (one asked less than a minute ago is still running).
create or replace function public.admin_b2b_prices_run_now()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
begin
  perform core.b2b_require_admin();
  if not core.b2b_prices_kickable() then
    raise exception 'NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.b2b_price_runs where finished_at is null and asked_at > now() - interval '1 minute') then
    raise exception 'BUSY' using errcode = 'P0001';
  end if;
  insert into public.b2b_price_runs (trigger, asked_by) values ('button', auth.uid()) returning id into v_id;
  perform core.kick_b2b_prices(v_id);
  return jsonb_build_object('run_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Grants (as 0062: nothing through PUBLIC)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.b2b_auto_lines(text), core.b2b_latest_rate(text, text, text), core.b2b_formula_price(bigint, numeric, numeric, integer),
  core.b2b_price_set(uuid, uuid, bigint), core.b2b_auto_prices_apply(text, bigint), core.b2b_prices_kickable(), core.kick_b2b_prices(bigint),
  core.b2b_require_admin(), core.b2b_auto_price_settings_json(), core.b2b_person_price(uuid, uuid, bigint, bigint)
  from public, anon, authenticated, service_role;
revoke execute on function public.b2b_auto_prices_context(), public.b2b_auto_prices_ingest(bigint, text, jsonb, jsonb, boolean),
  public.run_b2b_auto_prices(), public.schedule_b2b_prices_job()
  from public, anon, authenticated, service_role;
grant execute on function public.b2b_auto_prices_context(), public.b2b_auto_prices_ingest(bigint, text, jsonb, jsonb, boolean) to service_role;
revoke execute on function public.admin_b2b_auto_prices(), public.admin_b2b_backup_line(text, uuid, integer), public.admin_set_b2b_auto_prices(jsonb),
  public.admin_set_b2b_price_group(text, jsonb), public.admin_b2b_price_hold_decide(bigint, text, bigint, text),
  public.admin_b2b_set_price(uuid, uuid, bigint), public.admin_b2b_prices_run_now()
  from public, anon;
grant execute on function public.admin_b2b_auto_prices(), public.admin_b2b_backup_line(text, uuid, integer), public.admin_set_b2b_auto_prices(jsonb),
  public.admin_set_b2b_price_group(text, jsonb), public.admin_b2b_price_hold_decide(bigint, text, bigint, text),
  public.admin_b2b_set_price(uuid, uuid, bigint), public.admin_b2b_prices_run_now()
  to authenticated;
