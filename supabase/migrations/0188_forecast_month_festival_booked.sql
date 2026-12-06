-- 0188 (build "forecast", pause of 6 Dec 2026; next-level review points 147 and 144): the demand forecast knows
-- the 1st of the month and festivals, and the "what to buy" list counts the morning deliveries already booked.
-- Built on what exists, no second system: the demand forecast (0059, AI, Off until switched on), its reorder
-- suggestions ("what to buy", 0059's report_admin_reorder_suggestions_core), the festival calendar (0119),
-- morning deliveries (0144) and "Needs you today" (0178).
--
-- 1. Point 147, a forecast that knows the 1st of the month and festivals (AI: it serves, a person decides).
--    The nightly forecast (method "ses_dow_cal_v2", recorded with every forecast; it was "ses_dow_v1") is 0059's
--    weekdays and smoothing with a calendar on top:
--      - month start: days 1 to N of each month (Settings, 5) sell more, by a factor: +30% to start (Settings);
--      - festivals: a festival's own items (festival_items, matched to products as the festival planner does,
--        core.dish_spec_matches) sell more on the D days before its day (Settings, 3), +50% to start (Settings).
--    Learned from real orders once there is enough history, else the Settings values:
--      - month start, after 3 months (Settings, 90 days): the item's units a day on days 1 to N against the other
--        days, over its last year; an item that sold on fewer than 30 days uses its location's (all items), and a
--        location with less history the Settings value;
--      - festivals, after a year (Settings, 365 days) and once last year's day of that festival is in the calendar:
--        the item's units a day in the D days before last year's day against the 28 days before them; an item with
--        little to go on uses the festival's items together at that location, and otherwise the Settings value.
--    History days that were boosted are divided by their factor before fitting (so the 1st of the month does not
--    lift every day), and the forecast days are multiplied by theirs; the accuracy is measured the same way. Each
--    forecast keeps its month factor, where it came from (item, store or settings) and the boosted days of its
--    next 14 days (demand_forecasts.month_factor, month_basis, calendar). It feeds what already reads the stored
--    forecast: the "what to buy" list, the low-stock levels (0087) and point 144's "falling short" line. Nothing is
--    sent or ordered by it. Off (the register): nothing changes, as before.
-- 2. Point 144, buying that counts what is already booked (plain counting, not AI; with the forecast On or Off):
--    - the "what to buy" list counts the morning deliveries families booked and paid for that are not made into
--      orders yet (morning_days planned, of active bookings), from tomorrow to the end of its horizon (the supplier's
--      lead time plus the cover days). The forecast (or the 28-day average) already holds the usual morning orders,
--      so only what is booked beyond the usual is added: the larger of the usual and the booked, never both
--      (booked_extra: booked less the last 28 days' morning orders a day times the days). New columns: booked,
--      booked_extra, short_by;
--    - short_by: what the forecast (or the average) and the bookings beyond the usual need before a supplier order
--      placed now can arrive (its lead time, at least a day), less stock free now and what is on order;
--    - "Needs you today" (0178) gets an early "falling short" line under Stock: the items with a short_by, with the
--      item, the store and the shortfall (the five largest), opening the "what to buy" list of the store with the
--      most, filtered to them (/buying/suggestions?view=short&store=...). Information only; a person orders.
-- 3. Settings (forecast_settings, one row, in the settings log as "forecast"): Console > Settings > Stock and
--    freshness > "Forecast: month start and festivals".
--
-- Replaced (latest definitions in brackets): report_demand_forecast_core (0059; dropped and made again with four
-- more columns), report_demand_forecast_report_core (0059), refresh_demand_forecasts (0059),
-- report_admin_reorder_suggestions_core and admin_reorder_suggestions (0059; dropped and made again with three more
-- columns), core.needs_you_today (0178; one block added under Stock, marked "forecast build").
-- Altered: demand_forecasts (columns month_factor, month_basis, calendar; method's default).
-- New: forecast_settings (+ its settings-log trigger), core.forecast_month_factors, core.forecast_festival_days,
-- core.forecast_boosts, core.falling_short, public.admin_forecast_settings, public.admin_set_forecast_settings.
-- As in 0062, nothing here runs without a login; cores only for the database owner.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.forecast_settings (
  id boolean primary key default true check (id),
  -- Month start: days 1 to month_start_days of each month, + month_start_pct % until learned.
  month_start_days integer not null default 5 check (month_start_days between 1 and 10),
  month_start_pct numeric not null default 30 check (month_start_pct between 0 and 200),
  -- Festivals: a festival's own items on the festival_days days before its day, + festival_pct % until learned.
  festival_days integer not null default 3 check (festival_days between 1 and 14),
  festival_pct numeric not null default 50 check (festival_pct between 0 and 400),
  -- Learned from real orders once the history is this long (the owner: 3 months, a year).
  learn_month_days integer not null default 90 check (learn_month_days between 30 and 730),
  learn_festival_days integer not null default 365 check (learn_festival_days between 180 and 1095),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.forecast_settings (id) values (true) on conflict do nothing;
alter table public.forecast_settings enable row level security;  -- no policies: the functions below
revoke all on table public.forecast_settings from public, anon, authenticated;
grant select on table public.forecast_settings to service_role;
create trigger log_setting_change after update on public.forecast_settings
  for each row execute function core.log_setting_change('forecast');
comment on table public.forecast_settings is 'The demand forecast''s calendar (0188, point 147): month start and festival boosts until learned from real orders, and how much history learning needs. The forecast is AI and only serves.';

-- What each stored forecast's calendar was (the method's new parts).
alter table public.demand_forecasts
  add column month_factor numeric,
  add column month_basis text check (month_basis is null or month_basis in ('item', 'store', 'settings')),
  add column calendar jsonb not null default '{}'::jsonb;
alter table public.demand_forecasts alter column method set default 'ses_dow_cal_v2';

-- ---------------------------------------------------------------------------------------------
-- 2. The calendar: month start and festival factors (pure reads)
-- ---------------------------------------------------------------------------------------------
-- Month start, learned from real orders over the last year to p_as_of (orders as the forecast counts them, with
-- Console 2's lists): one row per item that can learn (product_id set: 3 months of its own history and 30 days it
-- sold) and one per location that can (product_id null: 3 months of history, all items together). Items and
-- locations that cannot are left out: the forecast uses the location's, then the Settings value.
create or replace function core.forecast_month_factors(p_store_id uuid, p_product_id uuid, p_as_of date, p_exclude uuid[] default null, p_only uuid[] default null)
returns table (store_id uuid, product_id uuid, factor numeric, basis text)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.forecast_settings where id),
  daily as (
    select o.store_id, i.product_id, (o.created_at at time zone 'Asia/Kolkata')::date as day, sum(i.quantity)::numeric as units
      from public.orders o join public.order_items i on i.order_id = o.id
     where o.store_id in (select x.id from public.stores x where x.kind in ('dark_store', 'godown') and (p_store_id is null or x.id = p_store_id))
       and o.created_at >= ((p_as_of - 364)::timestamp at time zone 'Asia/Kolkata') and o.created_at < ((p_as_of + 1)::timestamp at time zone 'Asia/Kolkata')
       and i.quantity > 0
       and (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3
  ), keyed as (
    -- Each item, and each location (product_id null).
    select d.store_id, d.product_id, min(d.day) as first, count(*) as sale_days,
           coalesce(sum(d.units) filter (where extract(day from d.day) <= s.month_start_days), 0) as u_start,
           coalesce(sum(d.units) filter (where extract(day from d.day) > s.month_start_days), 0) as u_other
      from daily d, s where p_product_id is null or d.product_id = p_product_id group by d.store_id, d.product_id
    union all
    select d.store_id, null, min(d.day), count(distinct d.day),
           coalesce(sum(d.units) filter (where extract(day from d.day) <= s.month_start_days), 0),
           coalesce(sum(d.units) filter (where extract(day from d.day) > s.month_start_days), 0)
      from daily d, s group by d.store_id
  ), rated as (
    select k.*, c.n_start, c.n_other
      from keyed k
      cross join s
      cross join lateral (select count(*) filter (where extract(day from g) <= s.month_start_days) as n_start,
                                 count(*) filter (where extract(day from g) > s.month_start_days) as n_other
                            from generate_series(k.first::timestamp, p_as_of::timestamp, interval '1 day') g) c
     where p_as_of - k.first + 1 >= s.learn_month_days and (k.product_id is null or k.sale_days >= 30)
  )
  select r.store_id, r.product_id,
         round(least(3, greatest(0.5, (r.u_start / r.n_start) / (r.u_other / r.n_other))), 3),
         case when r.product_id is null then 'store' else 'item' end
    from rated r
   where r.n_start > 0 and r.n_other > 0 and r.u_other > 0;
$$;

-- Festival days from p_from to p_to: for every festival whose boosted days (the D days before its day) touch
-- them, every product its items match, at each location: the day, the factor, the festival and where the factor
-- came from. Learned (item, else the festival's items together at the location) from last year's same festival
-- once the location has a year of orders and last year's day is in the calendar; else the Settings value.
create or replace function core.forecast_festival_days(p_store_id uuid, p_product_id uuid, p_from date, p_to date, p_exclude uuid[] default null, p_only uuid[] default null)
returns table (store_id uuid, product_id uuid, day date, factor numeric, festival text, festival_day date, basis text)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.forecast_settings where id),
  occ as (
    select f.id as festival_id, f.name, fd.day as fday,
           (select max(p.day) from public.festival_dates p where p.festival_id = f.id and p.day < fd.day - 180) as prev
      from public.festivals f join public.festival_dates fd on fd.festival_id = f.id, s
     where f.active and fd.day - s.festival_days <= p_to and fd.day - 1 >= p_from
  ), items as (
    select distinct it.festival_id, m.product_id
      from core.dish_spec_matches(array(
             select row(x.id::text, x.words, x.category_slug, x.not_words, x.quantity, x.unit, null, true)::core.dish_spec
               from public.festival_items x where x.festival_id in (select o.festival_id from occ o))) m
      join public.festival_items it on it.id::text = m.key
     where p_product_id is null or m.product_id = p_product_id
  ), locs as (
    select x.id, (select min(o.created_at) from public.orders o where o.store_id = x.id) as first_at
      from public.stores x where x.kind in ('dark_store', 'godown') and (p_store_id is null or x.id = p_store_id)
  ), learnable as (
    -- A year of the location's orders, and last year's day with its 28 days before in that history.
    select o.festival_id, o.fday, o.prev, l.id as store_id
      from occ o cross join locs l, s
     where o.prev is not null and l.first_at is not null
       and (l.first_at at time zone 'Asia/Kolkata')::date <= least(o.fday - s.learn_festival_days, o.prev - s.festival_days - 28)
  ), sales as (
    select w.festival_id, w.fday, w.store_id, i.product_id,
           coalesce(sum(i.quantity) filter (where (o.created_at at time zone 'Asia/Kolkata')::date >= w.prev - s.festival_days), 0)::numeric as u_before,
           coalesce(sum(i.quantity) filter (where (o.created_at at time zone 'Asia/Kolkata')::date < w.prev - s.festival_days), 0)::numeric as u_base
      from learnable w cross join s
      join public.orders o on o.store_id = w.store_id
       and o.created_at >= ((w.prev - s.festival_days - 28)::timestamp at time zone 'Asia/Kolkata')
       and o.created_at < (w.prev::timestamp at time zone 'Asia/Kolkata')
      join public.order_items i on i.order_id = o.id and i.quantity > 0
      join items it on it.festival_id = w.festival_id and it.product_id = i.product_id
     where (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3, 4
  ), fest_all as (
    select x.festival_id, x.fday, x.store_id, sum(x.u_before) as u_before, sum(x.u_base) as u_base from sales x group by 1, 2, 3
  )
  select l.id, it.product_id, dd::date, f.factor, o.name, o.fday, f.basis
    from occ o
    join items it on it.festival_id = o.festival_id
    cross join locs l
    cross join s
    cross join lateral generate_series((o.fday - s.festival_days)::timestamp, (o.fday - 1)::timestamp, interval '1 day') dd
    left join learnable w on w.festival_id = o.festival_id and w.fday = o.fday and w.store_id = l.id
    left join sales x on x.festival_id = o.festival_id and x.fday = o.fday and x.store_id = l.id and x.product_id = it.product_id
    left join fest_all a on a.festival_id = o.festival_id and a.fday = o.fday and a.store_id = l.id
    cross join lateral (
      select case when w.store_id is not null and coalesce(x.u_base, 0) >= 5
                    then round(least(5, greatest(0.5, (x.u_before / s.festival_days) / (x.u_base / 28))), 3)
                  when w.store_id is not null and coalesce(a.u_base, 0) > 0
                    then round(least(5, greatest(0.5, (a.u_before / s.festival_days) / (a.u_base / 28))), 3)
                  else round(1 + s.festival_pct / 100.0, 3) end as factor,
             case when w.store_id is not null and coalesce(x.u_base, 0) >= 5 then 'item'
                  when w.store_id is not null and coalesce(a.u_base, 0) > 0 then 'store'
                  else 'settings' end as basis
    ) f
   where dd::date between p_from and p_to;
$$;

-- The boosts of a stored calendar in words for the lists: "month start" and each festival's name.
create or replace function core.forecast_boosts(p_calendar jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(b order by k), '[]'::jsonb)
    from (select 'month start' as b, 0 as k where jsonb_array_length(coalesce(p_calendar->'month'->'days', '[]'::jsonb)) > 0
          union
          select e->>'festival', 1 from jsonb_array_elements(coalesce(p_calendar->'festivals', '[]'::jsonb)) e) x;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The forecast with its calendar (0059's core, made again with four more columns)
-- ---------------------------------------------------------------------------------------------
drop function public.report_demand_forecast_core(uuid, uuid, uuid[], uuid[], date);

-- As 0059 (70 days of history; the last 56 fit the next 14 days; the 56 before the last 14 forecast those 14 for
-- the accuracy), with the calendar: each day's factor (month start x festival) divides the history before the
-- fit and multiplies the forecast and the accuracy's forecast. Factors of 1 give 0059's numbers exactly.
create function public.report_demand_forecast_core(
  p_store_id uuid default null, p_product_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null, p_as_of date default null
) returns table (store_id uuid, product_id uuid, as_of date, level numeric, dow_index numeric[], forecast numeric[], next_7 numeric, next_14 numeric,
                 history_days integer, observed_days integer, censored_days integer, adjusted_days integer, wanted_while_out integer, units_history numeric,
                 mape numeric, wape numeric, bias numeric, error_sd numeric, accuracy_days integer,
                 method text, month_factor numeric, month_basis text, calendar jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_as_of date := coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date - 1);
  v_set public.forecast_settings;
  v_next integer[] := array(select extract(isodow from v_as_of + g)::int from generate_series(1, 14) g order by g);
  v_test integer[] := array(select extract(isodow from v_as_of - 14 + g)::int from generate_series(1, 14) g order by g);
  -- Day g (1 .. 84) is v_as_of - 70 + g: 1 .. 70 the history, 71 .. 84 the next 14 days.
  v_start boolean[];
  cf numeric[];
  ff numeric[];
  vals numeric[];
  r record;
  f record;
  b record;
  i integer;
  k integer;
  a numeric;
  e numeric;
  n integer;
  n_pos integer;
  s_abs numeric;
  s_act numeric;
  s_err numeric;
  s_sq numeric;
  s_pct numeric;
begin
  select * into v_set from public.forecast_settings where id;
  v_start := array(select extract(day from v_as_of - 70 + g) <= v_set.month_start_days from generate_series(1, 84) g order by g);
  for r in
    with h as (
      select h.store_id as sid, h.product_id as pid,
             array_agg(h.adjusted order by h.day) as vals,
             array_agg(extract(isodow from h.day)::int order by h.day) as dows,
             count(*) filter (where h.day > v_as_of - 56 and not h.censored)::int as observed,
             count(*) filter (where h.day > v_as_of - 56 and h.censored)::int as censored,
             count(*) filter (where h.day > v_as_of - 56 and not h.censored and h.out_fraction > 0)::int as adjusted,
             coalesce(sum(h.wanted_while_out) filter (where h.day > v_as_of - 56), 0)::int as wanted,
             coalesce(sum(h.units) filter (where h.day > v_as_of - 56), 0) as units
        from public.report_demand_history_core(p_store_id, p_product_id, v_as_of - 69, v_as_of, p_exclude, p_only) h
       group by h.store_id, h.product_id
    ), mf as (
      select * from core.forecast_month_factors(p_store_id, p_product_id, v_as_of, p_exclude, p_only)
    ), fe as (
      select x.store_id as fsid, x.product_id as fpid, array_agg(x.day order by x.day) as days, array_agg(x.factor order by x.day) as factors,
             jsonb_agg(jsonb_build_object('festival', x.festival, 'day', x.festival_day, 'on', x.day, 'factor', x.factor, 'basis', x.basis) order by x.day, x.festival) as info
        from core.forecast_festival_days(p_store_id, p_product_id, v_as_of - 69, v_as_of + 14, p_exclude, p_only) x
       group by x.store_id, x.product_id
    )
    select h.*, coalesce(mi.factor, ms.factor, round(1 + v_set.month_start_pct / 100.0, 3)) as mfac,
           case when mi.factor is not null then 'item' when ms.factor is not null then 'store' else 'settings' end as mbasis,
           fe.days as fdays, fe.factors as ffactors, fe.info as finfo
      from h
      left join mf mi on mi.store_id = h.sid and mi.product_id = h.pid
      left join mf ms on ms.store_id = h.sid and ms.product_id is null
      left join fe on fe.fsid = h.sid and fe.fpid = h.pid
  loop
    continue when r.units = 0 and r.wanted = 0;
    -- Each day's factor: the month start's on days 1 to N, times the largest festival factor of that day.
    ff := array_fill(1::numeric, array[84]);
    if r.fdays is not null then
      for i in 1 .. array_length(r.fdays, 1) loop
        k := r.fdays[i] - (v_as_of - 70);
        if k between 1 and 84 and r.ffactors[i] > ff[k] then ff[k] := r.ffactors[i]; end if;
      end loop;
    end if;
    cf := array(select (case when v_start[g] then r.mfac else 1 end) * ff[g] from generate_series(1, 84) g order by g);
    vals := array(select r.vals[g] / cf[g] from generate_series(1, 70) g order by g);
    select * into f from public.forecast_series(vals[15:70], r.dows[15:70], v_next);
    select * into b from public.forecast_series(vals[1:56], r.dows[1:56], v_test);
    n := 0; n_pos := 0; s_abs := 0; s_act := 0; s_err := 0; s_sq := 0; s_pct := 0;
    for i in 1 .. 14 loop
      a := r.vals[56 + i];
      continue when a is null;
      e := round(b.forecast[i] * cf[56 + i], 2) - a;
      n := n + 1;
      s_abs := s_abs + abs(e);
      s_act := s_act + a;
      s_err := s_err + e;
      s_sq := s_sq + e * e;
      if a > 0 then
        n_pos := n_pos + 1;
        s_pct := s_pct + abs(e) / a;
      end if;
    end loop;
    store_id := r.sid;
    product_id := r.pid;
    as_of := v_as_of;
    level := f.level;
    dow_index := f.dow_index;
    forecast := array(select round(f.forecast[g] * cf[70 + g], 2) from generate_series(1, 14) g order by g);
    next_7 := (select sum(x) from unnest(forecast[1:7]) x);
    next_14 := (select sum(x) from unnest(forecast) x);
    history_days := 56;
    observed_days := r.observed;
    censored_days := r.censored;
    adjusted_days := r.adjusted;
    wanted_while_out := r.wanted;
    units_history := r.units;
    mape := case when n_pos > 0 then round(s_pct / n_pos, 4) end;
    wape := case when s_act > 0 then round(s_abs / s_act, 4) end;
    bias := case when s_act > 0 then round(s_err / s_act, 4) end;
    error_sd := case when n > 0 then round(sqrt(s_sq / n), 4) end;
    accuracy_days := n;
    method := 'ses_dow_cal_v2';
    month_factor := r.mfac;
    month_basis := r.mbasis;
    -- The boosted days of the next 14 (what a person reads beside the forecast).
    calendar := jsonb_build_object(
      'month', jsonb_build_object('days_1_to', v_set.month_start_days, 'factor', r.mfac, 'basis', r.mbasis,
                                  'days', coalesce((select jsonb_agg(v_as_of + g order by g) from generate_series(1, 14) g where v_start[70 + g] and r.mfac <> 1), '[]'::jsonb)),
      'festivals', coalesce((select jsonb_agg(x) from jsonb_array_elements(r.finfo) x where (x->>'on')::date > v_as_of and (x->>'factor')::numeric <> 1), '[]'::jsonb));
    return next;
  end loop;
end;
$$;

-- The Forecast report (Reports > Forecast), as 0059 with the method of each forecast, its month factor, the
-- boosted days ahead (calendar) and, in the list, each item's boosts in words.
create or replace function public.report_demand_forecast_report_core(
  p_store_id uuid, p_product_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null, p_stored boolean default false
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_live boolean := not p_stored or p_exclude is not null or p_only is not null;
  v_as_of date;
  v_made timestamptz;
  v_method text;
  v_items jsonb;
  v_item jsonb;
  v_row public.demand_forecasts%rowtype;
begin
  if v_live then
    v_as_of := (now() at time zone 'Asia/Kolkata')::date - 1;
    v_made := now();
    v_method := 'ses_dow_cal_v2';
    select coalesce(jsonb_agg(x order by (x->>'next_7')::numeric desc, x->>'name'), '[]'::jsonb) into v_items
      from (select jsonb_build_object('product_id', c.product_id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
                                      'next_7', c.next_7, 'next_14', c.next_14, 'per_day', round(c.next_7 / 7, 2),
                                      'mape', c.mape, 'wape', c.wape, 'bias', c.bias, 'accuracy_days', c.accuracy_days,
                                      'observed_days', c.observed_days, 'censored_days', c.censored_days, 'adjusted_days', c.adjusted_days,
                                      'wanted_while_out', c.wanted_while_out, 'units_history', c.units_history,
                                      'boosts', core.forecast_boosts(c.calendar)) as x
              from public.report_demand_forecast_core(p_store_id, null, p_exclude, p_only) c join public.products p on p.id = c.product_id) y;
  else
    select max(f.as_of), max(f.made_at), max(f.method) into v_as_of, v_made, v_method from public.demand_forecasts f where f.store_id = p_store_id;
    select coalesce(jsonb_agg(x order by (x->>'next_7')::numeric desc, x->>'name'), '[]'::jsonb) into v_items
      from (select jsonb_build_object('product_id', f.product_id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
                                      'next_7', f.next_7, 'next_14', f.next_14, 'per_day', round(f.next_7 / 7, 2),
                                      'mape', f.mape, 'wape', f.wape, 'bias', f.bias, 'accuracy_days', f.accuracy_days,
                                      'observed_days', f.observed_days, 'censored_days', f.censored_days, 'adjusted_days', f.adjusted_days,
                                      'wanted_while_out', f.wanted_while_out, 'units_history', f.units_history,
                                      'boosts', core.forecast_boosts(f.calendar)) as x
              from public.demand_forecasts f join public.products p on p.id = f.product_id where f.store_id = p_store_id) y;
  end if;
  v_as_of := coalesce(v_as_of, (now() at time zone 'Asia/Kolkata')::date - 1);

  if p_product_id is not null then
    if v_live then
      select c.store_id, c.product_id, now(), c.as_of, c.method, c.level, c.dow_index, c.forecast, c.next_7, c.next_14, c.history_days, c.observed_days,
             c.censored_days, c.adjusted_days, c.wanted_while_out, c.units_history, c.mape, c.wape, c.bias, c.error_sd, c.accuracy_days,
             c.month_factor, c.month_basis, c.calendar
        into v_row from public.report_demand_forecast_core(p_store_id, p_product_id, p_exclude, p_only) c;
    else
      select * into v_row from public.demand_forecasts f where f.store_id = p_store_id and f.product_id = p_product_id;
    end if;
    select jsonb_build_object(
             'product_id', p.id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
             'method', coalesce(v_row.method, 'ses_dow_cal_v2'), 'level', v_row.level, 'dow_index', to_jsonb(v_row.dow_index),
             'mape', v_row.mape, 'wape', v_row.wape, 'bias', v_row.bias, 'error_sd', v_row.error_sd, 'accuracy_days', v_row.accuracy_days,
             'month_factor', v_row.month_factor, 'month_basis', v_row.month_basis, 'calendar', coalesce(v_row.calendar, '{}'::jsonb),
             'history', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'units', h.units, 'adjusted', h.adjusted, 'censored', h.censored,
                                                                      'out_fraction', h.out_fraction, 'wanted_while_out', h.wanted_while_out,
                                                                      'forecast', case when not v_live then (select d.units from public.demand_forecast_days d
                                                                                                             where d.store_id = p_store_id and d.product_id = p_product_id and d.day = h.day) end)
                                                   order by h.day)
                                    from public.report_demand_history_core(p_store_id, p_product_id, v_as_of - 55, v_as_of, p_exclude, p_only) h), '[]'::jsonb),
             'forecast', case when v_row.forecast is null then '[]'::jsonb
                              else (select jsonb_agg(jsonb_build_object('day', v_row.as_of + k::int, 'units', x) order by k) from unnest(v_row.forecast) with ordinality u(x, k)) end)
      into v_item
      from public.products p where p.id = p_product_id;
  end if;
  return jsonb_build_object('store_id', p_store_id, 'as_of', v_as_of, 'made_at', v_made, 'method', coalesce(v_method, 'ses_dow_cal_v2'), 'live', v_live,
                            'settings', (select to_jsonb(s) - 'id' - 'updated_by' from public.forecast_settings s where s.id),
                            'items', v_items, 'item', v_item);
end;
$$;

-- The nightly forecasts, as 0059, with the method and the calendar kept with each.
create or replace function public.refresh_demand_forecasts(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_as_of date := (now() at time zone 'Asia/Kolkata')::date - 1;
  v_n integer := 0;
  r record;
begin
  for r in select * from public.report_demand_forecast_core(p_store_id, null, null, null, v_as_of) loop
    insert into public.demand_forecasts (store_id, product_id, made_at, as_of, method, level, dow_index, forecast, next_7, next_14, history_days, observed_days,
                                         censored_days, adjusted_days, wanted_while_out, units_history, mape, wape, bias, error_sd, accuracy_days,
                                         month_factor, month_basis, calendar)
    values (r.store_id, r.product_id, now(), r.as_of, r.method, r.level, r.dow_index, r.forecast, r.next_7, r.next_14, r.history_days, r.observed_days,
            r.censored_days, r.adjusted_days, r.wanted_while_out, r.units_history, r.mape, r.wape, r.bias, r.error_sd, r.accuracy_days,
            r.month_factor, r.month_basis, r.calendar)
    on conflict (store_id, product_id) do update set
      made_at = excluded.made_at, as_of = excluded.as_of, method = excluded.method, level = excluded.level, dow_index = excluded.dow_index,
      forecast = excluded.forecast, next_7 = excluded.next_7, next_14 = excluded.next_14, history_days = excluded.history_days,
      observed_days = excluded.observed_days, censored_days = excluded.censored_days, adjusted_days = excluded.adjusted_days,
      wanted_while_out = excluded.wanted_while_out, units_history = excluded.units_history, mape = excluded.mape, wape = excluded.wape,
      bias = excluded.bias, error_sd = excluded.error_sd, accuracy_days = excluded.accuracy_days,
      month_factor = excluded.month_factor, month_basis = excluded.month_basis, calendar = excluded.calendar;
    insert into public.demand_forecast_days (store_id, product_id, day, units, made_at, made_as_of)
    select r.store_id, r.product_id, r.as_of + k::int, x, now(), r.as_of from unnest(r.forecast) with ordinality u(x, k)
    on conflict (store_id, product_id, day) do update set units = excluded.units, made_at = excluded.made_at, made_as_of = excluded.made_as_of;
    v_n := v_n + 1;
  end loop;
  -- Items no longer forecast at the refreshed locations: their forecast and future days go.
  delete from public.demand_forecasts f where (p_store_id is null or f.store_id = p_store_id) and f.made_at < now();
  delete from public.demand_forecast_days d where (p_store_id is null or d.store_id = p_store_id) and d.day > v_as_of and d.made_at < now();
  delete from public.demand_forecast_days d where d.day < v_as_of - 120;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. "What to buy" counts the mornings already booked (0059's core and its public function, three more columns)
-- ---------------------------------------------------------------------------------------------
drop function public.admin_reorder_suggestions(uuid, bigint, integer, integer);
drop function public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[]);

-- As 0059, plus the morning deliveries booked (plain counting; with the forecast On or Off):
--   booked        units of the planned mornings of active bookings at this location, from tomorrow to the end of the
--                 horizon (lead time + cover days), not made into orders yet (once made, their stock is held);
--   booked_extra  what is booked beyond the usual (the last 28 days' morning orders a day x the days), which the
--                 forecast or the average already holds; never below 0;
--   short_by      before a supplier order placed now can arrive (the lead time, at least a day): the forecast (or
--                 the average) and the bookings beyond the usual, less stock free now and on order; 0 when enough.
-- The suggestion covers at least short_by. Items with only bookings (no sales yet) are listed too.
create function public.report_admin_reorder_suggestions_core(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2,
  p_exclude uuid[] default null, p_only uuid[] default null
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text,
                 basis text, forecast_wape numeric, booked integer, booked_extra numeric, short_by integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - interval '28 days';
  v_today date := core.ist_today();
  v_use boolean := coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'demand_forecast'), false);
  v_lists boolean := p_exclude is not null or p_only is not null;
begin
  return query
  with sold as (
    -- Sales, net of returns.
    select m.product_id, -sum(m.quantity)::numeric as units
      from public.stock_movements m
     where m.store_id = p_store_id and m.kind in ('sale', 'return') and m.created_at >= v_from
       and (not v_lists or public.report_order_passes((select x.id from public.orders x where x.order_number = m.reference), p_exclude, p_only))
     group by m.product_id
  ), outage as (
    -- Hours out of stock in the window, so slow sales while out are not read as low demand.
    select o.product_id, sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 86400.0 as days_out
      from public.stock_outages o where o.store_id = p_store_id and coalesce(o.ended_at, now()) > v_from group by o.product_id
  ), ordered as (
    select l.product_id, sum(greatest(0, l.quantity_ordered - l.quantity_received - l.quantity_rejected))::int as qty
      from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id
     where po.store_id = p_store_id and po.status in ('draft', 'sent', 'partly_received') group by l.product_id
  ), fc as (
    -- The demand forecast (AI register: demand_forecast), when it is not off.
    select f.product_id, f.forecast, f.error_sd, f.wape
      from public.demand_forecasts f
     where v_use and not v_lists and f.store_id = p_store_id and f.made_at > now() - interval '2 days'
    union all
    select c.product_id, c.forecast, c.error_sd, c.wape
      from public.report_demand_forecast_core(p_store_id, null, p_exclude, p_only) c
     where v_use and v_lists
  ), bk as (
    -- forecast build (point 144): the mornings families booked and paid for, not made into orders yet.
    select di.product_id, d.on_date, sum(di.quantity)::numeric as units
      from public.morning_days d
      join public.morning_bookings mb on mb.id = d.booking_id
      join public.morning_day_items di on di.day_id = d.id
     where mb.store_id = p_store_id and mb.status = 'active' and d.status = 'planned' and d.order_id is null
       and d.on_date > v_today and d.on_date <= v_today + 400
     group by di.product_id, d.on_date
  ), usual as (
    -- The morning orders of the last 28 days a day (the forecast and the average already hold them).
    select it.product_id, sum(it.quantity)::numeric / 28 as per_day
      from public.orders o join public.order_items it on it.order_id = o.id
     where o.store_id = p_store_id and o.channel = 'morning' and o.created_at >= v_from and it.quantity > 0
       and o.status not in ('pending_payment', 'cancelled', 'refunded')
       and (not v_lists or public.report_order_passes(o.id, p_exclude, p_only))
     group by it.product_id
  ), base as (
    select i.product_id, (i.quantity - i.reserved) as available, coalesce(od.qty, 0) as on_order,
           greatest(1, 28 - least(27, coalesce(ou.days_out, 0)))::numeric as days_in,
           coalesce(sd.units, 0) as units,
           sp.supplier_id, s.name as supplier, coalesce(s.lead_time_days, 2) as lead, coalesce(sp.case_size, 1) as case_size,
           coalesce(sp.min_order_qty, 1) as moq, coalesce(sp.last_price, (select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = i.product_id)) as price,
           fc.forecast, coalesce(fc.error_sd, 0) as error_sd, fc.wape,
           coalesce(us.per_day, 0) as usual,
           coalesce((select sum(k.units) from bk k where k.product_id = i.product_id and k.on_date <= v_today + coalesce(s.lead_time_days, 2) + p_cover_days), 0) as booked_h,
           coalesce((select sum(k.units) from bk k where k.product_id = i.product_id and k.on_date <= v_today + greatest(coalesce(s.lead_time_days, 2), 1)), 0) as booked_l
      from public.inventory i
      left join sold sd on sd.product_id = i.product_id
      left join outage ou on ou.product_id = i.product_id
      left join ordered od on od.product_id = i.product_id
      left join fc on fc.product_id = i.product_id
      left join usual us on us.product_id = i.product_id
      left join public.supplier_products sp on sp.product_id = i.product_id and sp.is_preferred
      left join public.suppliers s on s.id = sp.supplier_id
     where i.store_id = p_store_id and i.listed
       and (coalesce(sd.units, 0) > 0 or public.forecast_units(fc.forecast, 14) > 0 or exists (select 1 from bk k where k.product_id = i.product_id))
  ), calc as (
    select b.*,
           case when b.forecast is not null then public.forecast_units(b.forecast, b.lead + p_cover_days) end as fc_units,
           case when b.forecast is not null then public.forecast_units(b.forecast, greatest(b.lead + p_cover_days, 1)) / greatest(b.lead + p_cover_days, 1)
                else b.units / b.days_in end as daily,
           greatest(0, b.booked_h - b.usual * (b.lead + p_cover_days)) as extra_h,
           greatest(0, b.booked_l - b.usual * greatest(b.lead, 1)) as extra_l
      from base b
  ), need as (
    select c.*,
           case when c.forecast is not null then greatest(p_safety_days * c.daily, 1.65 * c.error_sd * sqrt(greatest(c.lead, 1))) end as safety,
           greatest(0, ceil((case when c.forecast is not null then public.forecast_units(c.forecast, greatest(c.lead, 1)) else c.daily * greatest(c.lead, 1) end)
                            + c.extra_l - (c.available + c.on_order)))::int as short,
           case when c.forecast is not null
                then greatest(0, ceil(c.fc_units + c.extra_h + greatest(p_safety_days * c.daily, 1.65 * c.error_sd * sqrt(greatest(c.lead, 1)))) - (c.available + c.on_order))::int
                else greatest(0, ceil(c.daily * (c.lead + p_cover_days + p_safety_days) + c.extra_h) - (c.available + c.on_order))::int end as need0
      from calc c
  ), sized as (
    select c.*, greatest(c.need0, c.short) as need,
           case when greatest(c.need0, c.short) <= 0 then 0 else greatest(c.moq, (ceil(greatest(c.need0, c.short)::numeric / c.case_size) * c.case_size)::int) end as qty,
           case when c.daily > 0 then round(c.available / c.daily, 1) end as left_days
      from need c
  ), ranked as (
    select z.*, sum(coalesce(z.price, 0) * z.qty) over (order by z.left_days nulls last, z.product_id) as running
      from sized z where z.qty > 0
  )
  select r.product_id, p.item_code, p.name, p.unit_label, r.supplier_id, r.supplier, r.available, r.on_order,
         round(r.daily, 2), r.days_in::int, r.lead, r.left_days, r.qty, r.price, coalesce(r.price, 0) * r.qty,
         p_budget is null or r.running <= p_budget,
         case when r.forecast is not null
              then format('Forecast (AI): %s units over lead time %s d + %s d cover (about %s a day%s); safety stock %s; %s available, %s on order',
                          round(r.fc_units, 1), r.lead, p_cover_days, round(r.daily, 1),
                          case when r.wape is not null then ', error ' || round(r.wape * 100) || '%' else '' end,
                          ceil(r.safety), r.available, r.on_order)
              else format('Sells %s a day (over %s days in stock); %s available, %s on order; covers lead time %s d + %s d + %s d buffer',
                          round(r.daily, 1), r.days_in::int, r.available, r.on_order, r.lead, p_cover_days, p_safety_days) end
         || case when r.booked_h > 0 then format('; %s booked for morning deliveries (%s more than usual)', r.booked_h, ceil(r.extra_h)) else '' end
         || case when r.short > 0 then format('; %s short before the supplier can deliver', r.short) else '' end
         || case when r.supplier_id is null then '. No preferred supplier set' else '' end,
         case when r.forecast is not null then 'forecast' else 'average' end,
         r.wape,
         r.booked_h::int, round(r.extra_h, 1), r.short
    from ranked r join public.products p on p.id = r.product_id
   order by r.left_days nulls last, p.name;
end;
$$;

create function public.admin_reorder_suggestions(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text,
                 basis text, forecast_wape numeric, booked integer, booked_extra numeric, short_by integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query select * from public.report_admin_reorder_suggestions_core(p_store_id, p_budget, p_cover_days, p_safety_days, null, null);
end;
$$;

-- The items falling short before a supplier order placed now can arrive, at one RATION location or all (the demo
-- store never): the "what to buy" list's own short_by, at its starting cover and safety days. Information only.
create or replace function core.falling_short(p_store_id uuid default null)
returns table (store_id uuid, product_id uuid, name text, unit_label text, short_by integer, lead_days integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  select s.id, r.product_id, r.name, r.unit_label, r.short_by, r.lead_days
    from public.stores s
    cross join lateral public.report_admin_reorder_suggestions_core(s.id) r
   where s.kind in ('dark_store', 'godown') and not s.is_demo and (p_store_id is null or s.id = p_store_id) and r.short_by > 0;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Needs you today: the early "falling short" line under Stock (0178's function, one block added)
-- ---------------------------------------------------------------------------------------------
create or replace function core.needs_you_today(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_today date := core.ist_today();
  v_lines jsonb := '[]'::jsonb;
  n integer;
  v_oldest timestamptz;
  v_amount bigint;
  v_store uuid;
  v_items jsonb;
begin
  -- ===================================================================== Money
  -- Refunds the gateway could not make (six errors, or cancelled by it): Support > Failed refunds lists them first.
  select count(*), min(r.updated_at), sum(r.amount) into n, v_oldest, v_amount
    from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
   where r.status = 'failed' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'refunds_failed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/support/refunds');
  end if;
  -- Customers' dues (failed or refused deliveries) still open: Orders > At the door, dues.
  select count(*), min(d.created_at), sum(d.owed) into n, v_oldest, v_amount
    from public.customer_dues d join public.orders o on o.id = d.order_id
   where d.status = 'open' and d.owed > 0 and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'dues_open', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/orders/door#dues');
  end if;
  -- B2B prices held by the move check (more than the setting's 30 %): Inventory > B2B prices, Waiting for you.
  select count(*), min(h.created_at) into n, v_oldest
    from public.b2b_price_holds h
   where h.status = 'pending' and (p_store_id is null or h.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'b2b_prices_held', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/b2b-prices');
  end if;
  -- Cash handovers not confirmed in time: the rider's (in the app) and the admin's (cash a store handed over).
  select count(*), min((w.details->>'at')::timestamptz), sum((w.details->>'amount')::bigint) into n, v_oldest, v_amount
    from core.cash_alerts_wanted(v_now) w
   where w.what in ('rider_unconfirmed', 'admin_unconfirmed') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_unconfirmed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/ops/cash?view=unconfirmed');
  end if;
  -- Cash above the rider limit, or above a store's alert amount; waiting since its alert opened.
  select count(*), min(a.opened_at) into n, v_oldest
    from core.cash_alerts_wanted(v_now) w
    left join public.console_alerts a on a.kind = 'cash' and a.closed_at is null and a.details->>'what' = w.what and a.details->>'key' = w.key
   where w.what in ('rider_limit', 'store_amount') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_over', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/ops/cash?view=over');
  end if;

  -- ===================================================================== Orders and delivery
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind in ('refund', 'missing_items') and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'approvals', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=refunds');
  end if;
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind = 'failed_delivery' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'failed_deliveries', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=failed_delivery');
  end if;
  -- B2B orders the shop has not confirmed: the answer is due within 30 minutes, or late (cancelled by the
  -- 5-minute job once past it).
  select count(*), min(o.created_at) into n, v_oldest
    from public.orders o
   where o.status = 'awaiting_confirmation' and o.channel = 'b2b' and o.respond_by < v_now + interval '30 minutes'
     and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'b2b_late', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/orders/history?view=b2b_waiting');
  end if;

  -- ===================================================================== Stock
  -- Low stock: the open alerts. "Open" goes to the store with the most (or the store asked for).
  select count(*), min(a.opened_at) into n, v_oldest
    from public.console_alerts a
   where a.kind = 'low_stock' and a.closed_at is null and (p_store_id is null or a.store_id = p_store_id);
  if n > 0 then
    select a.store_id into v_store from public.console_alerts a
     where a.kind = 'low_stock' and a.closed_at is null and a.store_id is not null and (p_store_id is null or a.store_id = p_store_id)
     group by a.store_id order by count(*) desc, min(a.opened_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'low_stock', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/levels' || coalesce('?store=' || v_store, ''));
  end if;
  -- (Built on the messages build's 0186 definition: its "didn't reach the phone" line is kept below.)
  -- forecast build (0188, point 144): items falling short before the supplier can deliver (booked mornings plus
  -- the forecast, or the 28-day average, pass stock plus what is on order within the lead time): the item, the
  -- store and the shortfall of the five largest; "Open" goes to the "what to buy" list of the store with the most.
  select coalesce(jsonb_agg(jsonb_build_object('store_id', f.store_id, 'store_code', s.code, 'name', f.name, 'unit_label', f.unit_label, 'short_by', f.short_by)
                            order by f.short_by desc, f.name, s.code), '[]'::jsonb)
    into v_items
    from core.falling_short(p_store_id) f join public.stores s on s.id = f.store_id;
  n := jsonb_array_length(v_items);
  if n > 0 then
    select (e->>'store_id')::uuid into v_store from jsonb_array_elements(v_items) e
     group by 1 order by count(*) desc, sum((e->>'short_by')::int) desc limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'falling_short', 'count', n, 'oldest_at', null,
                                             'items', (select jsonb_agg(e - 'store_id' order by k) from jsonb_array_elements(v_items) with ordinality x(e, k) where k <= 5),
                                             'href', '/buying/suggestions?view=short&store=' || v_store);
  end if;
  -- Supplier orders due (expected today or before) and not received; waiting since the expected day began.
  select count(*), core.ist_day_start(min(po.expected_at)) into n, v_oldest
    from public.purchase_orders po
   where po.status in ('sent', 'partly_received') and po.expected_at <= v_today and (p_store_id is null or po.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'purchase_orders', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/buying/orders?view=due' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer sheets sent and not received yet (from or to the store).
  select count(*), min(t.sent_at) into n, v_oldest
    from public.stock_transfers t
   where t.status = 'on_the_way' and (p_store_id is null or p_store_id in (t.from_store_id, t.to_store_id));
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfers_on_the_way', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=on_the_way' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer lines received short, not settled yet.
  select count(*), min(g.received_at) into n, v_oldest
    from core.transfer_open_gaps() g
   where p_store_id is null or p_store_id in (g.from_store_id, g.to_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfer_gaps', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=gaps' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Items found out of stock while packing (the register said they were there): Stock checks, to recount.
  select count(*), min(f.created_at) into n, v_oldest
    from public.pick_failures f
   where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id);
  if n > 0 then
    select f.store_id into v_store from public.pick_failures f
     where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id)
     group by f.store_id order by count(*) desc, min(f.created_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'packing_mismatch', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/checks?view=out_of_stock&store=' || v_store);
  end if;

  -- ===================================================================== Customers
  select count(*), min(t.created_at) into n, v_oldest
    from public.support_tickets t left join public.orders o on o.id = t.order_id
   where t.status not in ('resolved', 'closed') and t.first_response_at is null and t.first_response_due < v_now
     and (p_store_id is null or coalesce(t.store_id, o.store_id) = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'tickets_overdue', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support?view=overdue');
  end if;
  -- messages build (0186, point 150): messages of the last 24 hours that reached no phone and went by no SMS
  -- (core.message_not_reached): Admin > Notifications > Messages in Account lists them.
  select count(*), min(x.planned_at) into n, v_oldest
    from public.notify_sends x
   where x.planned_at >= v_now - interval '24 hours' and (x.status in ('failed', 'dropped') or x.sms = 'failed')
     and core.message_not_reached(x.kind, x.status, x.error, x.sms) and (p_store_id is null or x.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'messages_not_reached', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/notifications?view=not_reached');
  end if;

  -- ===================================================================== Stores
  -- Paused now by the busy rule, worked out as the Store log's busy section shows it (core.store_busy; the last
  -- written state can be stale until something asks again). Since when: the last written change, when it is this.
  select count(*), min(case when w.state = b.state then w.since end) into n, v_oldest
    from public.stores s cross join lateral core.store_busy(s.id) b
    left join public.store_busy_now w on w.store_id = s.id
   where s.kind = 'dark_store' and b.state in ('paused_busy', 'paused_no_riders') and (p_store_id is null or s.id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stores', 'key', 'paused_stores', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stores/log?view=paused' || coalesce('&store=' || p_store_id, '') || '#busy');
  end if;

  -- ===================================================================== Checks (they belong to no store)
  if p_store_id is null then
    -- Pricing and margins: the city-wide values still marked "to review" (no row yet counts as to review, as
    -- the page shows it).
    select count(*), min(v.updated_at) into n, v_oldest
      from public.pricing_keys k left join public.pricing_values v on v.key = k.key and v.store_id is null
     where coalesce(v.to_review, true);
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'pricing_to_review', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/pricing?view=to_review');
    end if;
    -- Account deletions past their date (the hourly job is two hours late, or something is still open) or a
    -- delivery partner's, which an admin deletes.
    select count(*), min(coalesce(d.erase_after, d.requested_at)) into n, v_oldest
      from public.account_deletions d
     where d.status = 'waiting' and (d.erase_after is null or d.erase_after < v_now - interval '2 hours');
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'deletions_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/people/deletions?view=late');
    end if;
    -- Catalogue pages Cloudflare has not forgotten after the speed settings' minutes (only once a token was
    -- seen, as the purge alert: without one the pages expire after 5 minutes by themselves).
    select count(*), min(c.queued_at) into n, v_oldest
      from public.catalog_purges c cross join public.speed_settings s cross join public.catalog_purge_state st
     where c.status = 'waiting' and c.queued_at < v_now - make_interval(mins => s.purge_alert_minutes) and st.token_seen_at is not null;
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'purges_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/reports/speed#purge');
    end if;
  end if;

  return v_lines;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Console > Settings: the forecast's calendar
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_forecast_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' || jsonb_build_object('updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = s.updated_by))
            from public.forecast_settings s where s.id);
end;
$$;

-- A patch: month_start_days, month_start_pct, festival_days, festival_pct, learn_month_days, learn_festival_days.
-- BAD_VALUE outside their ranges. The new values are used from the next forecast (the nightly job, or Refresh now).
create or replace function public.admin_set_forecast_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.forecast_settings;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v from public.forecast_settings where id;
  begin
    v.month_start_days := coalesce((p->>'month_start_days')::integer, v.month_start_days);
    v.month_start_pct := coalesce((p->>'month_start_pct')::numeric, v.month_start_pct);
    v.festival_days := coalesce((p->>'festival_days')::integer, v.festival_days);
    v.festival_pct := coalesce((p->>'festival_pct')::numeric, v.festival_pct);
    v.learn_month_days := coalesce((p->>'learn_month_days')::integer, v.learn_month_days);
    v.learn_festival_days := coalesce((p->>'learn_festival_days')::integer, v.learn_festival_days);
    update public.forecast_settings
       set month_start_days = v.month_start_days, month_start_pct = v.month_start_pct, festival_days = v.festival_days, festival_pct = v.festival_pct,
           learn_month_days = v.learn_month_days, learn_festival_days = v.learn_festival_days, updated_at = now(), updated_by = auth.uid()
     where id and (month_start_days, month_start_pct, festival_days, festival_pct, learn_month_days, learn_festival_days)
                  is distinct from (v.month_start_days, v.month_start_pct, v.festival_days, v.festival_pct, v.learn_month_days, v.learn_festival_days);
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end;
  return public.admin_forecast_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (as 0059 and 0062: nothing through PUBLIC; cores for no app role)
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  core.forecast_month_factors(uuid, uuid, date, uuid[], uuid[]),
  core.forecast_festival_days(uuid, uuid, date, date, uuid[], uuid[]),
  core.forecast_boosts(jsonb),
  core.falling_short(uuid),
  public.report_demand_forecast_core(uuid, uuid, uuid[], uuid[], date),
  public.report_demand_forecast_report_core(uuid, uuid, uuid[], uuid[], boolean),
  public.refresh_demand_forecasts(uuid),
  public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_reorder_suggestions(uuid, bigint, integer, integer), public.admin_forecast_settings(), public.admin_set_forecast_settings(jsonb)
  from public, anon, service_role;
grant execute on function public.admin_reorder_suggestions(uuid, bigint, integer, integer), public.admin_forecast_settings(), public.admin_set_forecast_settings(jsonb)
  to authenticated;
-- The AI role: the reorder suggestions as before (0055, 0059), nothing else here.
grant execute on function public.admin_reorder_suggestions(uuid, bigint, integer, integer) to ai_service;
