-- 0059: demand forecasting, delivery-time estimates, unusual-pattern alerts and price sensitivity,
-- under the company rule (CLAUDE.md): forecasting and analytics models are AI; they serve
-- (forecasts, estimates, alerts) and feed recommendations; people decide.
--
-- * The register (all Off): demand_forecast, delivery_time_estimate, analytics_alerts and
--   price_sensitivity. They run inside RATION's database (no outside AI provider, no cost): the
--   route and models on their cards are not used. Off: the pages say so, reorder suggestions use
--   their fixed 28-day average, the nightly job skips them, customers get no estimate.
-- * Demand forecast per item and RATION location (dark stores and godowns): daily units for the
--   next 14 days from order history (units ordered per day, India time). Method "ses_dow_v1":
--   day-of-week indices (each weekday's mean against the overall mean, blended towards 1 while a
--   weekday has fewer than 3 days of data) and simple exponential smoothing (alpha 0.3) of the
--   deseasonalised level over the last 56 days. Stock-outs: a day out of stock for half of it or
--   more is not a day of demand (left out, not counted as zero); a day partly out counts its units
--   scaled to the hours in stock, or its units plus the people who looked at the item while it was
--   out (unmet demand), whichever is more. Accuracy: the same method fitted on the 56 days before
--   the last 14 forecasts those 14 days; MAPE (days with sales), WAPE and bias (+ over, - under)
--   on the days in stock, and the root mean square error for safety stock.
-- * Stored forecasts (demand_forecasts, demand_forecast_days) refreshed nightly by the database job
--   (pg_cron: ration-analytics-nightly, 01:37 India time; a fixed schedule, allowed automation) or
--   by an admin (Refresh now). Each day keeps the last forecast made for it (one day ahead), so
--   past days show forecast against what was ordered.
-- * Cores with order lists as 0049 (p_exclude / p_only), so Console 2's real-numbers filter can
--   leave out its own and pushed orders: report_demand_history_core, report_demand_forecast_core,
--   report_demand_forecast_report_core, report_delivery_times_core, report_delivery_accuracy_core,
--   report_analytics_alerts_core and report_price_sensitivity_core. Only the database owner and
--   services with database access run them; the public functions check who asks and pass no lists.
-- * Reorder suggestions (0037/0049) use the forecast when demand_forecast is not off: units
--   forecast over the supplier's lead time and the cover days, plus safety stock (the larger of the
--   safety days at the forecast rate and 1.65 x the forecast error x the square root of the lead
--   time). Items with no forecast keep the 28-day average. Each row says which (basis). They stay
--   suggestions: a person creates the draft purchase orders; the assistant's purchase orders
--   (admin_reorder) are stored recommendations accepted through the human path, as before.
-- * Delivery-time estimates: expected minutes from order to delivery per dark store and hour of the
--   day (India time), from the last 28 days' 10-minute deliveries (median and 80th percentile per
--   hour, blended with the location's own while an hour has fewer than 8 orders; the promise while
--   a location has fewer than 5). Accuracy: the estimates of the 28 days before the last 7 against
--   the last 7 days' deliveries (mean absolute error, share within 5 minutes). Admins see them in
--   the control room; customers get their order's estimate (order_delivery_estimate) when the
--   feature is On.
-- * Alerts (information only; any action is a person's): refund and missing-item claims per
--   customer against the normal rate, stock lost per location against its own recent weeks, failed
--   deliveries per rider and per area (location and PIN code) against their own and the overall
--   rate, sudden demand per item against its forecast (or its 28-day average). Thresholds in
--   analytics_alert_settings (admins change them). Nothing is blocked or changed. Customers' names
--   and phone numbers are added for admins only and never reach an AI model.
-- * Price sensitivity (information): for items whose price changed (2 % or more) in the last 180
--   days, units a day before and after (days in stock, up to 14 each side) and the elasticity. It is
--   shown beside the assistant's price-change suggestion as information; it changes nothing.
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it. The
-- AI role (ai_service) gets two read-only (stable) functions and the recreated reorder suggestions.

-- ---------------------------------------------------------------------------------------------
-- 1. The register
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, notes) values
  ('demand_forecast', 'Demand forecast',
   'Forecasts daily units for the next 14 days per item and RATION location from order history (day-of-week effects, exponential smoothing; days out of stock do not count as no demand), with its accuracy beside it. Reorder suggestions and the assistant''s purchase orders use it; a person decides every order.',
   'Forecast error (WAPE) and bias over the last two weeks; fewer stock-outs and less waste.', 'Reorder suggestions use the 28-day average of sales on days in stock.', 0, '{local}',
   'Runs in RATION''s database: no outside AI provider, no cost. Refreshed nightly (01:37 India time) when not off.'),
  ('delivery_time_estimate', 'Delivery-time estimate',
   'Expected minutes from order to delivery per dark store and hour of the day, from recent deliveries. Shown to admins in the control room; On also gives customers their order''s estimate.',
   'Mean absolute error in minutes over the last 7 days; share within 5 minutes.', 'Customers see the promised time; the control room shows no estimate.', 0, '{local}',
   'Runs in RATION''s database: no outside AI provider, no cost. Refreshed nightly when not off.'),
  ('analytics_alerts', 'Unusual-pattern alerts',
   'Flags unusual patterns for admins: refund and missing-item claims per customer, stock lost per location, failed deliveries per rider and area, sudden demand for an item. Information only: nothing is blocked or changed; any action is a person''s.',
   'Share of alerts a person found worth acting on; no account blocked by it.', 'Admins read the reports (failed deliveries, stock health, support).', 0, '{local}',
   'Runs in RATION''s database. Customers'' names and numbers are shown to admins only and never sent to an AI model.'),
  ('price_sensitivity', 'Price sensitivity',
   'For items whose price changed, how units a day changed before and after (days in stock). Shown beside the assistant''s price-change suggestions as information; prices change only through Inventory, by a person.',
   'Admins find it useful when deciding prices; no price changed by it.', 'Admins compare sales before and after a price change themselves.', 0, '{local}',
   'Runs in RATION''s database: no outside AI provider, no cost.')
on conflict (key) do nothing;

-- Whether a feature is open to the person asking: On, or Admins only for an admin.
create or replace function public.ai_feature_open(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select f.mode = 'on' or (f.mode = 'admins_only' and public.is_admin()) from public.ai_features f where f.key = p_key), false);
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Stored results and settings
-- ---------------------------------------------------------------------------------------------
create table public.demand_forecasts (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  made_at timestamptz not null default now(),
  as_of date not null,                       -- the last day of history used (India time)
  method text not null default 'ses_dow_v1',
  level numeric not null,                    -- units a day before the day-of-week index
  dow_index numeric[] not null,              -- Monday .. Sunday, averaging 1
  forecast numeric[] not null,               -- units for as_of + 1 .. as_of + 14
  next_7 numeric not null,
  next_14 numeric not null,
  history_days integer not null,             -- days fitted (56)
  observed_days integer not null,            -- of those, days in stock
  censored_days integer not null,            -- out of stock half the day or more: left out
  adjusted_days integer not null,            -- partly out: scaled up
  wanted_while_out integer not null,         -- people who looked at it while it was out
  units_history numeric not null,            -- units ordered in the 56 days
  mape numeric, wape numeric, bias numeric, error_sd numeric,
  accuracy_days integer not null default 0,  -- days the accuracy was measured on
  primary key (store_id, product_id)
);
alter table public.demand_forecasts enable row level security;
create policy "demand_forecasts admin read" on public.demand_forecasts for select using (public.is_admin());

create table public.demand_forecast_days (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  day date not null,
  units numeric not null,
  made_at timestamptz not null default now(),
  made_as_of date not null,
  primary key (store_id, product_id, day)
);
create index demand_forecast_days_day_idx on public.demand_forecast_days (day);
alter table public.demand_forecast_days enable row level security;
create policy "demand_forecast_days admin read" on public.demand_forecast_days for select using (public.is_admin());

create table public.delivery_time_estimates (
  store_id uuid not null references public.stores (id) on delete cascade,
  hour smallint not null check (hour between 0 and 23),   -- India time, when the order is placed
  minutes numeric not null,
  minutes_p80 numeric not null,
  orders integer not null,                                -- deliveries in that hour behind it
  basis text not null check (basis in ('hour', 'blend', 'location', 'promise')),
  made_at timestamptz not null default now(),
  primary key (store_id, hour)
);
alter table public.delivery_time_estimates enable row level security;
create policy "delivery_time_estimates admin read" on public.delivery_time_estimates for select using (public.is_admin());

create table public.delivery_time_models (
  store_id uuid primary key references public.stores (id) on delete cascade,
  made_at timestamptz not null default now(),
  as_of date not null,
  orders integer not null,
  minutes numeric,
  minutes_p80 numeric,
  mae_minutes numeric,
  within_5_pct numeric,
  checked_orders integer not null default 0
);
alter table public.delivery_time_models enable row level security;
create policy "delivery_time_models admin read" on public.delivery_time_models for select using (public.is_admin());

-- Fixed numbers the team sets for the alerts (Reports > Alerts).
create table public.analytics_alert_settings (
  id boolean primary key default true check (id),
  refund_window_days integer not null default 90 check (refund_window_days between 14 and 365),
  refund_min_claims integer not null default 3 check (refund_min_claims between 1 and 100),
  refund_ratio numeric not null default 3 check (refund_ratio between 1 and 100),
  refund_min_rate numeric not null default 0.2 check (refund_min_rate between 0 and 1),
  recent_days integer not null default 7 check (recent_days between 1 and 30),
  baseline_days integer not null default 56 check (baseline_days between 14 and 365),
  stock_lost_ratio numeric not null default 2 check (stock_lost_ratio between 1 and 100),
  stock_lost_min_value bigint not null default 50000 check (stock_lost_min_value >= 0),   -- paise
  failed_ratio numeric not null default 2 check (failed_ratio between 1 and 100),
  failed_min integer not null default 3 check (failed_min between 1 and 100),
  demand_ratio numeric not null default 2.5 check (demand_ratio between 1 and 100),
  demand_min_units integer not null default 5 check (demand_min_units between 1 and 10000),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.analytics_alert_settings (id) values (true) on conflict do nothing;
alter table public.analytics_alert_settings enable row level security;
create policy "analytics_alert_settings admin read" on public.analytics_alert_settings for select using (public.is_admin());

-- An admin marked an alert as seen (with a note). Information about the alert only.
create table public.analytics_alert_reviews (
  alert_key text primary key,
  reviewed_by uuid not null references public.profiles (id),
  reviewed_at timestamptz not null default now(),
  note text
);
alter table public.analytics_alert_reviews enable row level security;
create policy "analytics_alert_reviews admin read" on public.analytics_alert_reviews for select using (public.is_admin());

-- Read through the functions below only.
revoke all on table public.demand_forecasts, public.demand_forecast_days, public.delivery_time_estimates, public.delivery_time_models,
  public.analytics_alert_settings, public.analytics_alert_reviews from public, anon, authenticated, service_role;
grant select on table public.demand_forecasts, public.demand_forecast_days, public.delivery_time_estimates, public.delivery_time_models,
  public.analytics_alert_settings, public.analytics_alert_reviews to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. The forecasting method (pure: the same numbers in, the same numbers out)
-- ---------------------------------------------------------------------------------------------
-- p_values: units a day, oldest first (null: a day that does not count, e.g. out of stock);
-- p_dows: each day's ISO weekday (1 Monday .. 7 Sunday); p_next_dows: the weekdays to forecast.
-- Day-of-week index: a weekday's mean over the overall mean, blended towards 1 while the weekday
-- has fewer than 3 days ((n x raw + (3 - n)) / 3), then scaled to average 1. Level: the first (up to)
-- 7 deseasonalised days' mean, then exponential smoothing over every day that counts. A weekday
-- whose index is 0 (never sells) does not move the level. Forecast: level x index, 2 decimals.
create or replace function public.forecast_series(p_values numeric[], p_dows integer[], p_next_dows integer[], p_alpha numeric default 0.3,
                                                  out level numeric, out dow_index numeric[], out forecast numeric[])
language plpgsql immutable set search_path = public as $$
declare
  n integer := coalesce(array_length(p_values, 1), 0);
  v_sum numeric[] := array_fill(0::numeric, array[7]);
  v_cnt integer[] := array_fill(0, array[7]);
  v_idx numeric[] := array_fill(1::numeric, array[7]);
  v_total numeric := 0;
  v_obs integer := 0;
  v_mean numeric;
  v_norm numeric := 0;
  v_init numeric := 0;
  v_init_n integer := 0;
  v_level numeric := 0;
  i integer;
  w integer;
begin
  for i in 1 .. n loop
    if p_values[i] is not null then
      w := p_dows[i];
      v_sum[w] := v_sum[w] + p_values[i];
      v_cnt[w] := v_cnt[w] + 1;
      v_total := v_total + p_values[i];
      v_obs := v_obs + 1;
    end if;
  end loop;
  if v_obs > 0 and v_total > 0 then
    v_mean := v_total / v_obs;
    for w in 1 .. 7 loop
      if v_cnt[w] > 0 then
        v_idx[w] := ((v_sum[w] / v_cnt[w]) / v_mean * least(v_cnt[w], 3) + greatest(0, 3 - v_cnt[w])) / 3.0;
      end if;
      v_norm := v_norm + v_idx[w];
    end loop;
    for w in 1 .. 7 loop
      v_idx[w] := v_idx[w] * 7 / v_norm;
    end loop;
    for i in 1 .. n loop
      exit when v_init_n >= 7;
      if p_values[i] is not null and v_idx[p_dows[i]] > 0 then
        v_init := v_init + p_values[i] / v_idx[p_dows[i]];
        v_init_n := v_init_n + 1;
      end if;
    end loop;
    v_level := case when v_init_n > 0 then v_init / v_init_n else 0 end;
    for i in 1 .. n loop
      if p_values[i] is not null and v_idx[p_dows[i]] > 0 then
        v_level := p_alpha * (p_values[i] / v_idx[p_dows[i]]) + (1 - p_alpha) * v_level;
      end if;
    end loop;
  end if;
  level := round(v_level, 4);
  dow_index := array(select round(x, 4) from unnest(v_idx) with ordinality u(x, k) order by k);
  forecast := array(select round(greatest(0, v_level * v_idx[d]), 2) from unnest(p_next_dows) with ordinality u(d, k) order by k);
end;
$$;

-- Units over the next p_days from a 14-day forecast (beyond 14 days: the last 7 days' average a day).
create or replace function public.forecast_units(p_forecast numeric[], p_days integer)
returns numeric language sql immutable set search_path = public as $$
  select coalesce((select sum(x) from unnest(p_forecast[1:least(greatest(p_days, 0), 14)]) x), 0)
       + greatest(p_days - 14, 0) * coalesce((select avg(x) from unnest(p_forecast[8:14]) x), 0);
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Demand history and forecasts (cores with order lists)
-- ---------------------------------------------------------------------------------------------
-- Every day from p_from to p_to (India time) for each item that sold, was out of stock or was looked
-- for while out at RATION's locations (one, or all dark stores and godowns): units ordered that day
-- (orders not waiting for payment, not cancelled or refunded; a failed delivery still counts),
-- the share of the day the item was out of stock, the people who looked at it while it was out
-- (none with p_only: not about orders), and the demand the forecast counts (adjusted; null when
-- the day does not count: out half the day or more).
create or replace function public.report_demand_history_core(
  p_store_id uuid, p_product_id uuid, p_from date, p_to date, p_exclude uuid[] default null, p_only uuid[] default null
) returns table (store_id uuid, product_id uuid, day date, units numeric, out_fraction numeric, wanted_while_out integer, adjusted numeric, censored boolean)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select (p_from::timestamp at time zone 'Asia/Kolkata') as t0, ((p_to + 1)::timestamp at time zone 'Asia/Kolkata') as t1
  ), locs as (
    select s.id from public.stores s where s.kind in ('dark_store', 'godown') and (p_store_id is null or s.id = p_store_id)
  ), sold as (
    select o.store_id, i.product_id, (o.created_at at time zone 'Asia/Kolkata')::date as day, sum(i.quantity)::numeric as units
      from bounds b, public.orders o join public.order_items i on i.order_id = o.id
     where o.store_id in (select id from locs) and o.created_at >= b.t0 and o.created_at < b.t1
       and (p_product_id is null or i.product_id = p_product_id) and i.quantity > 0
       and (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3
  ), outs as (
    select o.store_id, o.product_id, o.started_at, coalesce(o.ended_at, now()) as ended_at
      from bounds b, public.stock_outages o
     where o.store_id in (select id from locs) and (p_product_id is null or o.product_id = p_product_id)
       and o.started_at < b.t1 and coalesce(o.ended_at, now()) > b.t0
  ), views as (
    select e.store_id, e.product_id, (e.created_at at time zone 'Asia/Kolkata')::date as day, count(distinct coalesce(e.user_id::text, e.session_id))::int as people
      from bounds b, public.analytics_events e
     where p_only is null and e.event = 'product_view' and e.available <= 0 and e.product_id is not null
       and e.store_id in (select id from locs) and (p_product_id is null or e.product_id = p_product_id)
       and e.created_at >= b.t0 and e.created_at < b.t1
     group by 1, 2, 3
  ), keys as (
    select s.store_id, s.product_id from sold s
    union select o.store_id, o.product_id from outs o
    union select v.store_id, v.product_id from views v
  ), grid as (
    select k.store_id, k.product_id, d::date as day,
           (d at time zone 'Asia/Kolkata') as d0, ((d + interval '1 day') at time zone 'Asia/Kolkata') as d1
      from keys k cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  ), cov as (
    select g.store_id, g.product_id, g.day,
           least(1, coalesce(sum(extract(epoch from least(o.ended_at, g.d1) - greatest(o.started_at, g.d0))) filter (where o.started_at is not null), 0) / 86400.0) as frac
      from grid g left join outs o on o.store_id = g.store_id and o.product_id = g.product_id and o.started_at < g.d1 and o.ended_at > g.d0
     group by g.store_id, g.product_id, g.day
  )
  select c.store_id, c.product_id, c.day, coalesce(s.units, 0), round(c.frac, 3), coalesce(v.people, 0),
         case when c.frac >= 0.5 then null
              when c.frac > 0 then round(greatest(coalesce(s.units, 0) / (1 - c.frac), coalesce(s.units, 0) + coalesce(v.people, 0)), 2)
              else coalesce(s.units, 0) end,
         c.frac >= 0.5
    from cov c
    left join sold s on s.store_id = c.store_id and s.product_id = c.product_id and s.day = c.day
    left join views v on v.store_id = c.store_id and v.product_id = c.product_id and v.day = c.day
   order by c.store_id, c.product_id, c.day;
$$;

-- The forecast of each item (one, or every item that sold or was wanted) at RATION's locations as
-- of p_as_of (default: yesterday, India time): 70 days of history; the last 56 fit the forecast of
-- the next 14 days; the 56 before the last 14 forecast those 14 days for the accuracy.
create or replace function public.report_demand_forecast_core(
  p_store_id uuid default null, p_product_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null, p_as_of date default null
) returns table (store_id uuid, product_id uuid, as_of date, level numeric, dow_index numeric[], forecast numeric[], next_7 numeric, next_14 numeric,
                 history_days integer, observed_days integer, censored_days integer, adjusted_days integer, wanted_while_out integer, units_history numeric,
                 mape numeric, wape numeric, bias numeric, error_sd numeric, accuracy_days integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_as_of date := coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date - 1);
  v_next integer[] := array(select extract(isodow from v_as_of + g)::int from generate_series(1, 14) g order by g);
  v_test integer[] := array(select extract(isodow from v_as_of - 14 + g)::int from generate_series(1, 14) g order by g);
  r record;
  f record;
  b record;
  i integer;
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
  for r in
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
  loop
    continue when r.units = 0 and r.wanted = 0;
    select * into f from public.forecast_series(r.vals[15:70], r.dows[15:70], v_next);
    select * into b from public.forecast_series(r.vals[1:56], r.dows[1:56], v_test);
    n := 0; n_pos := 0; s_abs := 0; s_act := 0; s_err := 0; s_sq := 0; s_pct := 0;
    for i in 1 .. 14 loop
      a := r.vals[56 + i];
      continue when a is null;
      e := b.forecast[i] - a;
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
    forecast := f.forecast;
    next_7 := (select sum(x) from unnest(f.forecast[1:7]) x);
    next_14 := (select sum(x) from unnest(f.forecast) x);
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
    return next;
  end loop;
end;
$$;

-- The Forecast report for one location (Reports > Forecast): every item's next 7 and 14 days with
-- its accuracy and, for one item, its history (what was ordered, stock-outs, the forecast made for
-- each past day) and the next 14 days. p_stored: read the nightly forecasts (no lists); otherwise
-- (or with lists) worked out now.
create or replace function public.report_demand_forecast_report_core(
  p_store_id uuid, p_product_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null, p_stored boolean default false
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_live boolean := not p_stored or p_exclude is not null or p_only is not null;
  v_as_of date;
  v_made timestamptz;
  v_items jsonb;
  v_item jsonb;
  v_row public.demand_forecasts%rowtype;
begin
  if v_live then
    v_as_of := (now() at time zone 'Asia/Kolkata')::date - 1;
    v_made := now();
    select coalesce(jsonb_agg(x order by (x->>'next_7')::numeric desc, x->>'name'), '[]'::jsonb) into v_items
      from (select jsonb_build_object('product_id', c.product_id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
                                      'next_7', c.next_7, 'next_14', c.next_14, 'per_day', round(c.next_7 / 7, 2),
                                      'mape', c.mape, 'wape', c.wape, 'bias', c.bias, 'accuracy_days', c.accuracy_days,
                                      'observed_days', c.observed_days, 'censored_days', c.censored_days, 'adjusted_days', c.adjusted_days,
                                      'wanted_while_out', c.wanted_while_out, 'units_history', c.units_history) as x
              from public.report_demand_forecast_core(p_store_id, null, p_exclude, p_only) c join public.products p on p.id = c.product_id) y;
  else
    select max(f.as_of), max(f.made_at) into v_as_of, v_made from public.demand_forecasts f where f.store_id = p_store_id;
    select coalesce(jsonb_agg(x order by (x->>'next_7')::numeric desc, x->>'name'), '[]'::jsonb) into v_items
      from (select jsonb_build_object('product_id', f.product_id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
                                      'next_7', f.next_7, 'next_14', f.next_14, 'per_day', round(f.next_7 / 7, 2),
                                      'mape', f.mape, 'wape', f.wape, 'bias', f.bias, 'accuracy_days', f.accuracy_days,
                                      'observed_days', f.observed_days, 'censored_days', f.censored_days, 'adjusted_days', f.adjusted_days,
                                      'wanted_while_out', f.wanted_while_out, 'units_history', f.units_history) as x
              from public.demand_forecasts f join public.products p on p.id = f.product_id where f.store_id = p_store_id) y;
  end if;
  v_as_of := coalesce(v_as_of, (now() at time zone 'Asia/Kolkata')::date - 1);

  if p_product_id is not null then
    if v_live then
      select c.store_id, c.product_id, now(), c.as_of, 'ses_dow_v1', c.level, c.dow_index, c.forecast, c.next_7, c.next_14, c.history_days, c.observed_days,
             c.censored_days, c.adjusted_days, c.wanted_while_out, c.units_history, c.mape, c.wape, c.bias, c.error_sd, c.accuracy_days
        into v_row from public.report_demand_forecast_core(p_store_id, p_product_id, p_exclude, p_only) c;
    else
      select * into v_row from public.demand_forecasts f where f.store_id = p_store_id and f.product_id = p_product_id;
    end if;
    select jsonb_build_object(
             'product_id', p.id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
             'method', coalesce(v_row.method, 'ses_dow_v1'), 'level', v_row.level, 'dow_index', to_jsonb(v_row.dow_index),
             'mape', v_row.mape, 'wape', v_row.wape, 'bias', v_row.bias, 'error_sd', v_row.error_sd, 'accuracy_days', v_row.accuracy_days,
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
  return jsonb_build_object('store_id', p_store_id, 'as_of', v_as_of, 'made_at', v_made, 'method', 'ses_dow_v1', 'live', v_live,
                            'items', v_items, 'item', v_item);
end;
$$;

-- The nightly forecasts (no lists): every item at one location or at all of them. Each future day
-- keeps the newest forecast; a past day keeps the last one made for it. Writes only the forecast
-- tables.
create or replace function public.refresh_demand_forecasts(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_as_of date := (now() at time zone 'Asia/Kolkata')::date - 1;
  v_n integer := 0;
  r record;
begin
  for r in select * from public.report_demand_forecast_core(p_store_id, null, null, null, v_as_of) loop
    insert into public.demand_forecasts (store_id, product_id, made_at, as_of, method, level, dow_index, forecast, next_7, next_14, history_days, observed_days,
                                         censored_days, adjusted_days, wanted_while_out, units_history, mape, wape, bias, error_sd, accuracy_days)
    values (r.store_id, r.product_id, now(), r.as_of, 'ses_dow_v1', r.level, r.dow_index, r.forecast, r.next_7, r.next_14, r.history_days, r.observed_days,
            r.censored_days, r.adjusted_days, r.wanted_while_out, r.units_history, r.mape, r.wape, r.bias, r.error_sd, r.accuracy_days)
    on conflict (store_id, product_id) do update set
      made_at = excluded.made_at, as_of = excluded.as_of, method = excluded.method, level = excluded.level, dow_index = excluded.dow_index,
      forecast = excluded.forecast, next_7 = excluded.next_7, next_14 = excluded.next_14, history_days = excluded.history_days,
      observed_days = excluded.observed_days, censored_days = excluded.censored_days, adjusted_days = excluded.adjusted_days,
      wanted_while_out = excluded.wanted_while_out, units_history = excluded.units_history, mape = excluded.mape, wape = excluded.wape,
      bias = excluded.bias, error_sd = excluded.error_sd, accuracy_days = excluded.accuracy_days;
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
-- 5. Delivery-time estimates (cores with order lists)
-- ---------------------------------------------------------------------------------------------
-- Per dark store and hour of the day (India time, when the order was placed), from the 10-minute
-- orders delivered in the p_days days to p_as_of (1 minute to 4 hours from order to delivery).
create or replace function public.report_delivery_times_core(
  p_store_id uuid default null, p_as_of date default null, p_days integer default 28, p_exclude uuid[] default null, p_only uuid[] default null
) returns table (store_id uuid, hour integer, minutes numeric, minutes_p80 numeric, orders integer, basis text)
language sql stable security definer set search_path = public as $$
  with b as (
    select coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date) as as_of, greatest(7, least(coalesce(p_days, 28), 120)) as days
  ), locs as (
    select s.id, s.promised_minutes from public.stores s where s.kind = 'dark_store' and (p_store_id is null or s.id = p_store_id)
  ), d as (
    select o.store_id, extract(hour from o.created_at at time zone 'Asia/Kolkata')::int as hour,
           extract(epoch from o.delivered_at - o.created_at) / 60.0 as minutes
      from b, public.orders o
     where o.store_id in (select id from locs) and o.status = 'delivered' and o.channel = 'ten_min' and o.delivered_at is not null
       and o.created_at >= ((b.as_of - b.days + 1)::timestamp at time zone 'Asia/Kolkata') and o.created_at < ((b.as_of + 1)::timestamp at time zone 'Asia/Kolkata')
       and o.delivered_at - o.created_at between interval '1 minute' and interval '4 hours'
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), per_hour as (
    select d.store_id, d.hour, count(*)::int as n,
           percentile_cont(0.5) within group (order by d.minutes)::numeric as p50, percentile_cont(0.8) within group (order by d.minutes)::numeric as p80
      from d group by d.store_id, d.hour
  ), per_store as (
    select d.store_id, count(*)::int as n,
           percentile_cont(0.5) within group (order by d.minutes)::numeric as p50, percentile_cont(0.8) within group (order by d.minutes)::numeric as p80
      from d group by d.store_id
  )
  select l.id, h.hour,
         case when coalesce(s.n, 0) < 5 then l.promised_minutes::numeric
              else round((least(coalesce(ph.n, 0), 8) * coalesce(ph.p50, 0) + (8 - least(coalesce(ph.n, 0), 8)) * s.p50) / 8, 1) end,
         case when coalesce(s.n, 0) < 5 then l.promised_minutes::numeric
              else round((least(coalesce(ph.n, 0), 8) * coalesce(ph.p80, 0) + (8 - least(coalesce(ph.n, 0), 8)) * s.p80) / 8, 1) end,
         coalesce(ph.n, 0),
         case when coalesce(s.n, 0) < 5 then 'promise' when coalesce(ph.n, 0) >= 8 then 'hour' when coalesce(ph.n, 0) = 0 then 'location' else 'blend' end
    from locs l cross join generate_series(0, 23) h(hour)
    left join per_store s on s.store_id = l.id
    left join per_hour ph on ph.store_id = l.id and ph.hour = h.hour
   order by l.id, h.hour;
$$;

-- Per dark store: the last 28 days (orders, median, 80th percentile) and the accuracy: the estimates
-- from the 28 days before the last 7 against each order delivered in the last 7 days.
create or replace function public.report_delivery_accuracy_core(
  p_store_id uuid default null, p_as_of date default null, p_exclude uuid[] default null, p_only uuid[] default null
) returns table (store_id uuid, orders integer, minutes numeric, minutes_p80 numeric, mae_minutes numeric, within_5_pct numeric, checked_orders integer)
language sql stable security definer set search_path = public as $$
  with b as (
    select coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date) as as_of
  ), locs as (
    select s.id from public.stores s where s.kind = 'dark_store' and (p_store_id is null or s.id = p_store_id)
  ), d as (
    select o.store_id, o.created_at, extract(hour from o.created_at at time zone 'Asia/Kolkata')::int as hour,
           extract(epoch from o.delivered_at - o.created_at) / 60.0 as minutes
      from b, public.orders o
     where o.store_id in (select id from locs) and o.status = 'delivered' and o.channel = 'ten_min' and o.delivered_at is not null
       and o.created_at >= ((b.as_of - 27)::timestamp at time zone 'Asia/Kolkata') and o.created_at < ((b.as_of + 1)::timestamp at time zone 'Asia/Kolkata')
       and o.delivered_at - o.created_at between interval '1 minute' and interval '4 hours'
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), est as (
    select * from public.report_delivery_times_core(p_store_id, (select as_of from b) - 7, 28, p_exclude, p_only)
  ), checked as (
    select d.store_id, abs(d.minutes - e.minutes) as err
      from b, d join est e on e.store_id = d.store_id and e.hour = d.hour
     where d.created_at >= ((b.as_of - 6)::timestamp at time zone 'Asia/Kolkata') and e.basis <> 'promise'
  )
  select l.id,
         (select count(*)::int from d where d.store_id = l.id),
         (select round((percentile_cont(0.5) within group (order by d.minutes))::numeric, 1) from d where d.store_id = l.id),
         (select round((percentile_cont(0.8) within group (order by d.minutes))::numeric, 1) from d where d.store_id = l.id),
         (select round(avg(c.err)::numeric, 1) from checked c where c.store_id = l.id),
         (select round(100.0 * avg((c.err <= 5)::int), 1) from checked c where c.store_id = l.id),
         (select count(*)::int from checked c where c.store_id = l.id)
    from locs l;
$$;

-- The nightly estimates (no lists). Writes only the estimate tables.
create or replace function public.refresh_delivery_estimates(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_as_of date := (now() at time zone 'Asia/Kolkata')::date - 1;
  v_n integer;
begin
  insert into public.delivery_time_estimates (store_id, hour, minutes, minutes_p80, orders, basis, made_at)
  select t.store_id, t.hour, t.minutes, t.minutes_p80, t.orders, t.basis, now() from public.report_delivery_times_core(p_store_id, v_as_of, 28, null, null) t
  on conflict (store_id, hour) do update set minutes = excluded.minutes, minutes_p80 = excluded.minutes_p80, orders = excluded.orders,
                                             basis = excluded.basis, made_at = excluded.made_at;
  get diagnostics v_n = row_count;
  insert into public.delivery_time_models (store_id, made_at, as_of, orders, minutes, minutes_p80, mae_minutes, within_5_pct, checked_orders)
  select a.store_id, now(), v_as_of, a.orders, a.minutes, a.minutes_p80, a.mae_minutes, a.within_5_pct, a.checked_orders
    from public.report_delivery_accuracy_core(p_store_id, v_as_of, null, null) a
  on conflict (store_id) do update set made_at = excluded.made_at, as_of = excluded.as_of, orders = excluded.orders, minutes = excluded.minutes,
                                       minutes_p80 = excluded.minutes_p80, mae_minutes = excluded.mae_minutes, within_5_pct = excluded.within_5_pct,
                                       checked_orders = excluded.checked_orders;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Unusual-pattern alerts (core with order lists; information only)
-- ---------------------------------------------------------------------------------------------
-- As of p_as_of (default today, India time). Each alert: {key, kind, severity, title, detail,
-- subject, figures, href}. Customers are named by their id only here (the admins' page adds the
-- name and phone). Claims, orders, failed deliveries and lost-in-delivery lines follow their order;
-- with p_only, stock damaged or lost in the store (about no order) is left out.
create or replace function public.report_analytics_alerts_core(p_as_of date default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.analytics_alert_settings%rowtype;
  v_as_of date := coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date);
  v_end timestamptz := ((v_as_of + 1)::timestamp at time zone 'Asia/Kolkata');
  v_recent timestamptz;
  v_base timestamptz;
  v_claims_from timestamptz;
  v_day date := v_as_of - 1;
  v_lists boolean := p_exclude is not null or p_only is not null;
  v jsonb := '[]'::jsonb;
  x jsonb;
begin
  select * into s from public.analytics_alert_settings where id;
  v_recent := ((v_as_of - s.recent_days + 1)::timestamp at time zone 'Asia/Kolkata');
  v_base := v_recent - make_interval(days => s.baseline_days);
  v_claims_from := ((v_as_of - s.refund_window_days + 1)::timestamp at time zone 'Asia/Kolkata');

  -- 1. Refund and missing-item claims per customer, against the normal rate (all customers).
  with delivered as (
    select o.user_id, count(*) as orders from public.orders o
     where o.status = 'delivered' and o.delivered_at >= v_claims_from and o.delivered_at < v_end and public.report_order_passes(o.id, p_exclude, p_only)
     group by o.user_id
  ), claims as (
    select t.user_id, count(*) as claims,
           sum((select coalesce(sum(r.amount), 0) from public.support_refunds r where r.ticket_id = t.id)) as refunded
      from public.support_tickets t
     where t.created_at >= v_claims_from and t.created_at < v_end and t.order_id is not null
       and public.report_order_passes(t.order_id, p_exclude, p_only)
       and (t.category in ('missing_item', 'damaged_item', 'wrong_item', 'quality')
            or exists (select 1 from public.support_refunds r where r.ticket_id = t.id)
            or exists (select 1 from public.support_approvals a where a.ticket_id = t.id and a.kind in ('refund', 'missing_items')))
     group by t.user_id
  ), normal as (
    select coalesce((select sum(claims) from claims)::numeric / nullif((select sum(orders) from delivered), 0), 0) as rate
  ), per as (
    select c.user_id, c.claims, c.refunded, coalesce(d.orders, 0) as orders, c.claims::numeric / greatest(coalesce(d.orders, 0), 1) as rate, n.rate as normal
      from claims c left join delivered d on d.user_id = c.user_id cross join normal n
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', 'refund_abuse:' || p.user_id, 'kind', 'refund_abuse',
           'severity', case when p.claims >= 2 * s.refund_min_claims or p.rate >= 2 * s.refund_ratio * greatest(p.normal, 0.0001) then 'high' else 'medium' end,
           'title', 'Many refund or missing-item claims',
           'detail', format('%s claim(s) on %s delivered order(s) in %s days (%s%%; usual %s%%)', p.claims, p.orders, s.refund_window_days,
                            round(p.rate * 100), round(p.normal * 100, 1)),
           'subject', jsonb_build_object('type', 'customer', 'id', p.user_id),
           'figures', jsonb_build_object('claims', p.claims, 'orders', p.orders, 'rate', round(p.rate, 3), 'normal_rate', round(p.normal, 4), 'refunded', p.refunded),
           'href', '/support') order by p.rate desc), '[]'::jsonb)
    into x
    from per p
   where p.claims >= s.refund_min_claims and p.rate >= s.refund_min_rate and p.rate >= s.refund_ratio * p.normal;
  v := v || x;

  -- 2. Stock lost per location (damaged, lost in the store, lost on a delivery) against its own recent weeks.
  with lost as (
    select m.store_id, m.created_at >= v_recent as recent, -m.quantity * coalesce(c.last_unit_cost, 0) as value, -m.quantity as units
      from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
     where m.kind in ('damage', 'stock_lost', 'delivery_lost') and m.created_at >= v_base and m.created_at < v_end
       and case when m.kind = 'delivery_lost' then not v_lists or public.report_order_passes((select o.id from public.orders o where o.order_number = m.reference), p_exclude, p_only)
                else p_only is null end
  ), per as (
    select l.store_id, coalesce(sum(l.value) filter (where l.recent), 0) as recent_value, coalesce(sum(l.units) filter (where l.recent), 0) as recent_units,
           coalesce(sum(l.value) filter (where not l.recent), 0) * s.recent_days::numeric / s.baseline_days as usual_value
      from lost l group by l.store_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', 'stock_lost:' || p.store_id, 'kind', 'stock_lost',
           'severity', case when p.recent_value >= 2 * s.stock_lost_ratio * p.usual_value and p.recent_value >= 2 * s.stock_lost_min_value then 'high' else 'medium' end,
           'title', 'Stock lost well above usual',
           'detail', format('%s unit(s) worth Rs %s lost or damaged in the last %s days at %s (usual about Rs %s)', p.recent_units,
                            round(p.recent_value / 100.0), s.recent_days, st.code, round(p.usual_value / 100.0)),
           'subject', jsonb_build_object('type', 'store', 'id', p.store_id, 'code', st.code, 'name', st.name),
           'figures', jsonb_build_object('units', p.recent_units, 'value', p.recent_value, 'usual_value', round(p.usual_value)),
           'href', '/reports/stock-health') order by p.recent_value desc), '[]'::jsonb)
    into x
    from per p join public.stores st on st.id = p.store_id
   where p.recent_value >= s.stock_lost_min_value and p.recent_value >= s.stock_lost_ratio * p.usual_value;
  v := v || x;

  -- 3. Failed deliveries per rider and per area (location and PIN code), against their own and the overall rate.
  with att as (
    select o.store_id, coalesce(f.rider_id, o.rider_id) as rider_id, nullif(o.address_snapshot->>'pincode', '') as area,
           coalesce(f.failed_at, o.delivered_at) >= v_recent as recent, f.order_id is not null as failed
      from public.orders o left join public.failed_deliveries f on f.order_id = o.id
     where (o.status = 'delivered' or f.order_id is not null)
       and coalesce(f.failed_at, o.delivered_at) >= v_base and coalesce(f.failed_at, o.delivered_at) < v_end
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), overall as (
    select coalesce(count(*) filter (where not recent and failed)::numeric / nullif(count(*) filter (where not recent), 0), 0) as rate from att
  ), grp as (
    select 'rider' as by, a.rider_id::text as id, null::uuid as store_id, null::text as area,
           count(*) filter (where a.recent) as n, count(*) filter (where a.recent and a.failed) as failed,
           count(*) filter (where not a.recent) as base_n, count(*) filter (where not a.recent and a.failed) as base_failed
      from att a where a.rider_id is not null group by a.rider_id
    union all
    select 'area', a.store_id || ':' || a.area, a.store_id, a.area,
           count(*) filter (where a.recent), count(*) filter (where a.recent and a.failed),
           count(*) filter (where not a.recent), count(*) filter (where not a.recent and a.failed)
      from att a where a.area is not null group by a.store_id, a.area
  ), per as (
    select g.*, g.n * greatest(case when g.base_n >= 10 then g.base_failed::numeric / g.base_n else 0 end, o.rate) as expected
      from grp g cross join overall o
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', 'failed_' || p.by || ':' || p.id, 'kind', 'failed_' || p.by,
           'severity', case when p.failed >= 2 * s.failed_min and p.failed >= 2 * s.failed_ratio * p.expected then 'high' else 'medium' end,
           'title', case when p.by = 'rider' then 'Failed deliveries well above usual for a rider' else 'Failed deliveries well above usual in an area' end,
           'detail', format('%s failed of %s in the last %s days%s (usual about %s)', p.failed, p.n, s.recent_days,
                            case when p.by = 'rider' then ' by ' || coalesce(nullif(trim(pr.full_name), ''), 'rider ' || right(p.id, 4)) else ' in PIN ' || p.area || ' from ' || st.code end,
                            round(p.expected, 1)),
           'subject', case when p.by = 'rider' then jsonb_build_object('type', 'rider', 'id', p.id, 'name', coalesce(nullif(trim(pr.full_name), ''), 'Rider ' || right(p.id, 4)))
                           else jsonb_build_object('type', 'area', 'store_id', p.store_id, 'code', st.code, 'pincode', p.area) end,
           'figures', jsonb_build_object('failed', p.failed, 'attempts', p.n, 'expected', round(p.expected, 2), 'baseline_attempts', p.base_n, 'baseline_failed', p.base_failed),
           'href', '/orders/failed') order by p.failed desc), '[]'::jsonb)
    into x
    from per p
    left join public.profiles pr on p.by = 'rider' and pr.id::text = p.id
    left join public.stores st on st.id = p.store_id
   where p.failed >= s.failed_min and p.failed >= s.failed_ratio * p.expected;
  v := v || x;

  -- 4. Sudden demand: an item's units yesterday against its forecast for that day (the nightly one,
  --    without lists), else its average a day over the 28 days before (days in stock).
  with today as (
    select h.store_id, h.product_id, h.units from public.report_demand_history_core(null, null, v_day, v_day, p_exclude, p_only) h where h.units > 0
  ), usual as (
    select h.store_id, h.product_id, avg(h.adjusted) as avg_units
      from public.report_demand_history_core(null, null, v_day - 28, v_day - 1, p_exclude, p_only) h
     where not h.censored group by h.store_id, h.product_id
  ), per as (
    select t.store_id, t.product_id, t.units,
           coalesce(case when not v_lists then (select d.units from public.demand_forecast_days d where d.store_id = t.store_id and d.product_id = t.product_id and d.day = v_day) end,
                    u.avg_units, 0) as expected,
           case when not v_lists and exists (select 1 from public.demand_forecast_days d where d.store_id = t.store_id and d.product_id = t.product_id and d.day = v_day)
                then 'forecast' else 'average' end as basis
      from today t left join usual u on u.store_id = t.store_id and u.product_id = t.product_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', 'demand_spike:' || p.store_id || ':' || p.product_id || ':' || v_day, 'kind', 'demand_spike',
           'severity', case when p.units >= 2 * s.demand_ratio * p.expected and p.units >= p.expected + 2 * s.demand_min_units then 'high' else 'medium' end,
           'title', 'Sudden demand for an item',
           'detail', format('%s: %s ordered on %s at %s, expected about %s (%s)', pr.name, p.units, to_char(v_day, 'DD Mon'), st.code, round(p.expected, 1),
                            case when p.basis = 'forecast' then 'forecast' else '28-day average' end),
           'subject', jsonb_build_object('type', 'item', 'store_id', p.store_id, 'code', st.code, 'product_id', p.product_id, 'name', pr.name, 'item_code', pr.item_code),
           'figures', jsonb_build_object('units', p.units, 'expected', round(p.expected, 2), 'basis', p.basis, 'day', v_day),
           'href', '/reports/forecast?store=' || p.store_id || '&item=' || p.product_id) order by p.units - p.expected desc), '[]'::jsonb)
    into x
    from (select * from per p where p.units >= p.expected + s.demand_min_units and p.units >= s.demand_ratio * p.expected order by p.units - p.expected desc limit 50) p
    join public.stores st on st.id = p.store_id join public.products pr on pr.id = p.product_id;
  v := v || x;

  return jsonb_build_object('as_of', v_as_of, 'settings', to_jsonb(s) - 'id' - 'updated_by', 'alerts', v);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Price sensitivity (core with order lists; information)
-- ---------------------------------------------------------------------------------------------
-- At one RATION location, for each item (or one) whose average price paid moved 2 % or more from
-- one day of sales to the next in the p_days to p_as_of: units a day before and after (days in
-- stock, up to 14 each side, not past the change before or after), the change in units, and the
-- elasticity (ln of the units ratio over ln of the price ratio). Confidence: medium with 7 or more
-- days and 10 or more units each side; low otherwise.
create or replace function public.report_price_sensitivity_core(
  p_store_id uuid, p_product_id uuid default null, p_days integer default 180, p_as_of date default null, p_exclude uuid[] default null, p_only uuid[] default null
) returns table (store_id uuid, product_id uuid, changed_on date, price_before bigint, price_after bigint, price_change_pct numeric,
                 units_before numeric, units_after numeric, units_change_pct numeric, days_before integer, days_after integer, elasticity numeric, confidence text)
language sql stable security definer set search_path = public as $$
  with b as (
    select coalesce(p_as_of, (now() at time zone 'Asia/Kolkata')::date - 1) as as_of, greatest(28, least(coalesce(p_days, 180), 365)) as days
  ), prices as (
    select o.store_id, i.product_id, (o.created_at at time zone 'Asia/Kolkata')::date as day, round(sum(i.line_total)::numeric / sum(i.quantity)) as price
      from b, public.orders o join public.order_items i on i.order_id = o.id
     where o.store_id = p_store_id and (p_product_id is null or i.product_id = p_product_id) and i.quantity > 0
       and o.created_at >= ((b.as_of - b.days + 1)::timestamp at time zone 'Asia/Kolkata') and o.created_at < ((b.as_of + 1)::timestamp at time zone 'Asia/Kolkata')
       and (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3
  ), seq as (
    select p.*, lag(p.price) over (partition by p.store_id, p.product_id order by p.day) as prev_price from prices p
  ), changes as (
    select c.store_id, c.product_id, c.day as changed_on, c.prev_price::bigint as price_before, c.price::bigint as price_after,
           lag(c.day) over (partition by c.store_id, c.product_id order by c.day) as prev_change,
           lead(c.day) over (partition by c.store_id, c.product_id order by c.day) as next_change
      from seq c where c.prev_price is not null and abs(c.price - c.prev_price) * 100 >= c.prev_price * 2
  ), hist as (
    select h.* from b, public.report_demand_history_core(p_store_id, p_product_id, b.as_of - b.days + 1, b.as_of, p_exclude, p_only) h where not h.censored
  ), sides as (
    select c.*,
           (select avg(h.adjusted) from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= greatest(c.changed_on - 14, coalesce(c.prev_change, c.changed_on - 14)) and h.day < c.changed_on) as u_before,
           (select count(*)::int from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= greatest(c.changed_on - 14, coalesce(c.prev_change, c.changed_on - 14)) and h.day < c.changed_on) as d_before,
           (select sum(h.adjusted) from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= greatest(c.changed_on - 14, coalesce(c.prev_change, c.changed_on - 14)) and h.day < c.changed_on) as t_before,
           (select avg(h.adjusted) from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= c.changed_on and h.day < least(c.changed_on + 14, coalesce(c.next_change, c.changed_on + 14))) as u_after,
           (select count(*)::int from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= c.changed_on and h.day < least(c.changed_on + 14, coalesce(c.next_change, c.changed_on + 14))) as d_after,
           (select sum(h.adjusted) from hist h where h.store_id = c.store_id and h.product_id = c.product_id
               and h.day >= c.changed_on and h.day < least(c.changed_on + 14, coalesce(c.next_change, c.changed_on + 14))) as t_after
      from changes c
  )
  select x.store_id, x.product_id, x.changed_on, x.price_before, x.price_after,
         round((x.price_after - x.price_before) * 100.0 / x.price_before, 1),
         round(x.u_before, 2), round(x.u_after, 2),
         case when x.u_before > 0 then round((x.u_after - x.u_before) * 100 / x.u_before, 1) end,
         x.d_before, x.d_after,
         case when x.u_before > 0 and x.u_after > 0 then round((ln(x.u_after / x.u_before) / ln(x.price_after::numeric / x.price_before))::numeric, 2) end,
         case when x.d_before >= 7 and x.d_after >= 7 and coalesce(x.t_before, 0) >= 10 and coalesce(x.t_after, 0) >= 10 then 'medium' else 'low' end
    from sides x
   where x.d_before > 0 and x.d_after > 0
   order by x.product_id, x.changed_on desc;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Reorder suggestions use the forecast (0049's core and its public function, with two columns)
-- ---------------------------------------------------------------------------------------------
-- As 0049, plus: when demand_forecast is not off, an item with a forecast is sized from it (basis
-- 'forecast'): units over lead time + cover days, plus safety stock (the larger of the safety days
-- at the forecast rate and 1.65 x the forecast error x the square root of the lead time). The
-- nightly forecast is used (made in the last 2 days); with order lists it is worked out now with
-- the same lists. Items with no forecast keep the 28-day average (basis 'average'). Suggestions
-- only: a person creates and sends the orders.
drop function public.admin_reorder_suggestions(uuid, bigint, integer, integer);
drop function public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[]);

create function public.report_admin_reorder_suggestions_core(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2,
  p_exclude uuid[] default null, p_only uuid[] default null
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text,
                 basis text, forecast_wape numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - interval '28 days';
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
  ), base as (
    select i.product_id, (i.quantity - i.reserved) as available, coalesce(od.qty, 0) as on_order,
           greatest(1, 28 - least(27, coalesce(ou.days_out, 0)))::numeric as days_in,
           coalesce(sd.units, 0) as units,
           sp.supplier_id, s.name as supplier, coalesce(s.lead_time_days, 2) as lead, coalesce(sp.case_size, 1) as case_size,
           coalesce(sp.min_order_qty, 1) as moq, coalesce(sp.last_price, (select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = i.product_id)) as price,
           fc.forecast, coalesce(fc.error_sd, 0) as error_sd, fc.wape
      from public.inventory i
      left join sold sd on sd.product_id = i.product_id
      left join outage ou on ou.product_id = i.product_id
      left join ordered od on od.product_id = i.product_id
      left join fc on fc.product_id = i.product_id
      left join public.supplier_products sp on sp.product_id = i.product_id and sp.is_preferred
      left join public.suppliers s on s.id = sp.supplier_id
     where i.store_id = p_store_id and i.listed and (coalesce(sd.units, 0) > 0 or public.forecast_units(fc.forecast, 14) > 0)
  ), calc as (
    select b.*,
           case when b.forecast is not null then public.forecast_units(b.forecast, b.lead + p_cover_days) end as fc_units,
           case when b.forecast is not null then public.forecast_units(b.forecast, greatest(b.lead + p_cover_days, 1)) / greatest(b.lead + p_cover_days, 1)
                else b.units / b.days_in end as daily
      from base b
  ), need as (
    select c.*,
           case when c.forecast is not null then greatest(p_safety_days * c.daily, 1.65 * c.error_sd * sqrt(greatest(c.lead, 1))) end as safety,
           case when c.forecast is not null
                then greatest(0, ceil(c.fc_units + greatest(p_safety_days * c.daily, 1.65 * c.error_sd * sqrt(greatest(c.lead, 1)))) - (c.available + c.on_order))::int
                else greatest(0, ceil(c.daily * (c.lead + p_cover_days + p_safety_days)) - (c.available + c.on_order))::int end as need
      from calc c
  ), sized as (
    select c.*, case when c.need <= 0 then 0 else greatest(c.moq, (ceil(c.need::numeric / c.case_size) * c.case_size)::int) end as qty,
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
              then format('Forecast (AI): %s units over lead time %s d + %s d cover (about %s a day%s); safety stock %s; %s available, %s on order%s',
                          round(r.fc_units, 1), r.lead, p_cover_days, round(r.daily, 1),
                          case when r.wape is not null then ', error ' || round(r.wape * 100) || '%' else '' end,
                          ceil(r.safety), r.available, r.on_order,
                          case when r.supplier_id is null then '. No preferred supplier set' else '' end)
              else format('Sells %s a day (over %s days in stock); %s available, %s on order; covers lead time %s d + %s d + %s d buffer%s',
                          round(r.daily, 1), r.days_in::int, r.available, r.on_order, r.lead, p_cover_days, p_safety_days,
                          case when r.supplier_id is null then '. No preferred supplier set' else '' end) end,
         case when r.forecast is not null then 'forecast' else 'average' end,
         r.wape
    from ranked r join public.products p on p.id = r.product_id
   order by r.left_days nulls last, p.name;
end;
$$;

create function public.admin_reorder_suggestions(
  p_store_id uuid, p_budget bigint default null, p_cover_days integer default 7, p_safety_days integer default 2
) returns table (product_id uuid, item_code text, name text, unit_label text, supplier_id uuid, supplier text,
                 available integer, on_order integer, daily_demand numeric, days_in_stock integer, lead_days integer,
                 days_left numeric, suggested integer, unit_price bigint, cost bigint, within_budget boolean, reason text,
                 basis text, forecast_wape numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query select * from public.report_admin_reorder_suggestions_core(p_store_id, p_budget, p_cover_days, p_safety_days, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. What the admins' pages read (checked; no lists)
-- ---------------------------------------------------------------------------------------------
-- A feature that is not open answers {"off": true} (the page says it is switched off).
create or replace function public.admin_demand_forecast(p_store_id uuid, p_product_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('demand_forecast') then
    return jsonb_build_object('off', true, 'feature', 'demand_forecast');
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  return public.report_demand_forecast_report_core(p_store_id, p_product_id, null, null, true);
end;
$$;

-- Admins: work out the forecasts and delivery estimates now (the features that are not off).
create or replace function public.admin_refresh_analytics()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.run_analytics_nightly();
end;
$$;

-- The control room: each dark store's expected minutes for orders placed now (India time) and per hour.
create or replace function public.admin_delivery_estimates()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_hour integer := extract(hour from now() at time zone 'Asia/Kolkata')::int;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('delivery_time_estimate') then
    return jsonb_build_object('off', true, 'feature', 'delivery_time_estimate');
  end if;
  return jsonb_build_object(
    'hour', v_hour,
    'made_at', (select max(made_at) from public.delivery_time_estimates),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
                 'store_id', s.id, 'code', s.code, 'name', s.name, 'promised_minutes', s.promised_minutes,
                 'minutes_now', e.minutes, 'p80_now', e.minutes_p80, 'basis_now', e.basis, 'orders_now', e.orders,
                 'orders', m.orders, 'minutes', m.minutes, 'mae_minutes', m.mae_minutes, 'within_5_pct', m.within_5_pct, 'checked_orders', m.checked_orders,
                 'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', h.hour, 'minutes', h.minutes, 'p80', h.minutes_p80, 'orders', h.orders, 'basis', h.basis) order by h.hour), '[]'::jsonb)
                             from public.delivery_time_estimates h where h.store_id = s.id)) order by s.code)
                 from public.stores s
                 join public.delivery_time_estimates e on e.store_id = s.id and e.hour = v_hour
                 left join public.delivery_time_models m on m.store_id = s.id
                where s.kind = 'dark_store'), '[]'::jsonb));
end;
$$;

-- The customer's estimate for their active 10-minute order (or staff at its location): a served
-- estimate from recent deliveries, only when the feature is On (Admins only: admins only). Null when
-- there is none.
create or replace function public.order_delivery_estimate(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  e public.delivery_time_estimates%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id;
  if not found or not (o.user_id = auth.uid() or public.is_location_staff(o.store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('delivery_time_estimate') or o.channel <> 'ten_min'
     or o.status in ('pending_payment', 'delivered', 'cancelled', 'refunded') then
    return null;
  end if;
  select * into e from public.delivery_time_estimates where store_id = o.store_id and hour = extract(hour from o.created_at at time zone 'Asia/Kolkata')::int;
  if not found then
    return null;
  end if;
  return jsonb_build_object('minutes', e.minutes, 'minutes_p80', e.minutes_p80,
                            'expected_at', o.created_at + make_interval(secs => e.minutes * 60), 'latest_at', o.created_at + make_interval(secs => e.minutes_p80 * 60),
                            'basis', e.basis, 'made_at', e.made_at, 'estimate', true);
end;
$$;

-- Admins: the alerts, with the customers' names and phone numbers (admins only, as today) and who
-- marked each as seen in the last 7 days.
create or replace function public.admin_analytics_alerts(p_as_of date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('analytics_alerts') then
    return jsonb_build_object('off', true, 'feature', 'analytics_alerts');
  end if;
  v := public.report_analytics_alerts_core(p_as_of, null, null);
  return jsonb_set(v, '{alerts}', coalesce((
    select jsonb_agg(a
             || case when a->>'kind' = 'refund_abuse' then jsonb_build_object('subject', (a->'subject') || jsonb_build_object('name', pr.full_name, 'phone', pr.phone)) else '{}'::jsonb end
             || case when rv.alert_key is not null then jsonb_build_object('review', jsonb_build_object('by', rp.full_name, 'at', rv.reviewed_at, 'note', rv.note)) else '{}'::jsonb end
             order by k)
      from jsonb_array_elements(v->'alerts') with ordinality x(a, k)
      left join public.profiles pr on a->>'kind' = 'refund_abuse' and pr.id = (a->'subject'->>'id')::uuid
      left join public.analytics_alert_reviews rv on rv.alert_key = a->>'key' and rv.reviewed_at > now() - interval '7 days'
      left join public.profiles rp on rp.id = rv.reviewed_by), '[]'::jsonb));
end;
$$;

-- Admins: mark an alert as seen (with a note). It changes nothing else.
create or replace function public.admin_review_alert(p_key text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_key), '') = '' or length(p_key) > 200 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.analytics_alert_reviews (alert_key, reviewed_by, reviewed_at, note)
  values (p_key, auth.uid(), now(), nullif(trim(left(p_note, 500)), ''))
  on conflict (alert_key) do update set reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at, note = excluded.note;
end;
$$;

-- Admins: the alerts' thresholds (fixed rules the team sets).
create or replace function public.admin_update_alert_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.analytics_alert_settings set
    refund_window_days = coalesce((p_patch->>'refund_window_days')::int, refund_window_days),
    refund_min_claims = coalesce((p_patch->>'refund_min_claims')::int, refund_min_claims),
    refund_ratio = coalesce((p_patch->>'refund_ratio')::numeric, refund_ratio),
    refund_min_rate = coalesce((p_patch->>'refund_min_rate')::numeric, refund_min_rate),
    recent_days = coalesce((p_patch->>'recent_days')::int, recent_days),
    baseline_days = coalesce((p_patch->>'baseline_days')::int, baseline_days),
    stock_lost_ratio = coalesce((p_patch->>'stock_lost_ratio')::numeric, stock_lost_ratio),
    stock_lost_min_value = coalesce((p_patch->>'stock_lost_min_value')::bigint, stock_lost_min_value),
    failed_ratio = coalesce((p_patch->>'failed_ratio')::numeric, failed_ratio),
    failed_min = coalesce((p_patch->>'failed_min')::int, failed_min),
    demand_ratio = coalesce((p_patch->>'demand_ratio')::numeric, demand_ratio),
    demand_min_units = coalesce((p_patch->>'demand_min_units')::int, demand_min_units),
    updated_by = auth.uid(), updated_at = now()
   where id;
end;
$$;

-- Admins: price sensitivity at a RATION location (one item or all), with the items' names.
create or replace function public.admin_price_sensitivity(p_store_id uuid, p_product_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('price_sensitivity') then
    return jsonb_build_object('off', true, 'feature', 'price_sensitivity');
  end if;
  return jsonb_build_object('store_id', p_store_id, 'changes', coalesce((
    select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'item_code', p.item_code, 'name', p.name, 'unit_label', p.unit_label,
                                        'changed_on', c.changed_on, 'price_before', c.price_before, 'price_after', c.price_after, 'price_change_pct', c.price_change_pct,
                                        'units_before', c.units_before, 'units_after', c.units_after, 'units_change_pct', c.units_change_pct,
                                        'days_before', c.days_before, 'days_after', c.days_after, 'elasticity', c.elasticity, 'confidence', c.confidence)
                     order by c.changed_on desc, p.name)
      from public.report_price_sensitivity_core(p_store_id, p_product_id, 180, null, null, null) c join public.products p on p.id = c.product_id), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. What the admin assistant may read (the AI role, as the asking admin; read-only)
-- ---------------------------------------------------------------------------------------------
-- The stored forecasts: per item at one location or all RATION locations (or the items that fit
-- p_product), with their accuracy. {"off": true} when the feature is not open. No personal data.
create or replace function public.ai_admin_forecast(p_store_id uuid default null, p_product text default null, p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_product, '')));
begin
  perform public.ai_admin_require_admin();
  if not public.ai_feature_open('demand_forecast') then
    return jsonb_build_object('off', true);
  end if;
  return jsonb_build_object(
    'as_of', (select max(as_of) from public.demand_forecasts where p_store_id is null or store_id = p_store_id),
    'items', coalesce((
      select jsonb_agg(x order by (x->>'next_7')::numeric desc, x->>'name')
        from (select jsonb_build_object('store_code', s.code, 'product_id', p.id, 'name', p.name, 'item_code', p.item_code, 'unit_label', p.unit_label,
                                        'next_7', f.next_7, 'next_14', f.next_14, 'per_day', round(f.next_7 / 7, 1),
                                        'days', to_jsonb(f.forecast[1:7]), 'wape', f.wape, 'mape', f.mape, 'bias', f.bias,
                                        'censored_days', f.censored_days, 'as_of', f.as_of) as x
                from public.demand_forecasts f join public.stores s on s.id = f.store_id join public.products p on p.id = f.product_id
               where (p_store_id is null or f.store_id = p_store_id)
                 and (v_q = '' or lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%')
               order by f.next_7 desc, p.name
               limit greatest(1, least(coalesce(p_limit, 30), 200))) y), '[]'::jsonb));
end;
$$;

-- Past price changes at a RATION location (information beside a price-change suggestion). An empty
-- list when the feature is not open.
create or replace function public.ai_admin_price_sensitivity(p_store_id uuid, p_query text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.ai_admin_require_admin();
  if not public.ai_feature_open('price_sensitivity') then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'changed_on' desc)
      from (select jsonb_build_object('name', p.name, 'item_code', p.item_code, 'unit_label', p.unit_label, 'changed_on', c.changed_on,
                                      'price_before', c.price_before, 'price_after', c.price_after, 'price_change_pct', c.price_change_pct,
                                      'units_before', c.units_before, 'units_after', c.units_after, 'units_change_pct', c.units_change_pct,
                                      'elasticity', c.elasticity, 'confidence', c.confidence) as x
              from public.report_price_sensitivity_core(p_store_id, null, 180, null, null, null) c join public.products p on p.id = c.product_id
             where v_q = '' or lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%'
             order by c.changed_on desc limit 20) y), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. The nightly job (a fixed schedule: allowed automation). It only works out forecasts and
--     estimates for the features that are not off; it changes no stock, order, price or account.
-- ---------------------------------------------------------------------------------------------
create or replace function public.run_analytics_nightly()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_f integer;
  v_d integer;
begin
  if coalesce((select mode <> 'off' from public.ai_features where key = 'demand_forecast'), false) then
    v_f := public.refresh_demand_forecasts(null);
  end if;
  if coalesce((select mode <> 'off' from public.ai_features where key = 'delivery_time_estimate'), false) then
    v_d := public.refresh_delivery_estimates(null);
  end if;
  delete from public.analytics_alert_reviews where reviewed_at < now() - interval '90 days';
  return jsonb_build_object('forecasts', v_f, 'delivery_estimates', v_d, 'at', now());
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran: select public.schedule_analytics_jobs();
create or replace function public.schedule_analytics_jobs()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-analytics-nightly', '7 20 * * *', 'select public.run_analytics_nightly()');  -- 01:37 India time
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-analytics-nightly', '7 20 * * *', 'select public.run_analytics_nightly()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 12. Grants: nothing through PUBLIC; cores, the method and the jobs for no app role
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  public.ai_feature_open(text),
  public.forecast_series(numeric[], integer[], integer[], numeric),
  public.forecast_units(numeric[], integer),
  public.report_demand_history_core(uuid, uuid, date, date, uuid[], uuid[]),
  public.report_demand_forecast_core(uuid, uuid, uuid[], uuid[], date),
  public.report_demand_forecast_report_core(uuid, uuid, uuid[], uuid[], boolean),
  public.refresh_demand_forecasts(uuid),
  public.report_delivery_times_core(uuid, date, integer, uuid[], uuid[]),
  public.report_delivery_accuracy_core(uuid, date, uuid[], uuid[]),
  public.refresh_delivery_estimates(uuid),
  public.report_analytics_alerts_core(date, uuid[], uuid[]),
  public.report_price_sensitivity_core(uuid, uuid, integer, date, uuid[], uuid[]),
  public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[]),
  public.run_analytics_nightly(),
  public.schedule_analytics_jobs(),
  public.ai_admin_forecast(uuid, text, integer),
  public.ai_admin_price_sensitivity(uuid, text)
  from public, anon, authenticated, service_role;

revoke execute on function
  public.admin_reorder_suggestions(uuid, bigint, integer, integer),
  public.admin_demand_forecast(uuid, uuid),
  public.admin_refresh_analytics(),
  public.admin_delivery_estimates(),
  public.order_delivery_estimate(uuid),
  public.admin_analytics_alerts(date),
  public.admin_review_alert(text, text),
  public.admin_update_alert_settings(jsonb),
  public.admin_price_sensitivity(uuid, uuid)
  from public, anon, service_role;
grant execute on function
  public.admin_reorder_suggestions(uuid, bigint, integer, integer),
  public.admin_demand_forecast(uuid, uuid),
  public.admin_refresh_analytics(),
  public.admin_delivery_estimates(),
  public.order_delivery_estimate(uuid),
  public.admin_analytics_alerts(date),
  public.admin_review_alert(text, text),
  public.admin_update_alert_settings(jsonb),
  public.admin_price_sensitivity(uuid, uuid)
  to authenticated;

-- The AI role: the assistant's two read functions and the reorder suggestions (as 0055); never the
-- alerts (customers' details) or a core.
grant execute on function
  public.ai_admin_forecast(uuid, text, integer),
  public.ai_admin_price_sensitivity(uuid, text),
  public.admin_reorder_suggestions(uuid, bigint, integer, integer)
  to ai_service;
