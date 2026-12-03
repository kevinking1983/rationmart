-- 0142: the owner's morning page, the store scorecard and the What-if page (build "reports"; the
-- owner's review points 7, 8 and 9, decided 2 Dec 2026).
--
-- 1. Settings the owner controls (Console > Settings > Reports; every change in the settings log):
--    morning_levels     a level per morning number ("red only where a number crosses a level you
--                       set"); empty = never red. Starting levels as drawn: on time below 93 %,
--                       problems above 8, wastage above ₹3,000, true profit below ₹10,000.
--    scorecard_targets  per measure a target (green) and how far it may slip before red (amber up to
--                       there): packing time, on-time rate, fill rate, item-check accuracy, wastage,
--                       cash differences, busy pauses.
-- 2. The morning page (Main > Morning page; admins land on it): nine numbers for yesterday (an India
--    day, midnight to midnight) against the same day last week, a line on where and when for every red
--    number, "Needs you today" and the per-store table. One call: public.admin_morning; its core
--    public.report_morning_core takes Console 2's lists (p_exclude / p_only, as every report core),
--    so Console 2 shows the same page with its own and pushed orders left out. Plain figures, no AI.
-- 3. Reports > Store scorecard (admins): per store and per India week (Monday to Sunday) for the last
--    8 weeks (or 4 to 26): packing time, on-time rate, fill rate, item-check accuracy, wastage, cash
--    differences, busy pauses, each green, amber or red against the targets. public.admin_store_scorecard,
--    core public.report_store_scorecard_core (with the lists). Plain figures, no AI.
-- 4. Reports > What-if (admins; Console 2 for the owner): the assumptions (whatif_assumptions, editable,
--    seeded from the test set's patterns, every change logged), the real numbers the simulation reads
--    (cost prices, rider pay, our fees, the bags' cost, market prices researched, real orders), and the
--    results (whatif_runs). The simulation itself runs in the Edge Function what-if (a documented,
--    tested model, no outside AI provider), as the database role ai_service (no service key). It is
--    an AI feature by the company's definition (ai_features 'what_if', admins only): every run is
--    stored in ai_recommendations as well, its
--    results are estimates that change nothing; "Use this value" goes through Pricing and margins'
--    own function (admin_set_pricing_value, source what_if) as the admin, after the Console's
--    confirmation box, and marks the run's recommendation accepted under that admin.
--
-- New tables: morning_levels, scorecard_targets, whatif_assumptions, whatif_runs.
-- New functions: listed in section 8 (grants). No existing function or table is replaced; rows are
-- added to ai_features and metric_definitions, and indexes to support_approvals, support_refunds,
-- payments, order_check_log and throw_outs.
-- As in 0062, nothing here runs without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings: the morning levels and the scorecard targets
-- ---------------------------------------------------------------------------------------------
create table public.morning_levels (
  key text primary key check (key in ('orders', 'sales', 'true_profit', 'on_time', 'problems', 'new_customers',
                                      'returning_customers', 'avg_basket', 'wastage')),
  -- Red when the number is below this (or above it, for problems and wastage); empty: never red.
  -- Money in paise, on time in %, the rest counts.
  level numeric check (level is null or level >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.morning_levels (key, level) values
  ('orders', null), ('sales', null), ('true_profit', 1000000), ('on_time', 93), ('problems', 8),
  ('new_customers', null), ('returning_customers', null), ('avg_basket', null), ('wastage', 300000)
on conflict (key) do nothing;
alter table public.morning_levels enable row level security;  -- no policies: the functions below
revoke all on table public.morning_levels from public, anon, authenticated;
grant select on table public.morning_levels to service_role;
create trigger log_setting_change after update on public.morning_levels
  for each row execute function core.log_setting_change('morning_levels', 'key');

create table public.scorecard_targets (
  key text primary key check (key in ('packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses')),
  target numeric not null check (target >= 0),
  -- Amber from the target up to this value (worse than the target); past it red.
  amber numeric not null check (amber >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- Lower is better for packing time, wastage, cash differences and busy pauses; higher for the rest.
  check (case when key in ('packing_minutes', 'wastage_pct', 'cash_diff', 'busy_pauses') then amber >= target else amber <= target end),
  check (key not in ('on_time_pct', 'fill_pct', 'check_pct') or target <= 100)
);
insert into public.scorecard_targets (key, target, amber) values
  ('packing_minutes', 5, 6), ('on_time_pct', 93, 90), ('fill_pct', 98, 96), ('check_pct', 99, 98),
  ('wastage_pct', 1.5, 2), ('cash_diff', 20000, 50000), ('busy_pauses', 2, 4)
on conflict (key) do nothing;
alter table public.scorecard_targets enable row level security;
revoke all on table public.scorecard_targets from public, anon, authenticated;
grant select on table public.scorecard_targets to service_role;
create trigger log_setting_change after update on public.scorecard_targets
  for each row execute function core.log_setting_change('scorecard_targets', 'key');

-- Whether a morning number is red below its level (else above).
create or replace function core.morning_below(p_key text)
returns boolean language sql immutable as $$
  select p_key not in ('problems', 'wastage');
$$;

-- Whether a scorecard measure is better lower.
create or replace function core.scorecard_lower_better(p_key text)
returns boolean language sql immutable as $$
  select p_key in ('packing_minutes', 'wastage_pct', 'cash_diff', 'busy_pauses');
$$;

-- green, amber or red for a measure's value against its target; null without a value.
create or replace function core.scorecard_status(p_key text, p_value numeric)
returns text language sql stable security definer set search_path = public as $$
  select case when p_value is null or t.key is null then null
              when core.scorecard_lower_better(p_key) then
                case when p_value <= t.target then 'green' when p_value <= t.amber then 'amber' else 'red' end
              else
                case when p_value >= t.target then 'green' when p_value >= t.amber then 'amber' else 'red' end
         end
    from (select 1) one left join public.scorecard_targets t on t.key = p_key;
$$;

-- The levels and targets with who changed them last (the Settings cards and both reports).
create or replace function core.report_levels()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'morning', (select jsonb_agg(jsonb_build_object('key', m.key, 'level', m.level, 'below', core.morning_below(m.key), 'updated_at', m.updated_at,
                                                    'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = m.updated_by))
                                 order by array_position(array['orders', 'sales', 'true_profit', 'on_time', 'problems', 'new_customers', 'returning_customers', 'avg_basket', 'wastage'], m.key))
                  from public.morning_levels m),
    'scorecard', (select jsonb_agg(jsonb_build_object('key', t.key, 'target', t.target, 'amber', t.amber, 'lower_better', core.scorecard_lower_better(t.key),
                                                      'updated_at', t.updated_at,
                                                      'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = t.updated_by))
                                   order by array_position(array['packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses'], t.key))
                    from public.scorecard_targets t));
$$;

create or replace function public.admin_report_levels()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.report_levels();
end;
$$;

-- A morning number's level (null: never red). Money in paise, on time in % (0 to 100).
create or replace function public.admin_set_morning_level(p_key text, p_level numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.morning_levels where key = p_key) then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if p_level is not null and (p_level < 0 or (p_key = 'on_time' and p_level > 100) or p_level > 100000000000) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.morning_levels set level = p_level, updated_by = auth.uid(), updated_at = now()
   where key = p_key and level is distinct from p_level;
  return public.admin_report_levels();
end;
$$;

-- A scorecard measure's target and amber limit (amber on the worse side of the target, or equal).
create or replace function public.admin_set_scorecard_target(p_key text, p_target numeric, p_amber numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.scorecard_targets where key = p_key) then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if p_target is null or p_amber is null or p_target < 0 or p_amber < 0 or p_target > 100000000 or p_amber > 100000000
     or (p_key in ('on_time_pct', 'fill_pct', 'check_pct') and p_target > 100)
     or (core.scorecard_lower_better(p_key) and p_amber < p_target)
     or (not core.scorecard_lower_better(p_key) and p_amber > p_target) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.scorecard_targets set target = p_target, amber = p_amber, updated_by = auth.uid(), updated_at = now()
   where key = p_key and (target, amber) is distinct from (p_target, p_amber);
  return public.admin_report_levels();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Indexes the two reports read by time
-- ---------------------------------------------------------------------------------------------
create index if not exists support_approvals_created_idx on public.support_approvals (created_at);
create index if not exists support_refunds_created_idx on public.support_refunds (created_at);
create index if not exists payments_cod_collected_idx on public.payments (collected_at) where provider = 'cod' and collected_at is not null;
create index if not exists order_check_log_store_at_idx on public.order_check_log (store_id, at);
create index if not exists store_busy_log_store_at_idx on public.store_busy_log (store_id, at);

-- ---------------------------------------------------------------------------------------------
-- 3. The morning page
-- ---------------------------------------------------------------------------------------------
-- One India day's figures per store (the stores with anything that day). Orders: delivered that
-- day; sales: what they came to (items and fees, less discounts; tips go to the rider); true profit
-- (0141); on time: delivered by the promised time (10-minute) or the slot's end (2-day); problems:
-- missing-item claims filed, other refunds support gave, failed deliveries; customers: those whose
-- delivered order that day was their first (new) or not (returning); wastage: thrown out
-- (Inventory > Throw out) at the last goods-received cost. Rows that follow an order pass the lists;
-- wastage belongs to no order, so it is left out with p_only.
create or replace function core.morning_stores(p_day date, p_store_id uuid, p_exclude uuid[], p_only uuid[])
returns table (store_id uuid, orders integer, sales bigint, true_profit bigint, loss_orders integer, cost_unknown integer,
               timed integer, on_time integer, missing integer, refunds integer, failed integer,
               new_customers integer, returning_customers integer, wastage bigint)
language sql stable security definer set search_path = public as $$
  with b as (
    select core.ist_day_start(p_day) as v_from, core.ist_day_start(p_day + 1) as v_to
  ), d as (
    select o.id, o.store_id, o.user_id, o.total - o.tip as sale, o.delivered_at, coalesce(o.promised_at, o.slot_end) as due
      from public.orders o, b
     where o.status = 'delivered' and o.delivered_at >= b.v_from and o.delivered_at < b.v_to
       and (p_store_id is null or o.store_id = p_store_id)
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), firsts as (
    select u.user_id,
           not exists (select 1 from public.orders o2, b
                        where o2.user_id = u.user_id and o2.status = 'delivered' and o2.delivered_at < b.v_from
                          and public.report_order_passes(o2.id, p_exclude, p_only)) as is_new
      from (select distinct user_id from d) u
  ), oa as (
    select d.store_id, count(*)::int as orders, sum(d.sale)::bigint as sales,
           count(*) filter (where d.due is not null)::int as timed,
           count(*) filter (where d.due is not null and d.delivered_at <= d.due)::int as on_time,
           count(distinct d.user_id) filter (where f.is_new)::int as new_c,
           count(distinct d.user_id) filter (where not f.is_new)::int as ret_c
      from d join firsts f on f.user_id = d.user_id
     group by d.store_id
  ), tp as (
    select p.store_id, sum(p.profit)::bigint as profit, count(*) filter (where p.profit < 0)::int as losses,
           count(*) filter (where not p.cost_known)::int as unknown
      from core.order_true_profit((select coalesce(array_agg(d.id), '{}') from d)) p
     group by p.store_id
  ), pr as (
    select o.store_id, count(*) filter (where k = 'missing')::int as missing, count(*) filter (where k = 'refund')::int as refunds,
           count(*) filter (where k = 'failed')::int as failed
      from (
        select 'missing' as k, t.order_id
          from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id, b
         where a.kind = 'missing_items' and a.status <> 'rejected' and a.created_at >= b.v_from and a.created_at < b.v_to and t.order_id is not null
        union all
        select 'refund', r.order_id
          from public.support_refunds r, b
         where r.created_at >= b.v_from and r.created_at < b.v_to and r.order_id is not null
           and not exists (select 1 from public.support_approvals a where a.ticket_id = r.ticket_id and a.kind = 'missing_items')
        union all
        select 'failed', f.order_id from public.failed_deliveries f, b where f.failed_at >= b.v_from and f.failed_at < b.v_to
      ) x join public.orders o on o.id = x.order_id
     where (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
     group by o.store_id
  ), w as (
    select t.store_id, sum(t.quantity * coalesce(c.last_unit_cost, 0))::bigint as value
      from public.throw_outs t left join public.inventory_costs c on c.store_id = t.store_id and c.product_id = t.product_id, b
     where t.recorded_at >= b.v_from and t.recorded_at < b.v_to and (p_store_id is null or t.store_id = p_store_id) and p_only is null
     group by t.store_id
  ), ids as (
    select oa.store_id from oa union select tp.store_id from tp union select pr.store_id from pr union select w.store_id from w
  )
  select i.store_id, coalesce(oa.orders, 0), coalesce(oa.sales, 0), coalesce(tp.profit, 0), coalesce(tp.losses, 0), coalesce(tp.unknown, 0),
         coalesce(oa.timed, 0), coalesce(oa.on_time, 0), coalesce(pr.missing, 0), coalesce(pr.refunds, 0), coalesce(pr.failed, 0),
         coalesce(oa.new_c, 0), coalesce(oa.ret_c, 0), coalesce(w.value, 0)
    from ids i
    left join oa on oa.store_id = i.store_id
    left join tp on tp.store_id = i.store_id
    left join pr on pr.store_id = i.store_id
    left join w on w.store_id = i.store_id;
$$;

-- New and returning customers of a day across the stores (a customer counts once).
create or replace function core.morning_customers(p_day date, p_store_id uuid, p_exclude uuid[], p_only uuid[],
                                                  out new_customers integer, out returning_customers integer)
language sql stable security definer set search_path = public as $$
  with u as (
    select distinct o.user_id from public.orders o
     where o.status = 'delivered' and o.delivered_at >= core.ist_day_start(p_day) and o.delivered_at < core.ist_day_start(p_day + 1)
       and (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
  ), f as (
    select not exists (select 1 from public.orders o2
                        where o2.user_id = u.user_id and o2.status = 'delivered' and o2.delivered_at < core.ist_day_start(p_day)
                          and public.report_order_passes(o2.id, p_exclude, p_only)) as is_new
      from u
  )
  select (count(*) filter (where is_new))::int, (count(*) filter (where not is_new))::int from f;
$$;


-- A figure added up over core.morning_stores rows (as jsonb).
create or replace function core.jsum(p_rows jsonb, p_key text)
returns numeric language sql immutable as $$
  select coalesce(sum((e->>p_key)::numeric), 0) from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e;
$$;

-- The morning page for one India day (yesterday by default) against the same day a week before.
-- p_store_id: one store's page. Levels: on time and the average basket apply to one store as set;
-- the totals' levels (orders, sales, true profit, problems, customers, wastage) are for all stores
-- together, so a store's own page marks only those two. Each red number gets the facts for one line
-- on where and when ("why"): the store and two-hour window (India time, by the promised time) with
-- the most late deliveries or problems, the store with the most wastage and its biggest item, or the
-- store whose figure fell most against last week. "Needs you today" is today's work (approvals,
-- deliveries to receive, low stock, paused stores), not a figure, so the lists do not change it.
create or replace function public.report_morning_core(p_day date default null, p_store_id uuid default null,
                                                      p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := coalesce(p_day, core.ist_today() - 1);
  v_from timestamptz;
  v_to timestamptz;
  v_now jsonb;
  v_prev jsonb;
  c_now record;
  c_prev record;
  v_vals jsonb;
  v_lasts jsonb;
  v_numbers jsonb := '[]'::jsonb;
  v_key text;
  v_value numeric;
  v_level numeric;
  v_red boolean;
  v_why jsonb;
  v_needs jsonb := '[]'::jsonb;
  v_n integer;
  v_today date := core.ist_today();
begin
  v_from := core.ist_day_start(v_day);
  v_to := core.ist_day_start(v_day + 1);
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_now from core.morning_stores(v_day, p_store_id, p_exclude, p_only) s;
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_prev from core.morning_stores(v_day - 7, p_store_id, p_exclude, p_only) s;
  select * into c_now from core.morning_customers(v_day, p_store_id, p_exclude, p_only);
  select * into c_prev from core.morning_customers(v_day - 7, p_store_id, p_exclude, p_only);

  v_vals := jsonb_build_object(
    'orders', core.jsum(v_now, 'orders'), 'sales', core.jsum(v_now, 'sales'), 'true_profit', core.jsum(v_now, 'true_profit'),
    'on_time', case when core.jsum(v_now, 'timed') > 0 then round(core.jsum(v_now, 'on_time') * 100 / core.jsum(v_now, 'timed'), 1) end,
    'problems', core.jsum(v_now, 'missing') + core.jsum(v_now, 'refunds') + core.jsum(v_now, 'failed'),
    'new_customers', c_now.new_customers, 'returning_customers', c_now.returning_customers,
    'avg_basket', case when core.jsum(v_now, 'orders') > 0 then round(core.jsum(v_now, 'sales') / core.jsum(v_now, 'orders')) end,
    'wastage', core.jsum(v_now, 'wastage'));
  v_lasts := jsonb_build_object(
    'orders', core.jsum(v_prev, 'orders'), 'sales', core.jsum(v_prev, 'sales'), 'true_profit', core.jsum(v_prev, 'true_profit'),
    'on_time', case when core.jsum(v_prev, 'timed') > 0 then round(core.jsum(v_prev, 'on_time') * 100 / core.jsum(v_prev, 'timed'), 1) end,
    'problems', core.jsum(v_prev, 'missing') + core.jsum(v_prev, 'refunds') + core.jsum(v_prev, 'failed'),
    'new_customers', c_prev.new_customers, 'returning_customers', c_prev.returning_customers,
    'avg_basket', case when core.jsum(v_prev, 'orders') > 0 then round(core.jsum(v_prev, 'sales') / core.jsum(v_prev, 'orders')) end,
    'wastage', core.jsum(v_prev, 'wastage'));

  foreach v_key in array array['orders', 'sales', 'true_profit', 'on_time', 'problems', 'new_customers', 'returning_customers', 'avg_basket', 'wastage'] loop
    v_value := (v_vals->>v_key)::numeric;
    v_level := (select l.level from public.morning_levels l where l.key = v_key);
    v_red := v_level is not null and v_value is not null and (p_store_id is null or v_key in ('on_time', 'avg_basket'))
             and case when core.morning_below(v_key) then v_value < v_level else v_value > v_level end;
    v_why := null;
    if v_red and v_key = 'on_time' then
      -- The store and two-hour window (by the promised time) with the most late deliveries.
      select jsonb_build_object('kind', 'window', 'store_id', x.store_id, 'store_name', s.name,
                                'from_hour', x.h, 'to_hour', x.h + 2, 'count', x.late, 'of', x.n)
        into v_why
        from (select o.store_id, (floor(extract(hour from coalesce(o.promised_at, o.slot_end) at time zone 'Asia/Kolkata') / 2) * 2)::int as h,
                     count(*) filter (where o.delivered_at > coalesce(o.promised_at, o.slot_end))::int as late, count(*)::int as n
                from public.orders o
               where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to and coalesce(o.promised_at, o.slot_end) is not null
                 and (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
               group by 1, 2) x
        join public.stores s on s.id = x.store_id
       where x.late > 0
       order by x.late desc, x.late::numeric / x.n desc, x.h
       limit 1;
    elsif v_red and v_key = 'problems' then
      -- The store and two-hour window (when the order was delivered, else when the problem was raised) with the most problems.
      select jsonb_build_object('kind', 'window', 'store_id', x.store_id, 'store_name', s.name,
                                'from_hour', x.h, 'to_hour', x.h + 2, 'count', x.n, 'of', v_value, 'main', x.main)
        into v_why
        from (select o.store_id, (floor(extract(hour from coalesce(o.delivered_at, y.at) at time zone 'Asia/Kolkata') / 2) * 2)::int as h,
                     count(*)::int as n, mode() within group (order by y.k) as main
                from (select 'missing_items' as k, t.order_id, a.created_at as at
                        from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
                       where a.kind = 'missing_items' and a.status <> 'rejected' and a.created_at >= v_from and a.created_at < v_to
                      union all
                      select 'refunds', r.order_id, r.created_at from public.support_refunds r
                       where r.created_at >= v_from and r.created_at < v_to
                         and not exists (select 1 from public.support_approvals a where a.ticket_id = r.ticket_id and a.kind = 'missing_items')
                      union all
                      select 'failed_deliveries', f.order_id, f.failed_at from public.failed_deliveries f where f.failed_at >= v_from and f.failed_at < v_to) y
                join public.orders o on o.id = y.order_id
               where (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
               group by 1, 2) x
        join public.stores s on s.id = x.store_id
       order by x.n desc, x.h
       limit 1;
    elsif v_red and v_key = 'wastage' then
      -- The store with the most wastage, and its biggest item.
      select jsonb_build_object('kind', 'most', 'store_id', s.id, 'store_name', s.name, 'amount', (e->>'wastage')::bigint,
                                'item', (select p.name from public.throw_outs t join public.products p on p.id = t.product_id
                                           left join public.inventory_costs c on c.store_id = t.store_id and c.product_id = t.product_id
                                          where t.store_id = s.id and t.recorded_at >= v_from and t.recorded_at < v_to
                                          group by p.id, p.name order by sum(t.quantity * coalesce(c.last_unit_cost, 0)) desc, p.name limit 1))
        into v_why
        from jsonb_array_elements(v_now) e join public.stores s on s.id = (e->>'store_id')::uuid
       where (e->>'wastage')::bigint > 0
       order by (e->>'wastage')::bigint desc, s.name
       limit 1;
    elsif v_red and p_store_id is null then
      -- The store whose figure fell most against the same day last week.
      -- Where nothing fell, the store with the lowest figure.
      select jsonb_build_object('kind', case when x.v < x.l then 'drop' else 'lowest' end, 'store_id', s.id, 'store_name', s.name, 'value', x.v, 'last', x.l,
                                'loss_orders', case when v_key = 'true_profit' then x.losses end)
        into v_why
        from (select coalesce(n.sid, p.sid) as sid,
                     case v_key when 'avg_basket' then case when coalesce(n.orders, 0) > 0 then round(n.sales / n.orders) end
                                else coalesce(n.val, 0) end as v,
                     case v_key when 'avg_basket' then case when coalesce(p.orders, 0) > 0 then round(p.sales / p.orders) end
                                else coalesce(p.val, 0) end as l,
                     n.losses
                from (select (e->>'store_id')::uuid as sid, (e->>v_key)::numeric as val, (e->>'orders')::numeric as orders,
                             (e->>'sales')::numeric as sales, (e->>'loss_orders')::int as losses
                        from jsonb_array_elements(v_now) e) n
                full join (select (e->>'store_id')::uuid as sid, (e->>v_key)::numeric as val, (e->>'orders')::numeric as orders,
                                  (e->>'sales')::numeric as sales
                             from jsonb_array_elements(v_prev) e) p on p.sid = n.sid) x
        join public.stores s on s.id = x.sid
       where x.v is not null and x.l is not null
       order by case when x.v < x.l then 0 else 1 end, case when x.v < x.l then x.v - x.l else x.v end, s.name
       limit 1;
    end if;
    v_numbers := v_numbers || jsonb_build_array(jsonb_build_object(
      'key', v_key, 'value', v_vals->v_key, 'last', v_lasts->v_key, 'level', v_level, 'below', core.morning_below(v_key),
      'level_applies', p_store_id is null or v_key in ('on_time', 'avg_basket'), 'red', coalesce(v_red, false), 'why', v_why));
  end loop;

  -- Needs you today: only what applies (a line with nothing to do is left out).
  select count(*) into v_n from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
    left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind in ('refund', 'missing_items') and (p_store_id is null or o.store_id = p_store_id);
  if v_n > 0 then v_needs := v_needs || jsonb_build_array(jsonb_build_object('key', 'approvals', 'count', v_n, 'href', '/support/approvals')); end if;
  select count(*) into v_n from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
    left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind = 'failed_delivery' and (p_store_id is null or o.store_id = p_store_id);
  if v_n > 0 then v_needs := v_needs || jsonb_build_array(jsonb_build_object('key', 'failed_deliveries', 'count', v_n, 'href', '/support/approvals')); end if;
  select count(*) into v_n from public.purchase_orders po
   where po.status in ('sent', 'partly_received') and po.expected_at <= v_today and (p_store_id is null or po.store_id = p_store_id);
  if v_n > 0 then v_needs := v_needs || jsonb_build_array(jsonb_build_object('key', 'purchase_orders', 'count', v_n, 'href', '/buying/orders')); end if;
  select count(*) into v_n from public.console_alerts a
   where a.kind = 'low_stock' and a.closed_at is null and (p_store_id is null or a.store_id = p_store_id);
  if v_n > 0 then v_needs := v_needs || jsonb_build_array(jsonb_build_object('key', 'low_stock', 'count', v_n, 'href', '/inventory/levels')); end if;
  select count(*) into v_n from public.store_busy_now b
   where b.state in ('paused_busy', 'paused_no_riders') and (p_store_id is null or b.store_id = p_store_id);
  if v_n > 0 then v_needs := v_needs || jsonb_build_array(jsonb_build_object('key', 'paused_stores', 'count', v_n, 'href', '/stores/log')); end if;

  return jsonb_build_object(
    'day', v_day, 'compare_day', v_day - 7, 'store_id', p_store_id,
    'numbers', v_numbers,
    'problems', jsonb_build_object('missing_items', core.jsum(v_now, 'missing'), 'refunds', core.jsum(v_now, 'refunds'), 'failed_deliveries', core.jsum(v_now, 'failed')),
    'problems_last', jsonb_build_object('missing_items', core.jsum(v_prev, 'missing'), 'refunds', core.jsum(v_prev, 'refunds'), 'failed_deliveries', core.jsum(v_prev, 'failed')),
    'cost_unknown', core.jsum(v_now, 'cost_unknown'),
    'per_store', coalesce((select jsonb_agg(jsonb_build_object(
        'store_id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
        'orders', (e->>'orders')::int, 'sales', (e->>'sales')::bigint, 'true_profit', (e->>'true_profit')::bigint,
        'on_time', case when (e->>'timed')::int > 0 then round((e->>'on_time')::numeric * 100 / (e->>'timed')::numeric, 1) end,
        'problems', (e->>'missing')::int + (e->>'refunds')::int + (e->>'failed')::int, 'wastage', (e->>'wastage')::bigint)
        order by (e->>'sales')::bigint desc, s.name)
      from jsonb_array_elements(v_now) e join public.stores s on s.id = (e->>'store_id')::uuid), '[]'::jsonb),
    'needs_you', v_needs);
end;
$$;

-- Console > Morning page (admins). Console 2 calls the core with its lists.
create or replace function public.admin_morning(p_day date default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_day is not null and p_day > core.ist_today() then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return public.report_morning_core(p_day, p_store_id, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Reports > Store scorecard
-- ---------------------------------------------------------------------------------------------
-- Per RATION location (dark stores and godowns) and India week (Monday to Sunday), the last p_weeks
-- whole weeks, oldest first:
--   packing_minutes  the median minutes from placed (10-minute; the 'packing' step for 2-day and B2B,
--                    which are packed for their slot) to packed ('ready'), orders delivered that week
--   on_time_pct      delivered by the promised time (or the slot's end), of those with one
--   fill_pct         order lines packed as ordered (not reduced, removed or replaced), of the lines ordered
--   check_pct        item checks that matched (scans, camera and typed codes), of the checks with an answer
--   wastage_pct      thrown out at the last goods-received cost, as a share of the items sold that week
--   cash_diff        cash riders collected on delivery less the cash handed over at the store, either way
--   busy_pauses      times 10-minute orders paused because the store was busy or had no riders
--                    (dark stores only: godowns take no 10-minute orders)
-- Rows that follow an order pass the lists. Wastage and busy pauses belong to no order: none with
-- p_only. Cash handed over cannot be split by order, so cash differences show only without lists.
create or replace function public.report_store_scorecard_core(p_weeks integer default 8, p_store_id uuid default null,
                                                              p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_weeks integer := greatest(1, least(coalesce(p_weeks, 8), 26));
  v_monday date := (date_trunc('week', core.ist_today()::timestamp))::date;  -- this week's Monday: the last whole week ends the day before
  v_lists boolean := p_exclude is not null or p_only is not null;
begin
  return (
    with wk as (
      select (v_monday - 7 * g)::date as ws, core.ist_day_start((v_monday - 7 * g)::date) as wf, core.ist_day_start((v_monday - 7 * g + 7)::date) as wt
        from generate_series(1, v_weeks) g
    ), st as (
      select s.id, s.name, s.code, s.kind from public.stores s
       where s.kind in ('dark_store', 'godown') and (p_store_id is null or s.id = p_store_id)
    ), d as (
      select o.id, o.store_id, o.channel, o.created_at, o.delivered_at, coalesce(o.promised_at, o.slot_end) as due, wk.ws
        from public.orders o join wk on o.delivered_at >= wk.wf and o.delivered_at < wk.wt
       where o.status = 'delivered' and o.store_id in (select id from st) and public.report_order_passes(o.id, p_exclude, p_only)
    ), pk as (
      select x.store_id, x.ws, percentile_cont(0.5) within group (order by extract(epoch from x.ready_at - x.start_at) / 60) as med
        from (select d.store_id, d.ws,
                     (select min(e.created_at) from public.order_events e where e.order_id = d.id and e.status = 'ready') as ready_at,
                     case when d.channel = 'ten_min' then d.created_at
                          else coalesce((select min(e.created_at) from public.order_events e where e.order_id = d.id and e.status = 'packing'), d.created_at) end as start_at
                from d) x
       where x.ready_at is not null and x.ready_at >= x.start_at
       group by 1, 2
    ), ot as (
      select d.store_id, d.ws, count(*) as orders, count(*) filter (where d.due is not null) as timed,
             count(*) filter (where d.due is not null and d.delivered_at <= d.due) as on_time
        from d group by 1, 2
    ), fl as (
      select d.store_id, d.ws, count(*) filter (where i.substitute_for is null) as lines,
             count(*) filter (where i.substitute_for is null and i.change is null) as as_ordered,
             coalesce(sum(i.line_total), 0) as sales
        from d join public.order_items i on i.order_id = d.id
       group by 1, 2
    ), ck as (
      select l.store_id, wk.ws, count(*) as checks, count(*) filter (where l.outcome = 'matched') as matched
        from public.order_check_log l join wk on l.at >= wk.wf and l.at < wk.wt
       where l.store_id in (select id from st) and l.how in ('scan', 'camera', 'typed') and l.outcome in ('matched', 'wrong_item', 'too_many')
         and public.report_order_passes(l.order_id, p_exclude, p_only)
       group by 1, 2
    ), ws as (
      select t.store_id, wk.ws, sum(t.quantity * coalesce(c.last_unit_cost, 0)) as value
        from public.throw_outs t join wk on t.recorded_at >= wk.wf and t.recorded_at < wk.wt
        left join public.inventory_costs c on c.store_id = t.store_id and c.product_id = t.product_id
       where t.store_id in (select id from st) and p_only is null
       group by 1, 2
    ), cash_in as (
      select o.store_id, wk.ws, sum(p.amount) as amount
        from public.payments p join public.orders o on o.id = p.order_id join wk on p.collected_at >= wk.wf and p.collected_at < wk.wt
       where p.provider = 'cod' and p.collected_via = 'cash' and o.store_id in (select id from st) and not v_lists
       group by 1, 2
    ), cash_out as (
      select h.store_id, wk.ws, sum(h.amount) as amount
        from public.cash_handovers h join wk on h.created_at >= wk.wf and h.created_at < wk.wt
       where h.store_id in (select id from st) and not v_lists
       group by 1, 2
    ), bp as (
      select b.store_id, wk.ws, count(*) as pauses
        from public.store_busy_log b join wk on b.at >= wk.wf and b.at < wk.wt
       where b.store_id in (select id from st) and p_only is null
         and b.to_state in ('paused_busy', 'paused_no_riders') and b.from_state not in ('paused_busy', 'paused_no_riders')
       group by 1, 2
    ), cells as (
      select st.id as store_id, wk.ws, coalesce(ot.orders, 0) as orders,
             round(pk.med::numeric, 1) as packing_minutes,
             case when ot.timed > 0 then round(ot.on_time * 100.0 / ot.timed, 1) end as on_time_pct,
             case when fl.lines > 0 then round(fl.as_ordered * 100.0 / fl.lines, 1) end as fill_pct,
             case when ck.checks > 0 then round(ck.matched * 100.0 / ck.checks, 1) end as check_pct,
             case when p_only is not null then null
                  when coalesce(fl.sales, 0) > 0 then round(coalesce(ws.value, 0) * 100.0 / fl.sales, 2)
                  when coalesce(ws.value, 0) > 0 then null end as wastage_pct,
             coalesce(ws.value, 0) as wastage,
             case when v_lists then null else abs(coalesce(cash_in.amount, 0) - coalesce(cash_out.amount, 0)) end as cash_diff,
             case when p_only is not null or st.kind <> 'dark_store' then null else coalesce(bp.pauses, 0) end as busy_pauses
        from st cross join wk
        left join pk on pk.store_id = st.id and pk.ws = wk.ws
        left join ot on ot.store_id = st.id and ot.ws = wk.ws
        left join fl on fl.store_id = st.id and fl.ws = wk.ws
        left join ck on ck.store_id = st.id and ck.ws = wk.ws
        left join ws on ws.store_id = st.id and ws.ws = wk.ws
        left join cash_in on cash_in.store_id = st.id and cash_in.ws = wk.ws
        left join cash_out on cash_out.store_id = st.id and cash_out.ws = wk.ws
        left join bp on bp.store_id = st.id and bp.ws = wk.ws
    ), last_week as (
      select c.*, m.key, (to_jsonb(c)->>m.key)::numeric as value, core.scorecard_status(m.key, (to_jsonb(c)->>m.key)::numeric) as status
        from cells c cross join (select unnest(array['packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses']) as key) m
       where c.ws = v_monday - 7
    )
    select jsonb_build_object(
      'weeks', (select jsonb_agg(wk.ws order by wk.ws) from wk),
      'to', v_monday - 1,
      'lists', v_lists,
      'targets', core.report_levels()->'scorecard',
      'stores', coalesce((select jsonb_agg(jsonb_build_object(
          'store_id', st.id, 'name', st.name, 'code', st.code, 'kind', st.kind,
          'weeks', (select jsonb_agg(jsonb_build_object('week_start', c.ws, 'orders', c.orders, 'packing_minutes', c.packing_minutes,
                                                        'on_time_pct', c.on_time_pct, 'fill_pct', c.fill_pct, 'check_pct', c.check_pct,
                                                        'wastage_pct', c.wastage_pct, 'wastage', c.wastage, 'cash_diff', c.cash_diff, 'busy_pauses', c.busy_pauses)
                                     order by c.ws) from cells c where c.store_id = st.id),
          'last', (select jsonb_object_agg(l.key, jsonb_build_object('value', l.value, 'status', l.status)) from last_week l where l.store_id = st.id),
          'counts', (select jsonb_build_object('green', count(*) filter (where l.status = 'green'), 'amber', count(*) filter (where l.status = 'amber'),
                                               'red', count(*) filter (where l.status = 'red')) from last_week l where l.store_id = st.id))
          order by st.kind desc, st.name) from st), '[]'::jsonb))
  );
end;
$$;

-- Console > Reports > Store scorecard (admins).
create or replace function public.admin_store_scorecard(p_weeks integer default 8, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_store_scorecard_core(p_weeks, p_store_id, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Reports > What-if: the register, the assumptions and the results
-- ---------------------------------------------------------------------------------------------
-- An AI feature by the company's definition (a forecasting model): it serves estimates and changes
-- nothing. Admins only; it runs on our own server (the Edge Function what-if), no outside provider.
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, notes, mode) values
  ('what_if', 'What-if estimates',
   'Tries a change (delivery values and minimums, extra riders at certain hours, a new store''s area, a price change on a group of items) on a simulation of the test set''s customers and shows the likely results as ranges (orders, average basket, profit, on time). Nothing changes for real customers: "Use this value" sends a tried value to Pricing and margins only after an admin says yes in the confirmation box, through Pricing and margins'' own function, logged under that admin.',
   'Ideas tried before a price review; tried values the owner used; estimates near what real orders later showed.',
   'The owner decides from Reports (Profit by location, the store scorecard) and the price review alone.', 0, '{local}',
   'Runs in RATION''s Edge Function what-if (a documented simulation, service whatif-sim): no outside AI provider, no cost. Reads totals, prices and the assumptions only, no personal data.',
   'admins_only')
on conflict (key) do nothing;

-- The assumptions the simulation starts from: visible and editable on the page, seeded from the test
-- set's patterns (ration-test testset/hyderabad.mjs and the digital twin, ai/twin/world.py) or the
-- owner's judgement, each kept beside its seed ("Back to the test set's patterns"). Every change is in
-- the settings log. Real numbers (cost prices, rider pay, our fees, the bags' cost, market prices,
-- real orders) are not stored here: admin_whatif_inputs reads them live.
create table public.whatif_assumptions (
  key text primary key,
  value jsonb not null,
  seed jsonb not null,
  -- test_set: the test set's patterns; judgement: the owner's judgement (a starting guess);
  -- owner: changed on the page.
  source text not null check (source in ('test_set', 'judgement', 'owner')),
  seed_source text not null check (seed_source in ('test_set', 'judgement')),
  sort integer not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.whatif_assumptions (key, value, seed, source, seed_source, sort) values
  -- Households that order in a store's area (a starting guess; Test Set 1 has 60,000 customers over 14
  -- dark stores, far from all of them ordering every week); a godown's 2-day area covers several.
  ('customers_per_area', '{"dark_store": 1000, "godown": 5000, "stores": {}}', '{"dark_store": 1000, "godown": 5000, "stores": {}}', 'judgement', 'judgement', 10),
  -- 10-minute orders a household places a week: the personas' orders a month weighted by their share (3.09) over 4.345 weeks.
  ('ten_min_per_week', '0.71', '0.71', 'test_set', 'test_set', 20),
  -- 2-day orders a household places a month: monthly families (12 %, 1.6 a month), 35 % of them on 2-day.
  ('two_day_per_month', '0.07', '0.07', 'test_set', 'test_set', 30),
  -- Half the 10-minute baskets between these (paise): about 5 items an order at the catalogue's prices.
  ('basket_ten_min', '{"low": 22000, "high": 61000}', '{"low": 22000, "high": 61000}', 'test_set', 'test_set', 40),
  ('basket_two_day', '{"low": 80000, "high": 200000}', '{"low": 80000, "high": 200000}', 'judgement', 'judgement', 50),
  -- % fewer orders for each ₹10 more a customer pays in delivery and small cart fees.
  ('fee_sensitivity', '3', '3', 'judgement', 'judgement', 60),
  -- Of the baskets this close below the free-delivery limit (paise), the share that adds items to reach it.
  ('free_delivery_pull', '{"share": 40, "within": 10000}', '{"share": 40, "within": 10000}', 'judgement', 'judgement', 70),
  -- Of the baskets below the minimum order, the share that adds items (the rest do not order).
  ('minimum_top_up', '60', '60', 'judgement', 'judgement', 80),
  -- Of the baskets below the small cart limit, the share that adds items to avoid the fee.
  ('small_cart_top_up', '30', '30', 'judgement', 'judgement', 90),
  -- A group of items 1 % dearer sells this many % fewer (the twin's usual price sensitivity).
  ('item_price_sensitivity', '0.8', '0.8', 'test_set', 'test_set', 100),
  -- A group's share of a basket when there are no real sales to read it from (%).
  ('group_share', '10', '10', 'judgement', 'judgement', 110),
  -- Riders on shift at a dark store in each open hour (Test Set 1: 220 riders over 14 dark stores,
  -- about a third on shift at a time), and deliveries one rider makes in an hour (the digital twin).
  ('riders_per_hour', '6', '6', 'test_set', 'test_set', 120),
  ('rider_deliveries_per_hour', '2.5', '2.5', 'test_set', 'test_set', 130),
  -- On time while riders have room (%), and % fewer orders for each point of on time lost (Test Set
  -- 1: a quarter of customers leave after their second late delivery).
  ('on_time_base', '95', '95', 'judgement', 'judgement', 140),
  ('late_loss', '0.5', '0.5', 'judgement', 'judgement', 150),
  -- Kilometres from the store to the door, on average (the twin: 0.4 to 2.4 km).
  ('distance_km', '1.4', '1.4', 'test_set', 'test_set', 160),
  -- What an extra rider on shift costs an hour beyond the pay per drop (paise).
  ('extra_rider_hour_cost', '10000', '10000', 'judgement', 'judgement', 170),
  -- % of orders that take carry bags (ticked by default).
  ('bag_share', '85', '85', 'judgement', 'judgement', 180),
  -- A new store's own costs a week: rent, staff, power (paise).
  ('store_week_cost', '5000000', '5000000', 'judgement', 'judgement', 190),
  -- Item margin (% of sales) while real cost prices are too few: the test set's margins by department.
  ('item_margin_pct', '15', '15', 'test_set', 'test_set', 200),
  -- When customers order: % of a day's 10-minute orders in each hour (0 to 23, India time), the personas' hours.
  ('order_hours', '[1.0, 0.7, 0.3, 0, 0, 0.6, 3.1, 6.2, 7.0, 5.6, 4.4, 4.0, 4.4, 3.1, 3.0, 3.4, 4.6, 7.0, 9.0, 9.8, 8.9, 6.7, 4.5, 2.7]',
   '[1.0, 0.7, 0.3, 0, 0, 0.6, 3.1, 6.2, 7.0, 5.6, 4.4, 4.0, 4.4, 3.1, 3.0, 3.4, 4.6, 7.0, 9.0, 9.8, 8.9, 6.7, 4.5, 2.7]', 'test_set', 'test_set', 210)
on conflict (key) do nothing;
alter table public.whatif_assumptions enable row level security;  -- no policies: the functions below
revoke all on table public.whatif_assumptions from public, anon, authenticated;
grant select on table public.whatif_assumptions to service_role;
create trigger log_setting_change after update on public.whatif_assumptions
  for each row execute function core.log_setting_change('what_if_assumptions', 'key');

-- The results of each try: what was changed, what the model read, the ranges, and whether an admin
-- saved it to compare or used it in Pricing and margins. With the run's row in ai_recommendations
-- (what was suggested, which service and version, its status, who decided and when).
create table public.whatif_runs (
  id uuid primary key default gen_random_uuid(),
  recommendation_id uuid not null references public.ai_recommendations (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 200),
  change jsonb not null,
  inputs jsonb not null,
  results jsonb not null,
  weeks integer not null check (weeks between 10 and 2000),
  -- Any assumption in it ("Based on assumptions; not yet on real orders").
  on_assumptions boolean not null,
  service text not null default 'whatif-sim',
  version text not null,
  saved boolean not null default false,
  saved_at timestamptz,
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index whatif_runs_saved_idx on public.whatif_runs (saved, created_at desc);
alter table public.whatif_runs enable row level security;  -- no policies: the functions below
revoke all on table public.whatif_runs from public, anon, authenticated;
grant select on table public.whatif_runs to service_role;

-- Everything the page and the simulation read: the assumptions, the real numbers and the stores
-- with their fees (overrides included). Totals and prices only: no customer's details.
create or replace function public.admin_whatif_inputs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_28 timestamptz := core.ist_day_start(core.ist_today() - 28);
  v_90 timestamptz := core.ist_day_start(core.ist_today() - 90);
  v_today timestamptz := core.ist_day_start(core.ist_today());
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'open', public.ai_feature_open('what_if'),
    'assumptions', (select jsonb_agg(jsonb_build_object('key', a.key, 'value', a.value, 'seed', a.seed, 'source', a.source, 'seed_source', a.seed_source,
                                                        'updated_at', a.updated_at,
                                                        'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = a.updated_by))
                                     order by a.sort) from public.whatif_assumptions a),
    'real', jsonb_build_object(
      'rider_pay', (select jsonb_build_object('per_drop', r.own_per_drop, 'per_km', r.own_per_km, 'minimum', r.own_minimum,
                                              'company_per_drop', r.company_per_drop, 'company_per_km', r.company_per_km)
                      from public.rider_pay_rates r where r.id),
      'bag_fee', core.pricing_value('shared.bag_fee', null),
      'bag_cost', core.pricing_value('shared.bag_cost', null),
      'fees', jsonb_build_object(
        'ten_min', jsonb_build_object('min_order', core.pricing_value('ten_min.min_order', null), 'small_cart_fee', core.pricing_value('ten_min.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('ten_min.small_cart_below', null), 'delivery_fee', core.pricing_value('ten_min.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('ten_min.free_delivery_from', null)),
        'two_day', jsonb_build_object('min_order', core.pricing_value('two_day.min_order', null), 'small_cart_fee', core.pricing_value('two_day.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('two_day.small_cart_below', null), 'delivery_fee', core.pricing_value('two_day.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('two_day.free_delivery_from', null))),
      -- Cost prices: items with a goods-received cost, and the margin on what sold in the last 28 days where the cost was known.
      'cost_items', (select count(distinct c.product_id) from public.inventory_costs c),
      'costed_lines', (select count(*) from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                        where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
      'margin_pct', (select case when sum(i.line_total) > 0 then round((sum(i.line_total) - sum(c.unit_cost * i.quantity)) * 100.0 / sum(i.line_total), 1) end
                       from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                      where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today and c.unit_cost is not null),
      'market_prices', (select count(distinct m.commodity) from public.market_prices m where m.price_date >= core.ist_today() - 30),
      'market_prices_on', (select max(m.price_date) from public.market_prices m)),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
        'section', case s.kind when 'dark_store' then 'ten_min' else 'two_day' end,
        'fees', jsonb_build_object(
          'min_order', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.min_order', s.id),
          'small_cart_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_fee', s.id),
          'small_cart_below', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_below', s.id),
          'delivery_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.delivery_fee', s.id),
          'free_delivery_from', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.free_delivery_from', s.id)),
        -- Real orders, the last 28 days (they replace the assumptions after launch).
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.kind desc, s.name)
      from public.stores s where s.kind in ('dark_store', 'godown')), '[]'::jsonb),
    -- Groups of items for a price change: the top two levels of the catalogue with their share of item
    -- sales in the last 90 days (null: nothing sold, the assumption group_share is used).
    'categories', coalesce((
      with sold as (
        select p.category_id, sum(i.line_total) as v
          from public.orders o join public.order_items i on i.order_id = o.id join public.products p on p.id = i.product_id
         where o.status = 'delivered' and o.delivered_at >= v_90 and o.delivered_at < v_today
         group by 1
      ), tot as (select sum(v) as t from sold)
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'parent_name', pc.name,
                                          'share', case when (select t from tot) > 0
                                                        then round(coalesce((select sum(sold.v) from sold join public.categories c2 on c2.id = sold.category_id
                                                                              where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select t from tot), 1) end)
                       order by coalesce(pc.sort_order, c.sort_order), pc.name nulls first, c.sort_order, c.name)
        from public.categories c left join public.categories pc on pc.id = c.parent_id
       where c.is_active and c.owner_store_id is null and (c.parent_id is null or pc.parent_id is null)), '[]'::jsonb));
end;
$$;

-- Save edited assumptions ({key: value}); each must keep its kind of value (a number, or the same
-- fields with numbers). Logged under the admin; the source becomes the owner.
create or replace function public.admin_whatif_set_assumptions(p_values jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
  a public.whatif_assumptions%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    select * into a from public.whatif_assumptions where key = k;
    if not found then
      raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
    end if;
    if jsonb_typeof(v) <> jsonb_typeof(a.seed)
       or (jsonb_typeof(v) = 'number' and (v::numeric < 0 or v::numeric > 100000000))
       or (jsonb_typeof(v) = 'array' and (jsonb_array_length(v) <> jsonb_array_length(a.seed)
                                         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'number' or e::numeric < 0)))
       or (jsonb_typeof(v) = 'object' and k <> 'customers_per_area'
           and ((select array_agg(x order by x) from jsonb_object_keys(v) x) is distinct from (select array_agg(x order by x) from jsonb_object_keys(a.seed) x)
                or exists (select 1 from jsonb_each(v) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k = 'customers_per_area' and (jsonb_typeof(v->'dark_store') <> 'number' or jsonb_typeof(v->'godown') <> 'number'
                                         or jsonb_typeof(coalesce(v->'stores', '{}')) <> 'object'
                                         or exists (select 1 from jsonb_each(coalesce(v->'stores', '{}')) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k in ('fee_sensitivity', 'minimum_top_up', 'small_cart_top_up', 'group_share', 'on_time_base', 'bag_share', 'item_margin_pct', 'late_loss')
           and v::numeric > 100)
       or (k in ('free_delivery_pull') and (v->>'share')::numeric > 100)
       or (k = 'basket_ten_min' or k = 'basket_two_day') and ((v->>'low')::numeric <= 0 or (v->>'high')::numeric <= (v->>'low')::numeric) then
      raise exception 'BAD_VALUE:%', k using errcode = 'P0001';
    end if;
    update public.whatif_assumptions set value = v, source = 'owner', updated_by = auth.uid(), updated_at = now()
     where key = k and value is distinct from v;
  end loop;
  return public.admin_whatif_inputs();
end;
$$;

-- "Back to the test set's patterns": every assumption to its seed (logged).
create or replace function public.admin_whatif_reset_assumptions()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.whatif_assumptions set value = seed, source = seed_source, updated_by = auth.uid(), updated_at = now()
   where value is distinct from seed or source <> seed_source;
  return public.admin_whatif_inputs();
end;
$$;

create or replace function core.whatif_run_json(r public.whatif_runs)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'recommendation_id', r.recommendation_id, 'label', r.label, 'change', r.change, 'results', r.results,
                            'inputs', r.inputs, 'weeks', r.weeks, 'on_assumptions', r.on_assumptions, 'service', r.service, 'version', r.version,
                            'saved', r.saved, 'saved_at', r.saved_at, 'used_at', r.used_at,
                            'used_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = r.used_by),
                            'created_at', r.created_at, 'created_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = r.created_by));
$$;

-- The Edge Function what-if records a run. It holds no service key: it calls with the asking admin's
-- login and the header that runs the request as the database role ai_service (0040), which may run
-- only this and admin_whatif_inputs. The run goes to the recommendations record (ai_recommendations:
-- what was tried, the ranges, service and version, pending until an admin uses it) and whatif_runs.
create or replace function public.whatif_record_run(p_label text, p_change jsonb, p_inputs jsonb, p_results jsonb,
                                                    p_weeks integer, p_on_assumptions boolean, p_version text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_rec uuid;
  r public.whatif_runs%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.ai_feature_open('what_if') then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  if p_label is null or char_length(trim(p_label)) = 0 or jsonb_typeof(p_change) <> 'object' or jsonb_typeof(p_results) <> 'object'
     or p_weeks is null or p_weeks not between 10 and 2000 or coalesce(p_version, '') = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status, provider)
  values ('what_if', 'what_if_change', p_change->>'type', auth.uid(), p_change, p_results, 'whatif-sim', p_version, 'pending', 'local')
  returning id into v_rec;
  insert into public.whatif_runs (recommendation_id, label, change, inputs, results, weeks, on_assumptions, version, created_by)
  values (v_rec, left(trim(p_label), 200), p_change, coalesce(p_inputs, '{}'), p_results, p_weeks, coalesce(p_on_assumptions, true), p_version, auth.uid())
  returning * into r;
  return core.whatif_run_json(r);
end;
$$;

-- Saved ideas (newest first), to compare side by side.
create or replace function public.admin_whatif_runs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(core.whatif_run_json(r) order by r.saved_at desc nulls last, r.created_at desc)
                     from public.whatif_runs r where r.saved), '[]'::jsonb);
end;
$$;

-- "Save this result".
create or replace function public.admin_whatif_save_run(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.whatif_runs%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.whatif_runs set saved = true, saved_at = coalesce(saved_at, now()) where id = p_id returning * into r;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return core.whatif_run_json(r);
end;
$$;

-- "Delete" on saved ideas: they leave the list (the recommendations record keeps what was tried).
create or replace function public.admin_whatif_delete_runs(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.whatif_runs set saved = false where id = any (coalesce(p_ids, '{}')) and saved;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- After "Use this value" went through Pricing and margins (admin_set_pricing_value with source
-- what_if, as the admin): the run is marked used and its recommendation accepted, under the admin.
create or replace function public.admin_whatif_mark_used(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.whatif_runs%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into r from public.whatif_runs where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.change->>'type' <> 'fees' then
    raise exception 'NOT_A_PRICE' using errcode = 'P0001';
  end if;
  update public.whatif_runs set used_by = auth.uid(), used_at = now() where id = p_id returning * into r;
  update public.ai_recommendations set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
         decision_note = 'Used in Pricing and margins'
   where id = r.recommendation_id and status = 'pending';
  return core.whatif_run_json(r);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. How the figures are worked out
-- ---------------------------------------------------------------------------------------------
insert into public.metric_definitions (key, name, definition) values
  ('morning_orders', 'Orders (morning page)', 'Orders delivered on the day (India time, midnight to midnight), against the same weekday a week before.'),
  ('morning_sales', 'Sales (morning page)', 'What the day''s delivered orders came to: items and fees, less discounts; tips go to the rider and are left out.'),
  ('morning_on_time', 'On-time deliveries', 'Delivered orders delivered by the promised time (10-minute) or by the end of their slot (2-day), of those with one.'),
  ('morning_problems', 'Problems', 'Missing-item claims filed that day, other refunds support gave that day, and failed deliveries that day.'),
  ('morning_customers', 'New and returning customers', 'Customers with a delivered order that day: new when it was their first delivered order, returning otherwise.'),
  ('morning_avg_basket', 'Average basket', 'Sales divided by orders.'),
  ('morning_wastage', 'Wastage', 'Stock thrown out that day (Inventory > Throw out), at the last goods-received cost.'),
  ('scorecard_packing', 'Packing time', 'Median minutes from placed (10-minute) or the start of packing (2-day and B2B) to packed, for the orders delivered that week.'),
  ('scorecard_fill', 'Fill rate', 'Order lines packed as ordered (not reduced, removed or replaced), of the lines ordered, for the orders delivered that week.'),
  ('scorecard_checks', 'Item-check accuracy', 'Item checks (scan, camera or typed code) that matched the line, of the checks with an answer that week.'),
  ('scorecard_wastage', 'Wastage (scorecard)', 'Stock thrown out that week at the last goods-received cost, as a share of the items sold that week.'),
  ('scorecard_cash', 'Cash differences', 'Cash riders collected on delivery that week less the cash handed over at the store that week, either way.'),
  ('scorecard_busy', 'Busy pauses', 'Times 10-minute orders paused that week because the store was busy or had no riders (the busy log).')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (as in 0062: nothing without a login; cores only for the database owner)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.morning_below(text), core.scorecard_lower_better(text), core.scorecard_status(text, numeric),
  core.report_levels(), core.morning_stores(date, uuid, uuid[], uuid[]), core.morning_customers(date, uuid, uuid[], uuid[]),
  core.jsum(jsonb, text), core.whatif_run_json(public.whatif_runs)
  from public, anon, authenticated, service_role;
revoke execute on function public.report_morning_core(date, uuid, uuid[], uuid[]), public.report_store_scorecard_core(integer, uuid, uuid[], uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_report_levels(), public.admin_set_morning_level(text, numeric), public.admin_set_scorecard_target(text, numeric, numeric),
  public.admin_morning(date, uuid), public.admin_store_scorecard(integer, uuid),
  public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb), public.admin_whatif_reset_assumptions(),
  public.admin_whatif_runs(), public.admin_whatif_save_run(uuid), public.admin_whatif_delete_runs(uuid[]), public.admin_whatif_mark_used(uuid)
  from public, anon;
grant execute on function public.admin_report_levels(), public.admin_set_morning_level(text, numeric), public.admin_set_scorecard_target(text, numeric, numeric),
  public.admin_morning(date, uuid), public.admin_store_scorecard(integer, uuid),
  public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb), public.admin_whatif_reset_assumptions(),
  public.admin_whatif_runs(), public.admin_whatif_save_run(uuid), public.admin_whatif_delete_runs(uuid[]), public.admin_whatif_mark_used(uuid)
  to authenticated, service_role;
-- The What-if service (role ai_service, 0040): it reads its inputs and writes its runs, nothing else.
revoke execute on function public.whatif_record_run(text, jsonb, jsonb, jsonb, integer, boolean, text) from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'grant execute on function public.whatif_record_run(text, jsonb, jsonb, jsonb, integer, boolean, text) to ai_service';
    execute 'grant execute on function public.admin_whatif_inputs() to ai_service';
    execute 'revoke execute on function public.report_morning_core(date, uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_store_scorecard_core(integer, uuid, uuid[], uuid[]) from ai_service';
  end if;
end $$;
