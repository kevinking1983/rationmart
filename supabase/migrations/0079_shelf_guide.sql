-- 0079: the shelf guide (owner's point 76, Nov 2026), under the company rule (CLAUDE.md): the
-- guide is AI-style analytics, so it is a recommendation; an admin accepts, changes or rejects
-- each week's guide, and store staff see only what an admin accepted.
--
-- * The register: shelf_guide (Off, like the others). It runs in RATION's database (no outside AI
--   provider, no cost); Off: no guide is made and store staff see no lists.
-- * Each week (Monday, India time), per dark store, a guide: which items to keep within easy
--   reach, in the middle or far, and which go in the fridge (chilled and frozen items get their own
--   list, never easy / middle / far). Method "shelf_rank_v1", plain SQL scoring:
--     - picks: orders that had the item in the last 4 weeks (one trip to the shelf per order, so a
--       line of 3 counts once). Sizes of one product (0072 product_groups, live) are one item, since
--       they sit together; a loose basin and its sizes are one item.
--     - the demand forecast (0059 demand_forecasts, when made in the last 8 days): picks a week
--       times next week's forecast against the units of the last 4 weeks (kept between half and
--       double). A rise of 25 % or more is a "peak".
--     - lists by share of picks: the most-picked items making up the first 50 % of all picks are
--       easy, the next 30 % middle, the rest (and items nobody picked) far.
--     - bought together: an item in the middle or far whose most frequent partner sits in a nearer
--       list, bought with it in at least half of its orders (3 orders or more), moves one list
--       nearer, so the pair is picked in one go.
--     - heavy (5 kg or more, from the pack size): marked "keep low".
--     - chilled and frozen: a best guess from the category and name (dairy, meat and fish, batters,
--       cut fruit; frozen foods and ice cream), which an admin can change per item.
--   New stores (fewer than 100 orders in the 4 weeks) start from the Hyderabad stores' average
--   (dark stores whose name or address says Hyderabad and that have enough orders of their own).
--   The numbers above are settings (shelf_guide_settings), on the Shelf guide page.
-- * The guide is stored as a recommendation (ai_recommendations, feature shelf_guide, subject
--   shelf_guide) with its items and their reasons (shelf_guides, shelf_guide_items). Admins see the
--   reasons and approve: Accept all, or change one item's list and then accept (Edited), or Reject.
--   Accepting goes through ai_decide as the admin; the weekly job decides nothing.
-- * Store staff (the location's store_staff and admins) see only the accepted lists: names and
--   sizes, "keep low" and fridge / freezer, and this week's changes ("new this week: move to
--   easy"), with a Done tick per change or per list, recorded under the person. Where easy, middle
--   and far are in their store is theirs to decide; nothing is blocked or marked on the shelves
--   (inventory.bin is not touched).
-- * Made every Monday at 03:17 India time by the database's timetable (pg_cron job
--   ration-shelf-guide-weekly; a fixed schedule, allowed automation) when the feature is not off,
--   or by an admin (Make this week's guide now). A new guide replaces the store's guide still
--   waiting for a decision; the accepted one stays with staff until the next is accepted.
--
-- Altered here: ai_recommendations.requested_by may be null (a guide made by the weekly job; no
-- person asked).
--
-- As in 0062, nothing here runs through PUBLIC; each function is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. The register, and recommendations nobody asked for
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, notes) values
  ('shelf_guide', 'Shelf guide',
   'Each week, per dark store, which items to keep within easy reach, in the middle or far, and which go in the fridge, from the store''s picks in the last 4 weeks, items bought together, heavy items and the demand forecast. An admin accepts, changes or rejects each week''s guide; store staff see only the accepted lists and decide where things go.',
   'Share of guides accepted with few changes; staff tick the week''s changes as done.', 'Store staff keep items where they are.', 0, '{local}',
   'Runs in RATION''s database: no outside AI provider, no cost. Made every Monday (03:17 India time) when not off, or by Make this week''s guide now.')
on conflict (key) do nothing;

alter table public.ai_recommendations alter column requested_by drop not null;
comment on column public.ai_recommendations.requested_by is 'The person who asked; null for a recommendation made on a schedule (the weekly shelf guide)';

-- ---------------------------------------------------------------------------------------------
-- 2. Settings, cold items, guides, items and Done ticks
-- ---------------------------------------------------------------------------------------------
create table public.shelf_guide_settings (
  id boolean primary key default true check (id),
  weeks integer not null default 4 check (weeks between 1 and 12),                       -- picks counted over
  easy_share numeric(4, 3) not null default 0.5 check (easy_share > 0 and easy_share < 1),   -- share of picks the easy list covers
  middle_share numeric(4, 3) not null default 0.3 check (middle_share > 0 and middle_share < 1),
  min_orders integer not null default 100 check (min_orders between 0 and 100000),     -- fewer: start from the average
  average_place text not null default 'Hyderabad' check (length(trim(average_place)) between 2 and 60),
  heavy_grams integer not null default 5000 check (heavy_grams between 500 and 100000),
  together_share numeric(4, 3) not null default 0.5 check (together_share between 0.1 and 1),
  peak_rise numeric(4, 3) not null default 0.25 check (peak_rise between 0.05 and 5),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (easy_share + middle_share <= 1)
);
insert into public.shelf_guide_settings default values;
alter table public.shelf_guide_settings enable row level security;
create policy "shelf_guide_settings admin read" on public.shelf_guide_settings for select using (public.is_admin());

-- An admin's word on whether an item goes in the fridge (chilled), the freezer (frozen) or on a
-- shelf (none), over the guess. Keyed by the item: a product, or a product group (all its sizes).
create table public.shelf_cold_items (
  item_key uuid primary key,
  cold text not null check (cold in ('none', 'chilled', 'frozen')),
  set_by uuid references public.profiles (id) on delete set null,
  set_at timestamptz not null default now()
);
alter table public.shelf_cold_items enable row level security;
create policy "shelf_cold_items admin read" on public.shelf_cold_items for select using (public.is_admin());

create table public.shelf_guides (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  week_start date not null,                                 -- Monday, India time
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited', 'rejected', 'replaced')),
  basis text not null check (basis in ('own', 'average')),  -- this store's picks, or the Hyderabad stores' average
  average_from uuid[] not null default '{}',
  orders_counted integer not null,                          -- this store's orders in the weeks counted
  weeks integer not null,
  method text not null default 'shelf_rank_v1',
  made_by uuid references public.profiles (id) on delete set null,   -- null: the weekly job
  -- Clock time, not the transaction's: the newest guide and decision are found by these.
  made_at timestamptz not null default clock_timestamp(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  previous_guide_id uuid references public.shelf_guides (id) on delete set null   -- the accepted guide this one followed
);
create unique index shelf_guides_one_pending on public.shelf_guides (store_id) where status = 'pending';
create index shelf_guides_store_idx on public.shelf_guides (store_id, made_at desc);
alter table public.shelf_guides enable row level security;
create policy "shelf_guides admin read" on public.shelf_guides for select using (public.is_admin());

create table public.shelf_guide_items (
  guide_id uuid not null references public.shelf_guides (id) on delete cascade,
  item_key uuid not null,                                   -- the product group (live), else the product
  group_id uuid references public.product_groups (id) on delete set null,
  product_ids uuid[] not null,                              -- the sizes listed at the store
  name text not null,
  sizes text[] not null default '{}',
  category text,
  suggested text not null check (suggested in ('easy', 'middle', 'far', 'fridge')),
  chosen text check (chosen in ('easy', 'middle', 'far', 'fridge')),     -- an admin's change before accepting
  final text check (final in ('easy', 'middle', 'far', 'fridge')),       -- what was accepted
  previous text check (previous in ('easy', 'middle', 'far', 'fridge')), -- in the guide accepted before (null: new)
  cold text check (cold in ('chilled', 'frozen')),
  heavy boolean not null default false,
  rank integer not null,
  score numeric not null,
  reasons jsonb not null default '{}',                      -- admins only: picks, rank, bought with, forecast
  primary key (guide_id, item_key)
);
alter table public.shelf_guide_items enable row level security;
create policy "shelf_guide_items admin read" on public.shelf_guide_items for select using (public.is_admin());

-- Store staff's Done ticks: per change (item_key) or per list (item_key null), by the person.
create table public.shelf_guide_done (
  id uuid primary key default gen_random_uuid(),
  guide_id uuid not null references public.shelf_guides (id) on delete cascade,
  list text not null check (list in ('easy', 'middle', 'far', 'fridge')),
  item_key uuid,
  done_by uuid not null references public.profiles (id) on delete cascade,
  done_at timestamptz not null default now()
);
create unique index shelf_guide_done_one on public.shelf_guide_done (guide_id, list, coalesce(item_key, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.shelf_guide_done enable row level security;
create policy "shelf_guide_done admin read" on public.shelf_guide_done for select using (public.is_admin());

-- ---------------------------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------------------------
-- The Monday that starts the India-time week of p_at.
create or replace function public.shelf_week_start(p_at timestamptz)
returns date language sql immutable set search_path = public as $$
  select date_trunc('week', (p_at at time zone 'Asia/Kolkata'))::date;
$$;

-- A best guess at chilled or frozen from the category and name (null: a shelf item). Admins
-- correct it per item (shelf_cold_items).
create or replace function public.shelf_cold_guess(p_name text, p_category_slug text)
returns text language sql immutable set search_path = public as $$
  select case
    when coalesce(p_category_slug, '') ~ 'syrups$' then null
    when coalesce(p_category_slug, '') ~ '(^ice-creams|frozen)' or coalesce(p_name, '') ~* '(\mfrozen\M|\mice[- ]?creams?\M|\mkulfi\M)' then 'frozen'
    when coalesce(p_category_slug, '') ~ '^dairy-bread-eggs-(milk|curd-yogurt|paneer-tofu|cheese-butter|lassi-milkshakes|batter)$'
      or coalesce(p_category_slug, '') ~ '^chicken-meat-fish-(fish-seafood|fresh-meat|mutton|sausage-salami-ham)$'
      or (p_category_slug = 'instant-food-idli-dosa-batter' and coalesce(p_name, '') ~* '\mbatter\M')
      or (p_category_slug = 'vegetables-fruits-freshly-cut-sprouts' and coalesce(p_name, '') ~* '(\mcut\M|\msprouts\M|\msprouted\M|peeled|diced|chopped|salad)') then 'chilled'
  end;
$$;

-- Grams (or millilitres) in one pack, from its size (0072) or its unit label ("5 kg", "4 x 200 ml").
create or replace function public.shelf_weight_grams(p_label text, p_amount integer, p_unit text)
returns integer language sql immutable set search_path = public as $$
  select case when p_unit in ('g', 'ml') and p_amount is not null then p_amount
              else (select case when s.unit in ('g', 'ml') then s.amount end from public.size_parse(p_label) s) end;
$$;

-- Orders that reached the shelves (picked or about to be): not unpaid, unconfirmed or cancelled.
create or replace function public.shelf_order_counts(p_status public.order_status)
returns boolean language sql immutable set search_path = public as $$
  select p_status::text not in ('pending_payment', 'awaiting_confirmation', 'awaiting_customer', 'cancelled');
$$;

-- Whose picks the guide uses: this store's own, or (a new store) the average of the dark stores
-- in the settings' place that have enough orders.
create or replace function public.shelf_guide_basis(p_store_id uuid, p_at timestamptz,
  out basis text, out orders integer, out average_from uuid[])
language plpgsql stable security definer set search_path = public as $$
declare
  s public.shelf_guide_settings%rowtype;
  v_since timestamptz;
begin
  select * into s from public.shelf_guide_settings;
  v_since := p_at - make_interval(days => 7 * s.weeks);
  orders := (select count(*) from public.orders o
              where o.store_id = p_store_id and o.created_at >= v_since and o.created_at < p_at and public.shelf_order_counts(o.status));
  average_from := '{}';
  basis := 'own';
  if orders < s.min_orders then
    average_from := array(
      select st.id from public.stores st
       where st.kind = 'dark_store' and st.id <> p_store_id
         and position(lower(trim(s.average_place)) in lower(st.name || ' ' || st.address)) > 0
         and (select count(*) from public.orders o
               where o.store_id = st.id and o.created_at >= v_since and o.created_at < p_at and public.shelf_order_counts(o.status)) >= greatest(s.min_orders, 1)
       order by st.code);
    if cardinality(average_from) > 0 then
      basis := 'average';
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The method (shelf_rank_v1): every item listed at the store, its list and its reasons
-- ---------------------------------------------------------------------------------------------
create or replace function public.shelf_guide_core(p_store_id uuid, p_at timestamptz default now())
returns table (item_key uuid, group_id uuid, product_ids uuid[], name text, sizes text[], category text, list text,
               cold text, heavy boolean, rank integer, score numeric, reasons jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  s public.shelf_guide_settings%rowtype;
  b record;
  v_since timestamptz;
  v_src uuid[];
  v_nsrc integer;
begin
  select * into s from public.shelf_guide_settings;
  select * into b from public.shelf_guide_basis(p_store_id, p_at);
  v_since := p_at - make_interval(days => 7 * s.weeks);
  v_src := case when b.basis = 'average' then b.average_from else array[p_store_id] end;
  v_nsrc := greatest(cardinality(v_src), 1);
  return query
  with listed as (
    select p.id as product_id, p.name as pname, p.unit_label, p.size_sort, p.size_amount, p.size_unit, c.slug as cat_slug, c.name as cat_name,
           case when g.status = 'ok' then g.id end as gid, case when g.status = 'ok' then g.name end as gname,
           coalesce(case when g.status = 'ok' then g.id end, p.id) as k
      from public.inventory i
      join public.products p on p.id = i.product_id
      join public.categories c on c.id = p.category_id
      left join public.product_groups g on g.id = p.group_id
     where i.store_id = p_store_id and i.listed and p.is_active and not p.is_basin
  ), items as (
    select l.k, case when bool_or(l.gid is not null) then l.k end as gid,
           coalesce(min(l.gname), min(l.pname)) as iname,
           array_agg(l.product_id order by l.size_sort, l.unit_label, l.product_id) as pids,
           array_agg(l.unit_label order by l.size_sort, l.unit_label, l.product_id) as isizes,
           min(l.cat_name) as icat,
           max(public.shelf_weight_grams(l.unit_label, l.size_amount, l.size_unit)) as weight_g,
           max(public.shelf_cold_guess(l.pname, l.cat_slug)) as cold_guess   -- 'frozen' sorts after 'chilled'
      from listed l group by l.k
  ), olines as (
    select o.id as order_id, oi.product_id, oi.quantity, coalesce(case when g.status = 'ok' then g.id end, p.id) as k
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      left join public.product_groups g on g.id = p.group_id
     where o.store_id = any(v_src) and o.created_at >= v_since and o.created_at < p_at and public.shelf_order_counts(o.status)
  ), trips as (
    select distinct ol.order_id, ol.k from olines ol
  ), picks as (
    select t.k, count(*) as n from trips t group by t.k
  ), by_size as (
    select l.k, jsonb_agg(jsonb_build_object('size', l.unit_label, 'picks', x.n) order by l.size_sort, l.unit_label) as j
      from listed l
      join (select ol.product_id, count(distinct ol.order_id) as n from olines ol group by ol.product_id) x on x.product_id = l.product_id
     group by l.k
  ), units as (
    select ol.k, sum(ol.quantity) as u from olines ol group by ol.k
  ), fc as (
    select l.k, sum(f.next_7) as next_7
      from listed l join public.demand_forecasts f on f.store_id = p_store_id and f.product_id = l.product_id
     where f.made_at > p_at - interval '8 days'
     group by l.k
  ), pairs as (
    select a.k, bb.k as other, count(*) as n
      from trips a join trips bb on bb.order_id = a.order_id and bb.k <> a.k
     where a.k in (select it.k from items it) and bb.k in (select it.k from items it)
     group by a.k, bb.k
  ), top_pairs as (
    select pr.k, pr.other, pr.n, row_number() over (partition by pr.k order by pr.n desc, pr.other) as rn from pairs pr
  ), scored as (
    select it.*, coalesce(pk.n, 0) as picks,
           round(coalesce(pk.n, 0)::numeric / s.weeks / v_nsrc, 2) as per_week,
           ov.cold as cold_set,
           case when ov.cold = 'none' then null when ov.cold is not null then ov.cold else it.cold_guess end as icold,
           coalesce(it.weight_g, 0) >= s.heavy_grams as iheavy,
           fc.next_7,
           case when b.basis = 'own' and fc.next_7 is not null and coalesce(un.u, 0) > 0
                then greatest(0.5, least(2.0, fc.next_7 / (un.u::numeric / s.weeks))) end as factor
      from items it
      left join picks pk on pk.k = it.k
      left join units un on un.k = it.k
      left join fc on fc.k = it.k
      left join public.shelf_cold_items ov on ov.item_key = it.k
  ), ranked as (
    select sc.*, round(sc.per_week * coalesce(sc.factor, 1), 3) as iscore from scored sc
  ), pooled as (
    select r.*,
           row_number() over w_pool as irank,
           count(*) over (partition by r.icold is not null) as pool_n,
           coalesce(sum(r.iscore) over (w_pool rows between unbounded preceding and 1 preceding), 0) as before,
           sum(r.iscore) over (partition by r.icold is not null) as total
      from ranked r
    window w_pool as (partition by r.icold is not null order by r.iscore desc, r.iname, r.k)
  ), based as (
    select po.*,
           case when po.icold is not null then 'fridge'
                when po.iscore <= 0 or po.total <= 0 then 'far'
                when po.before / po.total < s.easy_share then 'easy'
                when po.before / po.total < s.easy_share + s.middle_share then 'middle'
                else 'far' end as base_list
      from pooled po
  ), finished as (
    select bs.*, tp.other as partner, tp.n as partner_n, pb.iname as partner_name,
           case when bs.base_list in ('middle', 'far') and bs.picks >= 3 and pb.base_list in ('easy', 'middle')
                     and array_position(array['easy', 'middle', 'far'], pb.base_list) < array_position(array['easy', 'middle', 'far'], bs.base_list)
                     and tp.n::numeric / bs.picks >= s.together_share
                then case bs.base_list when 'far' then 'middle' else 'easy' end
                else bs.base_list end as ilist
      from based bs
      left join top_pairs tp on tp.k = bs.k and tp.rn = 1
      left join based pb on pb.k = tp.other
  )
  select f.k, f.gid, f.pids, f.iname, f.isizes, f.icat, f.ilist, f.icold, f.iheavy, f.irank::integer, f.iscore,
         jsonb_strip_nulls(jsonb_build_object(
           'basis', b.basis,
           'weeks', s.weeks,
           'picks', case when b.basis = 'average' then round(f.picks::numeric / v_nsrc, 1) else f.picks end,
           'per_week', f.per_week,
           'rank', f.irank, 'of', f.pool_n,
           'share_before', case when f.total > 0 then round(f.before / f.total, 3) end,
           'by_size', case when b.basis = 'own' and cardinality(f.pids) > 1 then (select bz.j from by_size bz where bz.k = f.k) end,
           'bought_with', (select jsonb_agg(jsonb_build_object('name', pi.iname, 'orders', tp2.n) order by tp2.rn)
                             from top_pairs tp2 join items pi on pi.k = tp2.other where tp2.k = f.k and tp2.rn <= 3),
           'forecast_next_7', round(f.next_7, 1),
           'forecast_change', case when f.factor is not null then round(f.factor - 1, 2) end,
           'peak', case when f.factor is not null and f.factor - 1 >= s.peak_rise then true end,
           'weight_g', f.weight_g,
           'heavy', f.iheavy,
           'cold', f.icold,
           'cold_set', case when f.cold_set is not null then 'admin' when f.icold is not null then 'guess' end,
           'list_by_picks', f.base_list,
           'together', case when f.ilist <> f.base_list then jsonb_build_object('name', f.partner_name, 'orders', f.partner_n, 'of', f.picks) end))
    from finished f
   order by f.icold is not null, f.irank;
end;
$$;

-- Makes a guide for one dark store for p_at's week, as the person asking (or the weekly job: no
-- person), and stores it as a recommendation waiting for an admin. A guide of the store still
-- waiting is replaced (its recommendation rejected: "Replaced by a newer guide").
create or replace function public.shelf_guide_make(p_store_id uuid, p_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.shelf_guide_settings%rowtype;
  st public.stores%rowtype;
  b record;
  v_id uuid;
  v_rec uuid;
  r record;
begin
  select * into st from public.stores where id = p_store_id;
  if not found or st.kind <> 'dark_store' then
    raise exception 'NOT_A_DARK_STORE' using errcode = 'P0001';
  end if;
  select * into s from public.shelf_guide_settings;
  select * into b from public.shelf_guide_basis(p_store_id, p_at);

  for r in select g.id, g.recommendation_id from public.shelf_guides g where g.store_id = p_store_id and g.status = 'pending' for update loop
    update public.shelf_guides set status = 'replaced', decided_by = auth.uid(), decided_at = clock_timestamp(), decision_note = 'Replaced by a newer guide' where id = r.id;
    update public.ai_recommendations set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = 'Replaced by a newer guide'
     where id = r.recommendation_id and status = 'pending';
  end loop;

  insert into public.shelf_guides (store_id, week_start, basis, average_from, orders_counted, weeks, made_by)
  values (p_store_id, public.shelf_week_start(p_at), b.basis, b.average_from, b.orders, s.weeks, auth.uid())
  returning id into v_id;
  insert into public.shelf_guide_items (guide_id, item_key, group_id, product_ids, name, sizes, category, suggested, cold, heavy, rank, score, reasons)
  select v_id, c.item_key, c.group_id, c.product_ids, c.name, c.sizes, c.category, c.list, c.cold, c.heavy, c.rank, c.score, c.reasons
    from public.shelf_guide_core(p_store_id, p_at) c;

  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status)
  values ('shelf_guide', 'shelf_guide', v_id::text, auth.uid(),
          jsonb_build_object('store', st.code, 'week_start', public.shelf_week_start(p_at), 'basis', b.basis, 'orders', b.orders, 'weeks', s.weeks,
                             'average_from', (select coalesce(jsonb_agg(x.code order by x.code), '[]'::jsonb) from public.stores x where x.id = any(b.average_from))),
          jsonb_build_object('guide_id', v_id,
                             'lists', (select coalesce(jsonb_object_agg(q.suggested, q.n), '{}'::jsonb)
                                         from (select i.suggested, count(*) as n from public.shelf_guide_items i where i.guide_id = v_id group by i.suggested) q),
                             'items', (select coalesce(jsonb_object_agg(i.item_key, i.suggested), '{}'::jsonb) from public.shelf_guide_items i where i.guide_id = v_id)),
          null, 'shelf_rank_v1', 'pending')
  returning id into v_rec;
  update public.shelf_guides set recommendation_id = v_rec where id = v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The weekly job (a fixed schedule: allowed automation). It only makes guides for an admin to
--    decide on; it changes no stock, order, price or account, and accepts nothing.
-- ---------------------------------------------------------------------------------------------
create or replace function public.run_shelf_guide_weekly()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer := 0;
  v_week date := public.shelf_week_start(now());
  r record;
begin
  if not coalesce((select mode <> 'off' from public.ai_features where key = 'shelf_guide'), false) then
    return 0;
  end if;
  for r in select st.id from public.stores st
            where st.kind = 'dark_store'
              and not exists (select 1 from public.shelf_guides g where g.store_id = st.id and g.week_start = v_week and g.status <> 'replaced')
            order by st.code loop
    perform public.shelf_guide_make(r.id, now());
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_shelf_guide_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-shelf-guide-weekly', '47 21 * * 0', 'select public.run_shelf_guide_weekly()');  -- Monday 03:17 India time
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-shelf-guide-weekly', '47 21 * * 0', 'select public.run_shelf_guide_weekly()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6. Admins: the guide with its reasons, make one now, change an item's list, accept or reject,
--    fridge or shelf per item, and the settings
-- ---------------------------------------------------------------------------------------------
create or replace function public.shelf_guide_json(p_guide_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', g.id, 'store_id', g.store_id, 'week_start', g.week_start, 'status', g.status, 'basis', g.basis,
    'average_from', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'code', x.code) order by x.code), '[]'::jsonb)
                       from public.stores x where x.id = any(g.average_from)),
    'orders_counted', g.orders_counted, 'weeks', g.weeks, 'method', g.method, 'recommendation_id', g.recommendation_id,
    'made_at', g.made_at, 'made_by', (select full_name from public.profiles where id = g.made_by), 'by_schedule', g.made_by is null,
    'decided_at', g.decided_at, 'decided_by', (select full_name from public.profiles where id = g.decided_by), 'decision_note', g.decision_note,
    'previous_guide_id', g.previous_guide_id)
    from public.shelf_guides g where g.id = p_guide_id;
$$;

create or replace function public.admin_shelf_guide(p_store_id uuid, p_guide_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  v_current uuid;
  v_prev uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('shelf_guide') then
    return jsonb_build_object('off', true, 'feature', 'shelf_guide');
  end if;
  if (select kind from public.stores where id = p_store_id) is distinct from 'dark_store' then
    raise exception 'NOT_A_DARK_STORE' using errcode = 'P0001';
  end if;
  v_current := (select id from public.shelf_guides where store_id = p_store_id and status in ('accepted', 'edited') order by decided_at desc limit 1);
  v_id := coalesce((select id from public.shelf_guides where id = p_guide_id and store_id = p_store_id),
                   (select id from public.shelf_guides where store_id = p_store_id and status = 'pending'),
                   (select id from public.shelf_guides where store_id = p_store_id order by made_at desc limit 1));
  -- What staff would see as this week's change: against the guide accepted before (or, while
  -- waiting, the current one).
  v_prev := coalesce((select previous_guide_id from public.shelf_guides where id = v_id and status in ('accepted', 'edited')),
                     case when (select status from public.shelf_guides where id = v_id) = 'pending' then v_current end);
  return jsonb_build_object(
    'store', (select jsonb_build_object('id', id, 'name', name, 'code', code) from public.stores where id = p_store_id),
    'settings', (select to_jsonb(x) - 'id' from public.shelf_guide_settings x),
    'current_guide_id', v_current,
    'guide', public.shelf_guide_json(v_id),
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'week_start', g.week_start, 'status', g.status, 'made_at', g.made_at) order by g.made_at desc), '[]'::jsonb)
                 from (select * from public.shelf_guides where store_id = p_store_id order by made_at desc limit 12) g),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                  'key', i.item_key, 'group_id', i.group_id, 'product_ids', i.product_ids, 'name', i.name, 'sizes', i.sizes, 'category', i.category,
                  'suggested', i.suggested, 'chosen', i.chosen, 'final', i.final, 'list', coalesce(i.final, i.chosen, i.suggested),
                  'previous', case when i.final is not null then i.previous else (select pi.final from public.shelf_guide_items pi where pi.guide_id = v_prev and pi.item_key = i.item_key) end,
                  'cold', i.cold, 'heavy', i.heavy, 'rank', i.rank, 'score', i.score, 'reasons', i.reasons,
                  'cold_now', (select c.cold from public.shelf_cold_items c where c.item_key = i.item_key))
                order by i.cold is not null, i.rank), '[]'::jsonb)
                from public.shelf_guide_items i where i.guide_id = v_id),
    'compared_with', v_prev);
end;
$$;

create or replace function public.admin_shelf_make(p_store_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('shelf_guide') then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  return public.shelf_guide_make(p_store_id, now());
end;
$$;

-- Change one item's list before accepting (null, or the suggestion: back to the suggestion).
create or replace function public.admin_shelf_set_list(p_guide_id uuid, p_item_key uuid, p_list text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_list is not null and p_list not in ('easy', 'middle', 'far', 'fridge') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select status from public.shelf_guides where id = p_guide_id for update) is distinct from 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  update public.shelf_guide_items set chosen = case when p_list = suggested then null else p_list end
   where guide_id = p_guide_id and item_key = p_item_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- Accept (with any changes: Edited) or reject a waiting guide, as the admin, through ai_decide.
create or replace function public.admin_shelf_decide(p_guide_id uuid, p_decision text, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  g public.shelf_guides%rowtype;
  v_prev uuid;
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_decision not in ('accept', 'reject') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into g from public.shelf_guides where id = p_guide_id for update;
  if not found or g.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' then
    v_status := 'rejected';
  else
    v_prev := (select id from public.shelf_guides where store_id = g.store_id and status in ('accepted', 'edited') order by decided_at desc limit 1);
    v_status := case when exists (select 1 from public.shelf_guide_items where guide_id = g.id and chosen is not null) then 'edited' else 'accepted' end;
    update public.shelf_guide_items i set final = coalesce(i.chosen, i.suggested),
           previous = (select pi.final from public.shelf_guide_items pi where pi.guide_id = v_prev and pi.item_key = i.item_key)
     where i.guide_id = g.id;
  end if;
  if g.recommendation_id is not null then
    perform public.ai_decide(g.recommendation_id, v_status, p_note,
                             case when v_status <> 'rejected' then jsonb_build_object('shelf_guide_id', g.id,
                               'changed', (select count(*) from public.shelf_guide_items where guide_id = g.id and chosen is not null)) end);
  end if;
  update public.shelf_guides set status = v_status, decided_by = auth.uid(), decided_at = clock_timestamp(), decision_note = nullif(trim(p_note), ''),
         previous_guide_id = v_prev
   where id = g.id;
  return v_status;
end;
$$;

-- Fridge (chilled), freezer (frozen), shelf (none) or back to the guess (null), from the next guide.
create or replace function public.admin_shelf_set_cold(p_item_key uuid, p_cold text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_cold is not null and p_cold not in ('none', 'chilled', 'frozen') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.products where id = p_item_key) and not exists (select 1 from public.product_groups where id = p_item_key) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_cold is null then
    delete from public.shelf_cold_items where item_key = p_item_key;
  else
    insert into public.shelf_cold_items (item_key, cold, set_by, set_at) values (p_item_key, p_cold, auth.uid(), now())
    on conflict (item_key) do update set cold = excluded.cold, set_by = excluded.set_by, set_at = excluded.set_at;
  end if;
end;
$$;

create or replace function public.admin_shelf_settings_update(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.shelf_guide_settings set
      weeks = coalesce((p_patch->>'weeks')::integer, weeks),
      easy_share = coalesce((p_patch->>'easy_share')::numeric, easy_share),
      middle_share = coalesce((p_patch->>'middle_share')::numeric, middle_share),
      min_orders = coalesce((p_patch->>'min_orders')::integer, min_orders),
      average_place = coalesce(nullif(trim(p_patch->>'average_place'), ''), average_place),
      heavy_grams = coalesce((p_patch->>'heavy_grams')::integer, heavy_grams),
      together_share = coalesce((p_patch->>'together_share')::numeric, together_share),
      peak_rise = coalesce((p_patch->>'peak_rise')::numeric, peak_rise),
      updated_at = now(), updated_by = auth.uid();
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Store staff: the accepted lists (no reasons, no numbers) and Done ticks
-- ---------------------------------------------------------------------------------------------
create or replace function public.staff_shelf_lists(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  g public.shelf_guides%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('shelf_guide') then
    return jsonb_build_object('off', true, 'feature', 'shelf_guide');
  end if;
  select * into g from public.shelf_guides where store_id = p_store_id and status in ('accepted', 'edited') order by decided_at desc limit 1;
  if not found then
    return jsonb_build_object('store', (select jsonb_build_object('id', id, 'name', name) from public.stores where id = p_store_id), 'guide', null, 'lists', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'store', (select jsonb_build_object('id', id, 'name', name) from public.stores where id = p_store_id),
    'guide', jsonb_build_object('id', g.id, 'week_start', g.week_start, 'approved_at', g.decided_at, 'first', g.previous_guide_id is null),
    'lists', (select jsonb_agg(jsonb_build_object(
                'list', l.list,
                'done', d.id is not null, 'done_by', (select full_name from public.profiles where id = d.done_by), 'done_at', d.done_at,
                'changes', (select count(*) from public.shelf_guide_items i where i.guide_id = g.id and i.final = l.list
                              and g.previous_guide_id is not null and i.previous is distinct from i.final),
                'items', (select coalesce(jsonb_agg(jsonb_build_object(
                            'key', i.item_key, 'name', i.name, 'sizes', i.sizes, 'heavy', i.heavy, 'cold', i.cold,
                            'change', case when g.previous_guide_id is null or i.previous is not distinct from i.final then null
                                           when i.previous is null then 'new' else 'moved' end,
                            'from', case when g.previous_guide_id is not null then i.previous end,
                            'done', di.id is not null, 'done_by', (select full_name from public.profiles where id = di.done_by))
                          order by (g.previous_guide_id is not null and i.previous is distinct from i.final) desc, i.rank), '[]'::jsonb)
                            from public.shelf_guide_items i
                            left join public.shelf_guide_done di on di.guide_id = g.id and di.list = l.list and di.item_key = i.item_key
                           where i.guide_id = g.id and i.final = l.list))
              order by l.ord)
                from (values ('easy', 1), ('middle', 2), ('far', 3), ('fridge', 4)) l(list, ord)
                left join public.shelf_guide_done d on d.guide_id = g.id and d.list = l.list and d.item_key is null));
end;
$$;

-- Done (or not) for one change (p_item_key) or a whole list, on the store's current guide, by the person.
create or replace function public.staff_shelf_done(p_guide_id uuid, p_list text, p_item_key uuid default null, p_done boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.shelf_guides%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into g from public.shelf_guides where id = p_guide_id;
  if not found or not public.is_location_staff(g.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('shelf_guide') then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  if g.status not in ('accepted', 'edited')
     or g.id <> (select id from public.shelf_guides where store_id = g.store_id and status in ('accepted', 'edited') order by decided_at desc limit 1) then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_list not in ('easy', 'middle', 'far', 'fridge') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A tick per item is for this week's changes only.
  if p_item_key is not null and not exists (select 1 from public.shelf_guide_items i where i.guide_id = g.id and i.item_key = p_item_key and i.final = p_list
                                              and g.previous_guide_id is not null and i.previous is distinct from i.final) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(p_done, true) then
    insert into public.shelf_guide_done (guide_id, list, item_key, done_by) values (g.id, p_list, p_item_key, auth.uid())
    on conflict do nothing;
  else
    delete from public.shelf_guide_done where guide_id = g.id and list = p_list and item_key is not distinct from p_item_key;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Grants: nothing through PUBLIC; the method and the job for no app role
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  public.shelf_week_start(timestamptz),
  public.shelf_cold_guess(text, text),
  public.shelf_weight_grams(text, integer, text),
  public.shelf_order_counts(public.order_status),
  public.shelf_guide_basis(uuid, timestamptz),
  public.shelf_guide_core(uuid, timestamptz),
  public.shelf_guide_make(uuid, timestamptz),
  public.shelf_guide_json(uuid),
  public.run_shelf_guide_weekly(),
  public.schedule_shelf_guide_job()
  from public, anon, authenticated, service_role;

revoke execute on function
  public.admin_shelf_guide(uuid, uuid),
  public.admin_shelf_make(uuid),
  public.admin_shelf_set_list(uuid, uuid, text),
  public.admin_shelf_decide(uuid, text, text),
  public.admin_shelf_set_cold(uuid, text),
  public.admin_shelf_settings_update(jsonb),
  public.staff_shelf_lists(uuid),
  public.staff_shelf_done(uuid, text, uuid, boolean)
  from public, anon, service_role;
grant execute on function
  public.admin_shelf_guide(uuid, uuid),
  public.admin_shelf_make(uuid),
  public.admin_shelf_set_list(uuid, uuid, text),
  public.admin_shelf_decide(uuid, text, text),
  public.admin_shelf_set_cold(uuid, text),
  public.admin_shelf_settings_update(jsonb),
  public.staff_shelf_lists(uuid),
  public.staff_shelf_done(uuid, text, uuid, boolean)
  to authenticated;
