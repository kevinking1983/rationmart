-- 0181: the "must watch" signals measured, and estimates that hand over to real figures (build "signals", pause of
-- 5 Dec 2026, wave 2; next-level review points 214 and 215).
--
-- Point 214. Reports > Speed already shows point 23's signal (the morning page or the scorecard over 2 seconds:
-- "Report totals: time to build"). Added, on the same page, with their trigger lines (settings the owner changes in
-- Console > Settings > Speed targets, logged as "speed_settings"):
--   * repeated searches (point 27's "merge repeated searches"): of this week's searches, the share that repeat the
--     same words at the same store within a minute of the one before (they could have been answered from one result).
--     Counted from the search events the apps already send (analytics_events 'search'); only counts are kept, never
--     the words or who searched. Trigger: the share at or above the line (30%), with enough searches (200).
--   * place-order's share of checkout (point 26 B, "fewer trips inside place-order"): the place-order function's
--     own time (its typical answer this week, the middle one) against checkout to payment's (the same), from the
--     timings the speed build already keeps. Trigger: the share at or above the line (40%), with enough timings.
-- A daily check (23:41 India time; ration-speed-signals) opens one admin alert per crossed signal ("time to build
-- this upgrade"; console_alerts kind 'speed_signal') and closes it once the signal is measured back under its line.
-- Nothing is built by itself: the owner decides. Plain counts and timings, no AI. Point 23's signal gets the alert
-- too, so all three "must watch" signals tell the admins the same way.
--
-- Point 215. The owner's estimates, each with the real figure beside it once there is enough data, and a person
-- pressing "Use the real figure" (never automatic):
--   * the morning stop cost (Pricing and margins, ₹20): the real rider pay of delivered morning doors (their rider
--     tab line: drop pay, km pay and any top-up) plus their bags' cost, averaged over the last 40 days;
--   * the bags' cost per order (₹0 until set): from the bag purchases the team records (new: Pricing and margins >
--     Bag purchases): what was paid for the bags bought before the latest purchase, divided by the delivered orders
--     with carry bags placed from the first purchase to the latest (the bags those purchases lasted for);
--   * the business-type starting profiles (Settings > Business Home): per item, what businesses of that type really
--     buy at a time and every how many days (each business's middle buy and gap over the last 90 days, then the middle
--     business), from their delivered Business orders;
--   * the shelf-life rows (Settings > Shelf life by kind): the middle number of days from receiving to the expiry
--     date of the batches received in the last 40 days (goods received only; a batch's life on arrival, so never longer
--     than the pack's real shelf life).
-- "Enough data" and the windows are settings (real_figure_settings, Console > Settings > Real figures, logged as
-- "real_figures"). "Use the real figure" (admin_use_real_figure) works the figure out again on the server, refuses it
-- when it changed since the person saw it, and then calls the same function a person calls to change that value
-- (admin_set_pricing_value, admin_set_b2b_profile, admin_shelf_life_set), so the change is logged under them in the
-- settings log as any change; real_figure_uses keeps who used which figure, when, and what it was based on. A value
-- stays a guess until it holds the real figure a person used (a later change by hand makes it a guess again); every
-- report that uses one marks it (admin_guess_marks). Fixed figures from our own records, not AI.
-- Console 2's real-figures filter: the figures from orders take Console 2's lists (report_real_figures_core with
-- p_exclude / p_only, as every report core), and "Use the real figure" takes the same lists so the figure the owner
-- saw is the one checked.
--
-- New: real_figure_settings, bag_purchases, real_figure_uses; core.speed_signals, core.real_figure_settings,
-- core.real_figure_last_use, core.real_stop_cost, core.real_bag_cost, core.real_profile_items, core.real_shelf_life,
-- core.real_figures; public.admin_speed_signals, admin_speed_set_signals, run_speed_signals, admin_real_figures,
-- report_real_figures_core, admin_use_real_figure, admin_guess_marks, admin_real_figure_settings,
-- admin_set_real_figure_settings, admin_bag_purchases, admin_add_bag_purchase, admin_remove_bag_purchase; the timed job
-- ration-speed-signals; triggers log_setting_change on real_figure_settings and bag_purchases.
-- Altered: speed_settings (repeat_search_pct, place_order_share_pct, signal_min_samples), console_alerts (kind check:
-- + speed_signal; close_reason check: + signal_back; a unique index for one open alert per signal).
-- Replaced (latest definitions in brackets): core.speed_settings_json (0152), public.schedule_speed_jobs (0152).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Point 214: the trigger lines (Settings > Speed targets)
-- ---------------------------------------------------------------------------------------------
alter table public.speed_settings
  -- Repeated searches: the share of the week's searches repeating the one before (same words, same store, within a
  -- minute) at or above this: "Merge repeated searches: time to build".
  add column repeat_search_pct integer not null default 30 check (repeat_search_pct between 1 and 100),
  -- Place-order's typical time as a share of checkout to payment's at or above this: "Fewer trips inside place-order: time to build".
  add column place_order_share_pct integer not null default 40 check (place_order_share_pct between 1 and 100),
  -- The fewest searches (and timings of each kind) in a week before either signal counts.
  add column signal_min_samples integer not null default 200 check (signal_min_samples between 1 and 100000);

-- As 0152, with the two trigger lines and the fewest samples.
create or replace function core.speed_settings_json()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'targets', (select jsonb_agg(jsonb_build_object('key', t.key, 'goal_ms', t.goal_ms, 'updated_at', t.updated_at,
                                                    'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = t.updated_by))
                                 order by array_position(array['server', 'home', 'reopen', 'search', 'add_to_cart', 'checkout_to_payment', 'web_first_page'], t.key))
                  from public.speed_targets t),
    'report_build_ms', s.report_build_ms,
    'purge_alert_minutes', s.purge_alert_minutes,
    -- signals build (0181).
    'repeat_search_pct', s.repeat_search_pct,
    'place_order_share_pct', s.place_order_share_pct,
    'signal_min_samples', s.signal_min_samples)
    from public.speed_settings s;
$$;

-- The two trigger lines and the fewest samples (each may be left empty to keep it).
create or replace function public.admin_speed_set_signals(p_repeat_search_pct integer default null, p_place_order_share_pct integer default null,
                                                          p_signal_min_samples integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p_repeat_search_pct is not null and p_repeat_search_pct not between 1 and 100)
     or (p_place_order_share_pct is not null and p_place_order_share_pct not between 1 and 100)
     or (p_signal_min_samples is not null and p_signal_min_samples not between 1 and 100000) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.speed_settings
     set repeat_search_pct = coalesce(p_repeat_search_pct, repeat_search_pct),
         place_order_share_pct = coalesce(p_place_order_share_pct, place_order_share_pct),
         signal_min_samples = coalesce(p_signal_min_samples, signal_min_samples),
         updated_by = auth.uid(), updated_at = now()
   where id and (repeat_search_pct, place_order_share_pct, signal_min_samples) is distinct from
                (coalesce(p_repeat_search_pct, repeat_search_pct), coalesce(p_place_order_share_pct, place_order_share_pct),
                 coalesce(p_signal_min_samples, signal_min_samples));
  return core.speed_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Point 214: measuring the three signals
-- ---------------------------------------------------------------------------------------------
-- The three signals for [p_from, p_to). Cheap on purpose: one pass over the window's search events (the events'
-- (event, created_at) index), the window's place-order timings and checkout timings, and the Console's report
-- timings; nothing is stored. Each signal: its figures, its line, whether there is enough to judge ("enough") and
-- whether it is crossed.
create or replace function core.speed_signals(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.speed_settings%rowtype;
  v_searches integer;
  v_repeats integer;
  v_po_ms integer;
  v_po_n integer;
  v_co_ms integer;
  v_co_n integer;
  v_pct numeric;
  v_share integer;
  v_pages jsonb;
begin
  select * into s from public.speed_settings where id;
  -- Repeated searches: a search repeats when the one before it with the same words at the same store came at most a
  -- minute earlier (from anyone: one result could have answered both).
  select count(*)::integer, count(*) filter (where x.prev_at is not null and x.created_at - x.prev_at <= interval '1 minute')::integer
    into v_searches, v_repeats
    from (select e.created_at, lag(e.created_at) over (partition by e.store_id, e.query order by e.created_at, e.id) as prev_at
            from public.analytics_events e
           where e.event = 'search' and e.created_at >= p_from and e.created_at < p_to
             and e.store_id is not null and e.query is not null) x;
  v_pct := case when v_searches > 0 then round(100.0 * v_repeats / v_searches, 1) end;
  -- Place-order's share of checkout: the middle answer of the place-order function (answered, 2xx) against the middle
  -- checkout-to-payment timing of the app and the website (which includes the place-order call).
  select round(percentile_cont(0.5) within group (order by s2.ms))::integer, count(*)::integer into v_po_ms, v_po_n
    from public.speed_samples s2
   where s2.source = 'server' and s2.name = 'place-order' and s2.at >= p_from and s2.at < p_to and coalesce(s2.status, 200) between 200 and 299;
  select round(percentile_cont(0.5) within group (order by (e.payload->>'ms')::integer))::integer, count(*)::integer into v_co_ms, v_co_n
    from public.analytics_events e
   where e.event = 'screen_timing' and e.created_at >= p_from and e.created_at < p_to and e.payload->>'screen' = 'checkout_to_payment';
  v_share := case when v_co_ms > 0 and v_po_ms is not null then round(100.0 * least(v_po_ms, v_co_ms) / v_co_ms)::integer end;
  -- Point 23's: the report pages' slowest 5% (as admin_speed_report).
  select jsonb_agg(jsonb_build_object('page', p.page, 'p95_ms', r.p95, 'samples', r.n, 'red', coalesce(r.p95 > s.report_build_ms, false)) order by p.n)
    into v_pages
    from (values (1, 'morning'), (2, 'scorecard')) p(n, page)
    cross join lateral (select round(percentile_cont(0.95) within group (order by x.ms))::integer as p95, count(*)::integer as n
                          from public.speed_samples x
                         where x.source = 'console' and x.name = p.page and x.at >= p_from and x.at < p_to) r;
  return jsonb_build_object(
    'repeat_searches', jsonb_build_object(
      'searches', v_searches, 'repeats', v_repeats, 'pct', v_pct, 'line_pct', s.repeat_search_pct, 'min_samples', s.signal_min_samples,
      'enough', v_searches >= s.signal_min_samples,
      'crossed', coalesce(v_searches >= s.signal_min_samples and v_pct >= s.repeat_search_pct, false)),
    'place_order_share', jsonb_build_object(
      'place_order_ms', v_po_ms, 'place_order_samples', v_po_n, 'checkout_ms', v_co_ms, 'checkout_samples', v_co_n,
      'pct', v_share, 'line_pct', s.place_order_share_pct, 'min_samples', s.signal_min_samples,
      'enough', v_po_n >= s.signal_min_samples and v_co_n >= s.signal_min_samples,
      'crossed', coalesce(v_po_n >= s.signal_min_samples and v_co_n >= s.signal_min_samples and v_share >= s.place_order_share_pct, false)),
    'report_totals', jsonb_build_object(
      'pages', v_pages, 'line_ms', s.report_build_ms,
      'enough', exists (select 1 from jsonb_array_elements(v_pages) g where (g->>'samples')::integer > 0),
      'crossed', exists (select 1 from jsonb_array_elements(v_pages) g where (g->>'red')::boolean)));
end;
$$;

-- One open alert per signal.
-- signals build (0181): + speed_signal and its close reason signal_back. Other builds of the same pause may add kinds
-- too (reconciled at merge). Keeps every kind and reason of 0171 (cash) and 0172 (transfer).
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues', 'cash', 'transfer_gap',
                  'speed_signal'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done', 'cash_settled', 'gap_settled', 'signal_back'));
create unique index console_alerts_open_speed_signal on public.console_alerts ((details->>'signal')) where kind = 'speed_signal' and closed_at is null;

-- Daily (23:41 India time) and when an admin asks: this India week's signals. A crossed signal opens its alert (or
-- brings its figures up to date); a signal measured back under its line with enough data closes it. Answers what it
-- opened and closed. Admins only see the alert (console_alerts_open); Seen marks it, it stays until the signal is
-- back under its line. Nothing else happens: building the upgrade is the owner's decision.
create or replace function public.run_speed_signals()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_week date := core.speed_week(now());
  v_sig jsonb := core.speed_signals(v_week::timestamp at time zone 'Asia/Kolkata', (v_week + 7)::timestamp at time zone 'Asia/Kolkata');
  k text;
  v jsonb;
  v_details jsonb;
  v_opened text[] := '{}';
  v_closed text[] := '{}';
begin
  foreach k in array array['report_totals', 'repeat_searches', 'place_order_share'] loop
    v := v_sig->k;
    if (v->>'crossed')::boolean then
      v_details := jsonb_build_object('signal', k, 'week', v_week) || (v - 'pages')
                   || case when k = 'report_totals' then jsonb_build_object('pages', v->'pages') else '{}'::jsonb end;
      update public.console_alerts set details = v_details, updated_at = now()
       where kind = 'speed_signal' and closed_at is null and details->>'signal' = k;
      if not found then
        insert into public.console_alerts (kind, details) values ('speed_signal', v_details);
        v_opened := v_opened || k;
      end if;
    elsif (v->>'enough')::boolean then
      update public.console_alerts set closed_at = now(), close_reason = 'signal_back', updated_at = now()
       where kind = 'speed_signal' and closed_at is null and details->>'signal' = k;
      if found then
        v_closed := v_closed || k;
      end if;
    end if;
  end loop;
  return jsonb_build_object('week', v_week, 'opened', to_jsonb(v_opened), 'closed', to_jsonb(v_closed));
end;
$$;

-- Reports > Speed: this India week's three signals, and their open alerts (admins).
create or replace function public.admin_speed_signals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_week date := core.speed_week(now());
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object('week', v_week)
    || core.speed_signals(v_week::timestamp at time zone 'Asia/Kolkata', (v_week + 7)::timestamp at time zone 'Asia/Kolkata')
    || jsonb_build_object('alerts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'signal', a.details->>'signal', 'opened_at', a.opened_at,
                                                                                   'updated_at', a.updated_at, 'seen_at', a.seen_at) order by a.opened_at)
                                                from public.console_alerts a where a.kind = 'speed_signal' and a.closed_at is null), '[]'::jsonb));
end;
$$;

-- As 0152, with the daily signal check (signals build, 0181).
create or replace function public.schedule_speed_jobs()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-catalog-purge', '* * * * *', 'select public.run_catalog_purge()');
  perform cron.schedule('ration-speed-weekly', '47 21 * * 0', 'select public.run_speed_weekly()');  -- Monday 03:17 India time
  perform cron.schedule('ration-speed-signals', '11 18 * * *', 'select public.run_speed_signals()');  -- every day 23:41 India time
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-speed-signals', '11 18 * * *', 'select public.run_speed_signals()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Point 215: the settings, the bag purchases and the record of figures used
-- ---------------------------------------------------------------------------------------------
create table public.real_figure_settings (
  id boolean primary key default true check (id),
  -- The days looked back for the stop cost and the shelf lives (the owner's "real average from 40 days").
  window_days integer not null default 40 check (window_days between 7 and 365),
  -- The days looked back for what businesses buy (a business buying every two weeks needs a few buys).
  profile_days integer not null default 90 check (profile_days between 14 and 400),
  -- Enough data: delivered morning doors for the stop cost, delivered orders with carry bags for the bags' cost.
  min_orders integer not null default 30 check (min_orders between 1 and 100000),
  -- Enough data for a profile item: businesses of that type that bought it at least twice.
  min_businesses integer not null default 3 check (min_businesses between 1 and 10000),
  -- Enough data for a shelf-life row: batches received with an expiry date.
  min_batches integer not null default 5 check (min_batches between 1 and 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.real_figure_settings (id) values (true) on conflict do nothing;
alter table public.real_figure_settings enable row level security;  -- no policies: the functions below
revoke all on table public.real_figure_settings from public, anon, authenticated;
grant select on table public.real_figure_settings to service_role;
create trigger log_setting_change after update on public.real_figure_settings
  for each row execute function core.log_setting_change('real_figures');
comment on table public.real_figure_settings is 'Estimates that hand over to real figures (0181): how far back each real figure looks and how much data is enough. Fixed rules the owner sets, not AI.';

create or replace function core.real_figure_settings()
returns public.real_figure_settings language sql stable security definer set search_path = public as $$
  select s from public.real_figure_settings s where s.id;
$$;

-- Carry bags the company bought: the only record of what bags really cost (the bags' cost per order comes from it).
create table public.bag_purchases (
  id uuid primary key default gen_random_uuid(),
  bought_on date not null,
  bags integer not null check (bags between 1 and 10000000),
  -- What was paid, in paise (GST included, as the bill says).
  amount bigint not null check (amount between 1 and 100000000000),
  note text check (note is null or char_length(note) <= 200),
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index bag_purchases_on on public.bag_purchases (bought_on, recorded_at);
alter table public.bag_purchases enable row level security;
revoke all on table public.bag_purchases from public, anon, authenticated;
grant select on table public.bag_purchases to service_role;
create trigger log_setting_change after insert or delete on public.bag_purchases
  for each row execute function core.log_setting_change('bag_purchases');
comment on table public.bag_purchases is 'Carry bags the company bought (0181): when, how many and what was paid; the real bags'' cost per order is worked out from them.';

-- Each "Use the real figure": which value, the figure used and the guess it replaced, what it was based on, who, when.
create table public.real_figure_uses (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('stop_cost', 'bag_cost', 'profile_item', 'shelf_life')),
  -- stop_cost, bag_cost: 'city'; profile_item: '<business type>|<item name, lower case>'; shelf_life: the category slug.
  key text not null check (char_length(key) between 1 and 200),
  -- {value} (paise), {amount, every_days} or {days}.
  value jsonb not null,
  guess jsonb,
  basis jsonb not null default '{}'::jsonb,
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz not null default now()
);
create index real_figure_uses_key on public.real_figure_uses (kind, key, used_at desc, id desc);
alter table public.real_figure_uses enable row level security;
revoke all on table public.real_figure_uses from public, anon, authenticated;
grant select on table public.real_figure_uses to service_role;
comment on table public.real_figure_uses is 'Every "Use the real figure" (0181): the person, the figure, the guess it replaced and its basis. A value is no longer a guess while it holds the figure last used for it.';

-- The latest use of a value's real figure (null: never), with the person's name.
create or replace function core.real_figure_last_use(p_kind text, p_key text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('value', u.value, 'used_at', u.used_at,
                            'used_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = u.used_by))
    from public.real_figure_uses u
   where u.kind = p_kind and u.key = p_key
   order by u.used_at desc, u.id desc
   limit 1;
$$;

-- Still a guess: the value in force is not the real figure last used for it.
create or replace function core.real_figure_is_guess(p_kind text, p_key text, p_now jsonb)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((core.real_figure_last_use(p_kind, p_key)->'value') is distinct from p_now, true);
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Point 215: the real figures
-- ---------------------------------------------------------------------------------------------
-- The morning stop cost: delivered morning doors of the window with their rider's pay on record (the rider tab line:
-- drop pay, km pay and any top-up to the minimum), plus their bags' cost; rounded to the rupee.
create or replace function core.real_stop_cost(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.real_figure_settings := core.real_figure_settings();
  v_guess numeric := core.pricing_value('morning.stop_cost', null);
  v_n integer;
  v_pay numeric;
  v_bags numeric;
  v_real bigint;
  v_from timestamptz := now() - make_interval(days => s.window_days);
begin
  select count(*)::integer, avg(l.pay), avg(coalesce(b.bag_cost, 0)) into v_n, v_pay, v_bags
    from public.orders o
    join public.rider_tab_lines l on l.order_id = o.id and l.status <> 'void'
    left join public.order_bag_costs b on b.order_id = o.id
   where o.status = 'delivered' and o.delivered_at >= v_from and o.channel = 'morning'
     and (p_exclude is null or o.id <> all (p_exclude)) and (p_only is null or o.id = any (p_only));
  v_real := case when v_n > 0 then (round((v_pay + v_bags) / 100.0) * 100)::bigint end;
  return jsonb_build_object(
    'key', 'city', 'guess', v_guess, 'real', case when v_n >= s.min_orders then v_real end, 'so_far', v_real,
    'rider_pay', round(v_pay)::bigint, 'bags', round(v_bags)::bigint, 'cases', v_n, 'min_cases', s.min_orders, 'days', s.window_days,
    'enough', v_n >= s.min_orders,
    'is_guess', core.real_figure_is_guess('stop_cost', 'city', jsonb_build_object('value', v_guess)),
    'used', core.real_figure_last_use('stop_cost', 'city'));
end;
$$;

-- The bags' cost per order: what was paid for every purchase before the latest one, over the delivered orders with
-- carry bags placed from the first purchase's day up to the latest purchase's day (those bags were used up by then:
-- that is why the latest one was bought); rounded to 10 paise. Needs two purchases at least.
create or replace function core.real_bag_cost(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.real_figure_settings := core.real_figure_settings();
  v_guess numeric := core.pricing_value('shared.bag_cost', null);
  v_purchases integer;
  v_first date;
  v_last date;
  v_last_id uuid;
  v_spent bigint;
  v_bags bigint;
  v_orders integer := 0;
  v_real bigint;
begin
  select count(*)::integer, min(bought_on) into v_purchases, v_first from public.bag_purchases;
  select id, bought_on into v_last_id, v_last from public.bag_purchases order by bought_on desc, recorded_at desc, id desc limit 1;
  select coalesce(sum(amount), 0), coalesce(sum(bags), 0) into v_spent, v_bags from public.bag_purchases where id is distinct from v_last_id;
  if v_purchases >= 2 then
    select count(*)::integer into v_orders
      from public.orders o
      join public.order_bag_costs b on b.order_id = o.id
     where o.status = 'delivered'
       and o.created_at >= v_first::timestamp at time zone 'Asia/Kolkata' and o.created_at < v_last::timestamp at time zone 'Asia/Kolkata'
       and (p_exclude is null or o.id <> all (p_exclude)) and (p_only is null or o.id = any (p_only));
  end if;
  v_real := case when v_orders > 0 then (round(v_spent::numeric / v_orders / 10.0) * 10)::bigint end;
  return jsonb_build_object(
    'key', 'city', 'guess', v_guess, 'real', case when v_purchases >= 2 and v_orders >= s.min_orders then v_real end, 'so_far', v_real,
    'purchases', coalesce(v_purchases, 0), 'spent', v_spent, 'bags_bought', v_bags,
    'per_bag', case when v_bags > 0 then round(v_spent::numeric / v_bags, 1) end,
    'bags_per_order', case when v_orders > 0 then round(v_bags::numeric / v_orders, 2) end,
    'from', v_first, 'to', v_last, 'cases', v_orders, 'min_cases', s.min_orders,
    'enough', v_purchases >= 2 and v_orders >= s.min_orders,
    'is_guess', core.real_figure_is_guess('bag_cost', 'city', jsonb_build_object('value', v_guess)),
    'used', core.real_figure_last_use('bag_cost', 'city'));
end;
$$;

-- What businesses of each type really buy, per item of their type's starting profile: from the delivered Business
-- orders of the window, each line whose product the item's words find (as the profile finds it on a shop's shelves),
-- counted in the item's unit (kg, L or pieces; a pack that cannot be counted in it is left out). Per business: its buys
-- (one a day), the middle amount and the middle gap between buys (two buys at least); then the middle business.
create or replace function core.real_profile_items(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from core.real_figure_settings()),
  items as (
    select t.business_type, t.label as type_label, t.sort_order, x.n::integer as n, x.i
      from public.b2b_type_profiles t cross join lateral jsonb_array_elements(t.items) with ordinality x(i, n)
  ),
  lines as materialized (
    select o.user_id, bp.business_type, (o.delivered_at at time zone 'Asia/Kolkata')::date as day, oi.product_id, oi.quantity
      from public.orders o
      join public.business_profiles bp on bp.user_id = o.user_id
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.status = 'delivered' and o.channel = 'b2b' and o.delivered_at >= now() - make_interval(days => (select profile_days from s))
       and (p_exclude is null or o.id <> all (p_exclude)) and (p_only is null or o.id = any (p_only))
  ),
  -- Each product bought once against each item of its buyers' types (the words matched once per product, not per line).
  prods as materialized (
    select distinct l.product_id, l.business_type from lines l
  ),
  fits as materialized (
    select it.business_type, it.n, pr.product_id,
           (select pk.amount from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1) as pack_amount,
           (select pk.unit from core.dish_pack(p.size_amount, p.size_unit, p.unit_label) pk where pk.amount > 0 limit 1) as pack_unit,
           it.i->>'unit' as unit
      from prods pr
      join items it on it.business_type = pr.business_type
      join public.products p on p.id = pr.product_id
     where core.home_words_match(p.name, p.tags, array(select jsonb_array_elements_text(it.i->'words')))
  ),
  buys as (
    select f.business_type, f.n, l.user_id, l.day,
           sum(l.quantity * case when f.unit in ('kg', 'L') and f.pack_unit in ('g', 'ml') then f.pack_amount / 1000.0
                                 when f.unit = 'pcs' and f.pack_unit = 'piece' then f.pack_amount
                                 when f.unit = 'pcs' and f.pack_unit is null then 1 end) as amount
      from fits f join lines l on l.product_id = f.product_id and l.business_type = f.business_type
     where (f.unit in ('kg', 'L') and f.pack_unit in ('g', 'ml')) or (f.unit = 'pcs' and (f.pack_unit = 'piece' or f.pack_unit is null))
     group by f.business_type, f.n, l.user_id, l.day
  ),
  gaps as (
    select b.*, b.day - lag(b.day) over (partition by b.business_type, b.n, b.user_id order by b.day) as gap from buys b
  ),
  per_business as (
    select g.business_type, g.n, g.user_id, count(*) as buys,
           percentile_cont(0.5) within group (order by g.amount) as amount,
           percentile_cont(0.5) within group (order by g.gap) filter (where g.gap is not null) as gap
      from gaps g group by g.business_type, g.n, g.user_id
  ),
  rl as (
    select pb.business_type, pb.n, count(*)::integer as businesses,
           percentile_cont(0.5) within group (order by pb.amount) as amount,
           percentile_cont(0.5) within group (order by pb.gap) as gap
      from per_business pb where pb.buys >= 2 and pb.gap is not null
     group by pb.business_type, pb.n
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'business_type', t.business_type, 'label', t.type_label,
           'items', t.items) order by t.sort_order), '[]'::jsonb)
    from (
      select it.business_type, it.type_label, it.sort_order,
             jsonb_agg(jsonb_build_object(
               'n', it.n, 'key', it.business_type || '|' || lower(btrim(it.i->>'label')), 'label', it.i->>'label', 'unit', it.i->>'unit',
               'guess', jsonb_build_object('amount', (it.i->>'amount')::numeric, 'every_days', (it.i->>'every_days')::integer),
               'real', case when coalesce(r.businesses, 0) >= (select min_businesses from s) then jsonb_build_object('amount', x.amount, 'every_days', x.every_days) end,
               'so_far', case when r.businesses > 0 then jsonb_build_object('amount', x.amount, 'every_days', x.every_days) end,
               'cases', coalesce(r.businesses, 0), 'min_cases', (select min_businesses from s), 'days', (select profile_days from s),
               'enough', coalesce(r.businesses, 0) >= (select min_businesses from s),
               'is_guess', core.real_figure_is_guess('profile_item', it.business_type || '|' || lower(btrim(it.i->>'label')),
                                                     jsonb_build_object('amount', (it.i->>'amount')::numeric, 'every_days', (it.i->>'every_days')::integer)),
               'used', core.real_figure_last_use('profile_item', it.business_type || '|' || lower(btrim(it.i->>'label'))))
               order by it.n) as items
        from items it
        left join rl r on r.business_type = it.business_type and r.n = it.n
        -- kg and litres to a tenth below 10 and whole above; pieces whole; days whole, 1 to 90 (what a profile may hold).
        cross join lateral (select case when r.amount is null then null
                                        when it.i->>'unit' = 'pcs' or r.amount >= 10 then greatest(1, round(r.amount::numeric))
                                        else greatest(0.1, round(r.amount::numeric, 1)) end as amount,
                                   case when r.gap is null then null else least(90, greatest(1, round(r.gap::numeric)))::integer end as every_days) x
       group by it.business_type, it.type_label, it.sort_order) t;
$$;

-- The shelf-life rows: per row, the batches received in the window (goods received only: transfers and returns keep an
-- earlier batch's date) of products that take that row (no shelf life of their own, the row's category the nearest
-- one up with a row), and the middle number of days from the day received to the expiry date.
create or replace function core.real_shelf_life()
returns jsonb language sql stable security definer set search_path = public as $$
  with recursive s as (select * from core.real_figure_settings()),
  up as (
    select c.id as start, c.id, c.parent_id, c.slug, 0 as depth from public.categories c where c.owner_store_id is null
    union all
    select up.start, p.id, p.parent_id, p.slug, up.depth + 1 from public.categories p join up on p.id = up.parent_id where up.depth < 6
  ),
  nearest as (
    select distinct on (up.start) up.start as category_id, r.category_slug
      from up join public.shelf_life_rules r on r.category_slug = up.slug
     order by up.start, up.depth
  ),
  b as (
    select n.category_slug, sb.expiry_date - (sb.received_at at time zone 'Asia/Kolkata')::date as days
      from public.stock_batches sb
      join public.stock_movements m on m.id = sb.source_movement_id and m.kind = 'intake'
      join public.products p on p.id = sb.product_id and p.shelf_life_days is null
      join nearest n on n.category_id = p.category_id
     where sb.expiry_date is not null and sb.received_at >= now() - make_interval(days => (select window_days from s))
  ),
  rl as (
    select b.category_slug, count(*)::integer as batches, round(percentile_cont(0.5) within group (order by b.days))::integer as days
      from b where b.days > 0 group by b.category_slug
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'category_slug', r.category_slug, 'category', c.name, 'guess', r.days,
           'real', case when coalesce(x.batches, 0) >= (select min_batches from s) then least(3650, x.days) end,
           'so_far', case when x.batches > 0 then least(3650, x.days) end,
           'cases', coalesce(x.batches, 0), 'min_cases', (select min_batches from s), 'days', (select window_days from s),
           'enough', coalesce(x.batches, 0) >= (select min_batches from s),
           'is_guess', core.real_figure_is_guess('shelf_life', r.category_slug, jsonb_build_object('days', r.days)),
           'used', core.real_figure_last_use('shelf_life', r.category_slug))
           order by c.name nulls last, r.category_slug), '[]'::jsonb)
    from public.shelf_life_rules r
    left join public.categories c on c.slug = r.category_slug and c.owner_store_id is null
    left join rl x on x.category_slug = r.category_slug;
$$;

-- The parts asked for (null: all): stop_cost, bag_cost, profiles, shelf_life. Console 2's lists leave its own orders
-- out of the figures that come from orders (the shelf lives come from deliveries of goods, not orders).
create or replace function core.real_figures(p_parts text[] default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.real_figure_settings := core.real_figure_settings();
  v jsonb;
begin
  v := jsonb_build_object('settings', to_jsonb(s) - 'id' - 'updated_by', 'left_out', coalesce(cardinality(p_exclude), 0), 'only', p_only is not null);
  if p_parts is null or 'stop_cost' = any (p_parts) then v := v || jsonb_build_object('stop_cost', core.real_stop_cost(p_exclude, p_only)); end if;
  if p_parts is null or 'bag_cost' = any (p_parts) then v := v || jsonb_build_object('bag_cost', core.real_bag_cost(p_exclude, p_only)); end if;
  if p_parts is null or 'profiles' = any (p_parts) then v := v || jsonb_build_object('profiles', core.real_profile_items(p_exclude, p_only)); end if;
  if p_parts is null or 'shelf_life' = any (p_parts) then v := v || jsonb_build_object('shelf_life', core.real_shelf_life()); end if;
  return v;
end;
$$;

-- Admins (Console 1 = Console 2): the real figures beside the guesses.
create or replace function public.admin_real_figures(p_parts text[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.real_figures(p_parts, null, null);
end;
$$;

-- Console 2's service (the database owner): the same with its lists, as every report core.
create or replace function public.report_real_figures_core(p_parts text[] default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select core.real_figures(p_parts, p_exclude, p_only);
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Point 215: "Use the real figure" (a person, through the same function a person calls)
-- ---------------------------------------------------------------------------------------------
-- p_kind: stop_cost, bag_cost, profile_item, shelf_life; p_key: 'city', '<type>|<item name>' or the category slug;
-- p_value: the figure the person saw ({value}, {amount, every_days} or {days}); p_exclude / p_only: Console 2's lists
-- when its real-figures filter was on. The figure is worked out again; refused with NOT_ENOUGH_DATA, FIGURE_CHANGED
-- (it is not what the person saw any more) or NOT_FOUND. Then the value is set by the very function the Console uses
-- for a change by hand (so the settings log has it under the person) and the use is recorded. Answers the figure's
-- entry as admin_real_figures gives it now.
create or replace function public.admin_use_real_figure(p_kind text, p_key text, p_value jsonb, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_fig jsonb;
  v_real jsonb;
  v_guess jsonb;
  v_type text;
  v_item jsonb;
  v_n integer;
  v_profile jsonb;
  v_out jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind in ('stop_cost', 'bag_cost') then
    if p_key is distinct from 'city' then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    v_fig := case p_kind when 'stop_cost' then core.real_stop_cost(p_exclude, p_only) else core.real_bag_cost(p_exclude, p_only) end;
    if not (v_fig->>'enough')::boolean then
      raise exception 'NOT_ENOUGH_DATA' using errcode = 'P0001';
    end if;
    v_real := jsonb_build_object('value', (v_fig->>'real')::numeric);
    v_guess := jsonb_build_object('value', (v_fig->>'guess')::numeric);
    if (p_value->>'value') is null or (p_value->>'value')::numeric is distinct from (v_real->>'value')::numeric then
      raise exception 'FIGURE_CHANGED' using errcode = 'P0001';
    end if;
    perform public.admin_set_pricing_value(case p_kind when 'stop_cost' then 'morning.stop_cost' else 'shared.bag_cost' end,
                                           (v_real->>'value')::numeric, null, 'console', null);
  elsif p_kind = 'profile_item' then
    v_type := split_part(coalesce(p_key, ''), '|', 1);
    select x.v into v_fig
      from jsonb_array_elements(core.real_profile_items(p_exclude, p_only)) t(v), jsonb_array_elements(t.v->'items') x(v)
     where t.v->>'business_type' = v_type and x.v->>'key' = p_key
     limit 1;
    if v_fig is null then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    if not (v_fig->>'enough')::boolean then
      raise exception 'NOT_ENOUGH_DATA' using errcode = 'P0001';
    end if;
    v_real := v_fig->'real';
    v_guess := v_fig->'guess';
    if (p_value->>'amount')::numeric is distinct from (v_real->>'amount')::numeric
       or (p_value->>'every_days')::numeric is distinct from (v_real->>'every_days')::numeric then
      raise exception 'FIGURE_CHANGED' using errcode = 'P0001';
    end if;
    -- The whole profile as it is, with this item's amount and days changed, through the Console's own save.
    v_n := (v_fig->>'n')::integer;
    select to_jsonb(t) into v_profile from public.b2b_type_profiles t where t.business_type = v_type;
    v_item := v_profile->'items'->(v_n - 1);
    if v_item is null or lower(btrim(v_item->>'label')) <> split_part(p_key, '|', 2) then
      raise exception 'FIGURE_CHANGED' using errcode = 'P0001';
    end if;
    v_profile := jsonb_set(v_profile, array['items', (v_n - 1)::text],
                           v_item || jsonb_build_object('amount', (v_real->>'amount')::numeric, 'every_days', (v_real->>'every_days')::integer));
    perform public.admin_set_b2b_profile(v_type, v_profile);
  elsif p_kind = 'shelf_life' then
    select x.v into v_fig from jsonb_array_elements(core.real_shelf_life()) x(v) where x.v->>'category_slug' = p_key limit 1;
    if v_fig is null then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    if not (v_fig->>'enough')::boolean then
      raise exception 'NOT_ENOUGH_DATA' using errcode = 'P0001';
    end if;
    v_real := jsonb_build_object('days', (v_fig->>'real')::integer);
    v_guess := jsonb_build_object('days', (v_fig->>'guess')::integer);
    if (p_value->>'days')::numeric is distinct from (v_real->>'days')::numeric then
      raise exception 'FIGURE_CHANGED' using errcode = 'P0001';
    end if;
    perform public.admin_shelf_life_set(p_key, (v_real->>'days')::integer);
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.real_figure_uses (kind, key, value, guess, basis, used_by)
  values (p_kind, p_key, v_real, v_guess,
          jsonb_strip_nulls(jsonb_build_object('cases', v_fig->'cases', 'days', v_fig->'days', 'rider_pay', v_fig->'rider_pay', 'bags', v_fig->'bags',
                                               'purchases', v_fig->'purchases', 'from', v_fig->'from', 'to', v_fig->'to',
                                               'left_out', nullif(coalesce(cardinality(p_exclude), 0), 0), 'only', case when p_only is not null then true end)),
          (select id from public.profiles where id = auth.uid()));
  v_out := case p_kind
    when 'stop_cost' then core.real_stop_cost(p_exclude, p_only)
    when 'bag_cost' then core.real_bag_cost(p_exclude, p_only)
    when 'profile_item' then (select x.v from jsonb_array_elements(core.real_profile_items(p_exclude, p_only)) t(v), jsonb_array_elements(t.v->'items') x(v)
                               where t.v->>'business_type' = v_type and x.v->>'key' = p_key limit 1)
    else (select x.v from jsonb_array_elements(core.real_shelf_life()) x(v) where x.v->>'category_slug' = p_key limit 1) end;
  return v_out;
end;
$$;

-- What the reports mark as a guess (cheap: no figure is worked out). stop_cost and bag_cost: whether each is still a
-- guess and its value; profiles and shelf_life: how many items or rows are still a guess, of how many.
create or replace function public.admin_guess_marks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_stop numeric := core.pricing_value('morning.stop_cost', null);
  v_bag numeric := core.pricing_value('shared.bag_cost', null);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'stop_cost', jsonb_build_object('value', v_stop, 'guess', core.real_figure_is_guess('stop_cost', 'city', jsonb_build_object('value', v_stop))),
    'bag_cost', jsonb_build_object('value', v_bag, 'guess', core.real_figure_is_guess('bag_cost', 'city', jsonb_build_object('value', v_bag))),
    'profiles', (select jsonb_build_object('items', count(*), 'guesses', count(*) filter (where core.real_figure_is_guess('profile_item',
                                             t.business_type || '|' || lower(btrim(x.i->>'label')),
                                             jsonb_build_object('amount', (x.i->>'amount')::numeric, 'every_days', (x.i->>'every_days')::integer))))
                   from public.b2b_type_profiles t cross join lateral jsonb_array_elements(t.items) x(i)),
    'shelf_life', (select jsonb_build_object('rows', count(*), 'guesses', count(*) filter (where core.real_figure_is_guess('shelf_life', r.category_slug,
                                                                                                                        jsonb_build_object('days', r.days))))
                     from public.shelf_life_rules r));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Point 215: Console > Settings > Real figures, and the bag purchases
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_real_figure_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' || jsonb_build_object('updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = s.updated_by))
            from public.real_figure_settings s where s.id);
end;
$$;

-- A patch: window_days, profile_days, min_orders, min_businesses, min_batches. BAD_VALUE outside their ranges.
create or replace function public.admin_set_real_figure_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.real_figure_settings := core.real_figure_settings();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    v.window_days := coalesce((p->>'window_days')::integer, v.window_days);
    v.profile_days := coalesce((p->>'profile_days')::integer, v.profile_days);
    v.min_orders := coalesce((p->>'min_orders')::integer, v.min_orders);
    v.min_businesses := coalesce((p->>'min_businesses')::integer, v.min_businesses);
    v.min_batches := coalesce((p->>'min_batches')::integer, v.min_batches);
    update public.real_figure_settings
       set window_days = v.window_days, profile_days = v.profile_days, min_orders = v.min_orders, min_businesses = v.min_businesses,
           min_batches = v.min_batches, updated_at = now(), updated_by = auth.uid()
     where id and (window_days, profile_days, min_orders, min_businesses, min_batches)
                  is distinct from (v.window_days, v.profile_days, v.min_orders, v.min_businesses, v.min_batches);
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end;
  return public.admin_real_figure_settings();
end;
$$;

-- The bag purchases, newest first (the last 50).
create or replace function public.admin_bag_purchases()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'bought_on', b.bought_on, 'bags', b.bags, 'amount', b.amount, 'note', b.note,
                                                       'recorded_at', b.recorded_at,
                                                       'recorded_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = b.recorded_by))
                                    order by b.bought_on desc, b.recorded_at desc)
                     from (select * from public.bag_purchases order by bought_on desc, recorded_at desc limit 50) b), '[]'::jsonb);
end;
$$;

-- Records a purchase (BAD_VALUE: a day in the future or more than two years back, no bags, nothing paid).
create or replace function public.admin_add_bag_purchase(p_bought_on date, p_bags integer, p_amount bigint, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_bought_on is null or p_bought_on > core.ist_today() or p_bought_on < core.ist_today() - 730
     or p_bags is null or p_bags not between 1 and 10000000 or p_amount is null or p_amount not between 1 and 100000000000
     or char_length(coalesce(p_note, '')) > 200 then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  insert into public.bag_purchases (bought_on, bags, amount, note, recorded_by)
  values (p_bought_on, p_bags, p_amount, nullif(btrim(coalesce(p_note, '')), ''), (select id from public.profiles where id = auth.uid()));
  return public.admin_bag_purchases();
end;
$$;

-- Removes a purchase typed by mistake (the settings log keeps it).
create or replace function public.admin_remove_bag_purchase(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.bag_purchases where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return public.admin_bag_purchases();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (as 0062: nothing callable without a login; cores only for the database owner)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.speed_signals(timestamptz, timestamptz), core.real_figure_settings(), core.real_figure_last_use(text, text),
  core.real_figure_is_guess(text, text, jsonb), core.real_stop_cost(uuid[], uuid[]), core.real_bag_cost(uuid[], uuid[]),
  core.real_profile_items(uuid[], uuid[]), core.real_shelf_life(), core.real_figures(text[], uuid[], uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.report_real_figures_core(text[], uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.run_speed_signals() from public, anon, authenticated;
revoke execute on function public.admin_speed_signals(), public.admin_speed_set_signals(integer, integer, integer), public.admin_real_figures(text[]),
  public.admin_use_real_figure(text, text, jsonb, uuid[], uuid[]), public.admin_guess_marks(), public.admin_real_figure_settings(),
  public.admin_set_real_figure_settings(jsonb), public.admin_bag_purchases(), public.admin_add_bag_purchase(date, integer, bigint, text),
  public.admin_remove_bag_purchase(uuid)
  from public, anon;
grant execute on function public.admin_speed_signals(), public.admin_speed_set_signals(integer, integer, integer), public.admin_real_figures(text[]),
  public.admin_use_real_figure(text, text, jsonb, uuid[], uuid[]), public.admin_guess_marks(), public.admin_real_figure_settings(),
  public.admin_set_real_figure_settings(jsonb), public.admin_bag_purchases(), public.admin_add_bag_purchase(date, integer, bigint, text),
  public.admin_remove_bag_purchase(uuid)
  to authenticated, service_role;
-- The AI service's role (0040) reads and changes none of this.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.admin_use_real_figure(text, text, jsonb, uuid[], uuid[]), public.admin_speed_set_signals(integer, integer, integer),
             public.admin_set_real_figure_settings(jsonb), public.admin_add_bag_purchase(date, integer, bigint, text), public.admin_remove_bag_purchase(uuid),
             public.report_real_figures_core(text[], uuid[], uuid[]), public.run_speed_signals() from ai_service';
  end if;
end $$;
