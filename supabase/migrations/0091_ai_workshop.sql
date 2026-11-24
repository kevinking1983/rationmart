-- 0091: the AI programme's foundation (batch A, ai/README.md), under the company rule (CLAUDE.md):
-- AI recommends and serves; nothing here lets a model write to the business.
--
-- * The analytics store's source: schema `analytics`, one view per table the models learn from, with
--   the live tables' columns minus personal data (no names, phone numbers, e-mails, addresses, notes
--   people typed, or the text sent to AI models; an order keeps only its PIN code). The PC's nightly
--   snapshot (ai/analytics/snapshot.py) copies them into Parquet files; the models, backtests and the
--   digital twin all read the same shapes.
-- * Role ration_analytics: reads the analytics views and nothing else. Read-only by default, short
--   statement and idle limits, at most two connections, small work memory, so a snapshot cannot slow
--   the live database or change it. It is created without login: the owner switches login on once
--   with a password (ai/README.md, "One-time steps"), only where the snapshot runs.
-- * analytics.active_queries(): how many other queries are running, so the snapshot waits while the
--   database is busy (it also runs only off-peak, from the PC's settings).
-- * admin_ai_scorecard(p_days): the service scorecard per AI feature (suggestions, task completion,
--   decided, acceptance, accepted as is, the model's time, a person's time to decide, complaints),
--   the same definitions as ai/service/scorecard.py. Admins only; information.
--
-- New: schema analytics and its views, role ration_analytics, analytics.active_queries,
-- public.admin_ai_scorecard. No existing function, table or trigger is replaced or altered.

create schema if not exists analytics;
revoke all on schema analytics from public;
comment on schema analytics is 'Read-only views for the AI analytics store: the live tables without personal data (0091)';

-- ---------------------------------------------------------------------------------------------
-- 1. The views (each column listed: a new column in a live table never leaks in by itself)
-- ---------------------------------------------------------------------------------------------
create or replace view analytics.stores as
  select id, code, name, kind, is_open, promised_minutes, promise_from_minutes, price_area, delivery_mode, order_mode, lat, lng, created_at
    from public.stores;

create or replace view analytics.categories as
  select id, parent_id, name, slug, code, sort_order, is_active, owner_store_id from public.categories;

-- department: the top-level category's slug (the twin's departments).
create or replace view analytics.products as
  select p.id, p.item_code, p.slug, p.name, p.category_id, c.slug as category_slug,
         coalesce(top.slug, c.slug) as department, p.brand_id, p.group_id, p.unit_label, p.size_amount, p.size_unit, p.is_basin,
         p.mrp, p.price, p.tax_rate, p.is_veg, p.is_active, p.orderable, p.owner_store_id, p.created_at, p.updated_at
    from public.products p
    left join public.categories c on c.id = p.category_id
    left join public.categories top on top.id = c.parent_id;

create or replace view analytics.inventory as
  select store_id, product_id, quantity, reserved, price_override, listed, waiting_for_stock, updated_at from public.inventory;

-- Customers: who and since when, nothing else.
create or replace view analytics.customers as
  select p.id, p.created_at, exists (select 1 from public.business_profiles b where b.user_id = p.id) as is_business
    from public.profiles p where p.role = 'customer';

create or replace view analytics.staff as
  select p.id, p.role::text as role, null::uuid as store_id, p.created_at from public.profiles p where p.role <> 'customer'
  union all
  select m.user_id, 'store_' || m.role, m.store_id, m.created_at from public.store_members m;

create or replace view analytics.orders as
  select o.id, o.order_number, o.user_id, o.store_id, o.status::text as status, o.payment_method::text as payment_method,
         o.subtotal, o.discount, o.delivery_fee, o.handling_fee, o.tip, o.total, o.coupon_code, o.promised_at, o.delivered_at,
         o.cancelled_at, o.cancel_reason, o.rider_id, o.created_at, o.updated_at, o.channel, o.slot_start, o.slot_end,
         o.address_snapshot ->> 'pincode' as pincode, o.business_snapshot is not null as is_b2b
    from public.orders o;

create or replace view analytics.order_items as
  select i.id, i.order_id, i.product_id, i.quantity, i.unit_price, i.mrp, i.line_total, i.gst_rate, i.original_quantity, i.change,
         i.substitute_for, i.basin_amount, i.basin_unit, o.created_at as order_created_at, o.updated_at as order_updated_at
    from public.order_items i join public.orders o on o.id = i.order_id;

create or replace view analytics.order_events as
  select id, order_id, status::text as status, actor_id, created_at from public.order_events;

create or replace view analytics.payments as
  select id, order_id, provider, method::text as method, amount, status::text as status, collected_via, created_at, updated_at from public.payments;

create or replace view analytics.refunds as
  select id, payment_id, amount, reason, status, created_at, updated_at, processed_at from public.refunds;

create or replace view analytics.stock_movements as
  select id, store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, actor_id, created_at, size_product_id, size_quantity
    from public.stock_movements;

create or replace view analytics.stock_outages as
  select id, store_id, product_id, started_at, ended_at from public.stock_outages;

create or replace view analytics.stock_batches as
  select id, store_id, product_id, expiry_date, received_at, unit_cost, quantity_received, quantity_left, status, held, created_at
    from public.stock_batches;

create or replace view analytics.suppliers as
  select id, name, lead_time_days, payment_terms_days, min_order_value, is_active, created_at, updated_at from public.suppliers;

create or replace view analytics.supplier_products as
  select supplier_id, product_id, case_size, min_order_qty, last_price, price_updated_at, is_preferred from public.supplier_products;

create or replace view analytics.supplier_price_history as
  select id, supplier_id, product_id, unit_price, previous_price, purchase_order_id, recorded_at from public.supplier_price_history;

create or replace view analytics.purchase_orders as
  select id, po_number, supplier_id, store_id, status, expected_at, created_by, created_at, sent_at, closed_at, updated_at from public.purchase_orders;

create or replace view analytics.purchase_order_lines as
  select l.id, l.purchase_order_id, l.product_id, l.quantity_ordered, l.unit_price, l.quantity_received, l.quantity_rejected, po.updated_at as po_updated_at
    from public.purchase_order_lines l join public.purchase_orders po on po.id = l.purchase_order_id;

create or replace view analytics.purchase_receipts as
  select id, purchase_order_id, received_at, received_by, days_late from public.purchase_receipts;

-- What people did in the apps (no free payload); the search words stay (search and demand need them).
create or replace view analytics.analytics_events as
  select id, created_at, user_id, session_id, app, event, section, store_id, product_id, query, results, available, quantity
    from public.analytics_events;

create or replace view analytics.support_tickets as
  select id, ticket_number, order_id, user_id, store_id, kind, category, status, priority, source, assignee_id,
         created_at, first_response_due, first_response_at, resolved_at, rating, updated_at
    from public.support_tickets;

create or replace view analytics.order_ratings as
  select order_id, user_id, rating, created_at, updated_at from public.order_ratings;

create or replace view analytics.failed_deliveries as
  select order_id, store_id, rider_id, reason, goods, order_total, failed_at from public.failed_deliveries;

create or replace view analytics.ai_features as
  select key, name, mode, route, local_model, monthly_budget_usd, daily_allowance, keep_for_training, updated_at from public.ai_features;

-- The AI's suggestions and people's decisions (outcome tracking, the scorecard). Not the request the
-- model saw, not the note a person wrote (has_note says there was one), not error texts.
create or replace view analytics.ai_recommendations as
  select id, feature, subject_type, subject_id, requested_by, output, model, service_version, provider, status, latency_ms,
         input_tokens, output_tokens, cost_usd, decided_by, decided_at, decision_note is not null as has_note, applied, applied_at, created_at,
         greatest(created_at, decided_at, applied_at) as changed_at
    from public.ai_recommendations;

create or replace view analytics.demand_forecasts as
  select store_id, product_id, made_at, as_of, method, level, dow_index, next_7, next_14, history_days, observed_days, censored_days,
         mape, wape, bias, error_sd, accuracy_days
    from public.demand_forecasts;

create or replace view analytics.demand_forecast_days as
  select store_id, product_id, day, units, made_at, made_as_of from public.demand_forecast_days;

create or replace view analytics.delivery_time_estimates as
  select store_id, hour, minutes, minutes_p80, orders, basis, made_at from public.delivery_time_estimates;

-- The views read the tables as their owner; nobody but the analytics role (and the owner) reads them.
revoke all on all tables in schema analytics from public, anon, authenticated, service_role;

-- How many other queries are running now (the snapshot waits while the database is busy). Null when
-- the database does not let its owner see that.
create or replace function analytics.active_queries()
returns integer language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  return (select count(*)::int from pg_stat_activity
           where state = 'active' and pid <> pg_backend_pid() and backend_type = 'client backend' and datname = current_database());
exception when others then
  return null;
end;
$$;
revoke all on function analytics.active_queries() from public;

-- ---------------------------------------------------------------------------------------------
-- 2. The read-only role for the snapshot
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ration_analytics') then
    create role ration_analytics nologin noinherit connection limit 2;
  end if;
end $$;
alter role ration_analytics set default_transaction_read_only = on;
alter role ration_analytics set statement_timeout = '10min';
alter role ration_analytics set lock_timeout = '5s';
alter role ration_analytics set idle_in_transaction_session_timeout = '2min';
alter role ration_analytics set work_mem = '16MB';
grant usage on schema analytics to ration_analytics;
grant select on all tables in schema analytics to ration_analytics;
grant execute on function analytics.active_queries() to ration_analytics;

-- ---------------------------------------------------------------------------------------------
-- 3. The service scorecard (admins; the same definitions as ai/service/scorecard.py)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_ai_scorecard(p_days integer default 30)
returns table (feature text, name text, suggestions bigint, task_completion numeric, decided numeric, acceptance numeric, accepted_unchanged numeric,
               ai_ms_median numeric, decide_min_median numeric, complaints_per_100 numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    with r as (
      select x.*, x.status in ('accepted', 'edited', 'rejected') as is_decided
        from public.ai_recommendations x
       where x.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
    )
    select r.feature, coalesce(max(f.name), r.feature), count(*),
           round(count(*) filter (where r.status <> 'failed')::numeric / count(*), 4),
           round(count(*) filter (where r.is_decided)::numeric / count(*), 4),
           round(count(*) filter (where r.status in ('accepted', 'edited'))::numeric / nullif(count(*) filter (where r.is_decided), 0), 4),
           round(count(*) filter (where r.status = 'accepted')::numeric / nullif(count(*) filter (where r.is_decided), 0), 4),
           (percentile_cont(0.5) within group (order by r.latency_ms))::numeric,
           round((percentile_cont(0.5) within group (order by extract(epoch from r.decided_at - r.created_at) / 60) filter (where r.is_decided))::numeric, 2),
           round(100.0 * count(*) filter (where r.status = 'rejected' and r.decision_note is not null) / count(*), 2)
      from r left join public.ai_features f on f.key = r.feature
     group by r.feature
     order by count(*) desc, r.feature;
end;
$$;
revoke all on function public.admin_ai_scorecard(integer) from public, anon;
grant execute on function public.admin_ai_scorecard(integer) to authenticated;
