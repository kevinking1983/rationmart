-- 0080: usage analytics (point 44). Plain reports from our own usage events, no outside tool and
-- no AI: the data stays in RATION's database.
--
-- * Events: the apps now also record opening the app or site (app_open), pressing Place order
--   (checkout_started) and an order placed (order_placed, with its order id). A failed checkout is
--   the existing checkout_error; a payment that failed has the code PAYMENT_FAILED.
--   log_events keeps an order_placed event only for the caller's own order.
-- * Reports > Usage (admin_usage_report): the funnel (opened > viewed or searched > added to cart >
--   checkout started > ordered) with where visits drop off, failed checkouts, carts left, by channel
--   and by day; and returning customers by week (of the customers who first ordered in week W, how
--   many ordered again in W+1, W+2, ...). Filters: dates, location, channel (app, website, B2B).
--   Counted by visit (session) and person (user id or session); no phone, name or address.
-- * report_usage_core takes the order lists of 0049 (p_exclude, p_only), so Console 2 serves it
--   with its own and pushed orders left out (real numbers).

-- ---------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------
alter table public.analytics_events drop constraint analytics_events_event_check;
alter table public.analytics_events add constraint analytics_events_event_check
  check (event in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                   'checkout_error', 'order_placed'));
-- The report groups by visit; returning customers find an order's app through its order_placed event.
create index analytics_events_session_idx on public.analytics_events (session_id, created_at);
create index analytics_events_order_idx on public.analytics_events ((payload->>'order_id')) where event = 'order_placed';

-- As 0035, with the new events. An order_placed event is kept only when its order is the signed-in
-- caller's own, so nobody can count orders they did not place.
create or replace function public.log_events(p_session text, p_app text, p_events jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if p_session is null or length(p_session) not between 8 and 64 or p_app not in ('app', 'web')
     or p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  insert into public.analytics_events (user_id, session_id, app, event, section, store_id, product_id, query, results, available, quantity, payload)
  select auth.uid(), p_session, p_app, e->>'event',
         case when e->>'section' in ('ten_min', 'two_day', 'b2b') then e->>'section' end,
         case when e->>'store_id' ~* '^[0-9a-f-]{36}$' then (e->>'store_id')::uuid end,
         case when e->>'product_id' ~* '^[0-9a-f-]{36}$' then (e->>'product_id')::uuid end,
         left(nullif(trim(lower(e->>'query')), ''), 120),
         case when e->>'results' ~ '^\d{1,6}$' then (e->>'results')::int end,
         case when e->>'available' ~ '^-?\d{1,7}$' then (e->>'available')::int end,
         case when e->>'quantity' ~ '^\d{1,4}$' then (e->>'quantity')::int end,
         case when jsonb_typeof(e->'payload') = 'object' and length((e->'payload')::text) <= 4000 then e->'payload' end
    from (select value as e from jsonb_array_elements(p_events) limit 50) x
   where e->>'event' in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                         'checkout_error', 'order_placed')
     and (e->>'event' <> 'order_placed'
          or (auth.uid() is not null and e->'payload'->>'order_id' ~* '^[0-9a-f-]{36}$'
              and exists (select 1 from public.orders o where o.id = (e->'payload'->>'order_id')::uuid and o.user_id = auth.uid())));
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.log_events(text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The report
-- ---------------------------------------------------------------------------
-- A visit is one app or browser session. Its channel is B2B when it touched the B2B section, else
-- the app or the website; its location is the first one its events name (a visit that never chose
-- one counts only under all locations). Each visit counts at the furthest step it reached, and at
-- every step before it (someone reordering from a past order skips the search, but still came
-- through). Steps: 1 opened (any event), 2 viewed or searched, 3 added to cart (or had a cart: cart
-- opened, item removed), 4 checkout started (Place order pressed, or a checkout that failed),
-- 5 ordered. With the order lists, a visit follows its orders: left out when one of its orders is
-- left out, and with p_only only visits with an order in the list count (visits with no order are
-- about no order).
--
-- Returning customers come from the orders themselves (not cancelled, not awaiting payment): a
-- customer's cohort is the India-time week (Monday) of their first order within the filters; the
-- cohorts shown start within the dates; for each of the next 8 weeks that has begun, how many of
-- them ordered again that week. An order's channel is B2B for the B2B section, else the app or the
-- website its order_placed event came from (orders without one, e.g. before this was recorded or
-- created by staff, count only under all channels).
create or replace function public.report_usage_core(p_from date, p_to date, p_store_id uuid default null, p_channel text default null,
                                                    p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_channel text := nullif(trim(coalesce(p_channel, '')), '');
  v_this_week date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date;
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 or (v_channel is not null and v_channel not in ('app', 'web', 'b2b')) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_from := p_from::timestamp at time zone 'Asia/Kolkata';
  v_to := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
  return (
    with ev as (
      select e.session_id, e.app, e.event, e.section, e.store_id, e.user_id, e.created_at, e.payload
        from public.analytics_events e
       where e.created_at >= v_from and e.created_at < v_to
    ),
    visits as (
      select ev.session_id,
             min(ev.app) as app,
             bool_or(ev.section = 'b2b') as b2b,
             (array_agg(ev.store_id order by ev.created_at) filter (where ev.store_id is not null))[1] as store_id,
             min(ev.created_at) as started_at,
             max(ev.user_id::text) as user_key,
             max(case ev.event when 'order_placed' then 5 when 'checkout_started' then 4 when 'checkout_error' then 4
                               when 'add_to_cart' then 3 when 'remove_from_cart' then 3 when 'checkout_view' then 3
                               when 'search' then 2 when 'product_view' then 2 else 1 end) as reached,
             count(*) filter (where ev.event = 'checkout_error') as failures,
             count(*) filter (where ev.event = 'checkout_error' and coalesce(ev.payload->>'code', ev.payload->>'error') = 'PAYMENT_FAILED') as payment_failures,
             array_agg(distinct (ev.payload->>'order_id')::uuid)
               filter (where ev.event = 'order_placed' and ev.payload->>'order_id' ~* '^[0-9a-f-]{36}$') as orders
        from ev group by ev.session_id
    ),
    v as (
      select x.*, case when x.b2b then 'b2b' else x.app end as channel, coalesce(x.user_key, x.session_id) as who
        from visits x
       where (p_store_id is null or x.store_id = p_store_id)
         and (v_channel is null or (case when x.b2b then 'b2b' else x.app end) = v_channel)
         and (p_exclude is null or x.orders is null or not (x.orders && p_exclude))
         and (p_only is null or coalesce(x.orders && p_only, false))
    ),
    steps as (
      select s.n, s.key, s.label,
             (select count(*) from v where v.reached >= s.n) as visits,
             (select count(distinct v.who) from v where v.reached >= s.n) as people
        from (values (1, 'opened', 'Opened the app or site'), (2, 'viewed', 'Viewed or searched'), (3, 'cart', 'Added to cart'),
                     (4, 'checkout', 'Started checkout'), (5, 'ordered', 'Ordered')) as s(n, key, label)
    ),
    codes as (
      select coalesce(ev.payload->>'code', ev.payload->>'error', 'unknown') as code, count(*) as times
        from ev join v on v.session_id = ev.session_id
       where ev.event = 'checkout_error'
       group by 1 order by 2 desc, 1 limit 20
    ),
    -- Orders for returning customers.
    o as (
      select o.id, o.user_id, (o.created_at at time zone 'Asia/Kolkata') as local_at,
             date_trunc('week', o.created_at at time zone 'Asia/Kolkata')::date as week,
             case when o.channel = 'b2b' then 'b2b'
                  when v_channel in ('app', 'web') then (select e.app from public.analytics_events e
                                                          where e.event = 'order_placed' and e.payload->>'order_id' = o.id::text
                                                          order by e.created_at limit 1)
             end as channel
        from public.orders o
       where o.status not in ('cancelled', 'pending_payment')
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
         and (v_channel is null or (v_channel = 'b2b') = (o.channel = 'b2b'))
    ),
    oc as (select * from o where v_channel is null or o.channel = v_channel),
    firsts as (select user_id, min(week) as first_week, min(local_at) as first_at from oc group by user_id),
    cohorts as (
      select f.first_week as week, count(*) as customers,
             (select count(distinct oc.user_id) from oc join firsts f2 on f2.user_id = oc.user_id
               where f2.first_week = f.first_week and oc.week > f.first_week) as came_back
        from firsts f
       where f.first_week >= date_trunc('week', p_from::timestamp)::date and f.first_week <= p_to
       group by f.first_week
    ),
    in_period as (
      select oc.*, f.first_week, f.first_at from oc join firsts f on f.user_id = oc.user_id
       where oc.local_at >= p_from::timestamp and oc.local_at < (p_to + 1)::timestamp
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'channel', v_channel,
      'funnel', (select jsonb_agg(jsonb_build_object('step', s.key, 'label', s.label, 'visits', s.visits, 'people', s.people,
                                                     'of_opened_pct', case when f.visits > 0 then round(100.0 * s.visits / f.visits, 1) end,
                                                     'of_previous_pct', case when s.n = 1 then null when p.visits > 0 then round(100.0 * s.visits / p.visits, 1) end,
                                                     'dropped', case when nx.n is null then null else s.visits - nx.visits end)
                                  order by s.n)
                   from steps s cross join (select visits from steps where n = 1) f
                   left join steps p on p.n = s.n - 1
                   left join steps nx on nx.n = s.n + 1),
      'checkouts', jsonb_build_object(
        'failed_visits', (select count(*) from v where v.failures > 0),
        'failures', (select coalesce(sum(v.failures), 0) from v),
        'payment_failed', (select coalesce(sum(v.payment_failures), 0) from v),
        'ordered_after_failing', (select count(*) from v where v.failures > 0 and v.reached = 5),
        'carts_left', (select count(*) from v where v.reached = 3),
        'codes', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'times', c.times) order by c.times desc, c.code) from codes c), '[]'::jsonb)),
      'channels', coalesce((select jsonb_agg(jsonb_build_object('channel', x.channel, 'visits', x.visits, 'people', x.people, 'carts', x.carts,
                                                                'checkouts', x.checkouts, 'ordered', x.ordered,
                                                                'ordered_pct', case when x.visits > 0 then round(100.0 * x.ordered / x.visits, 1) end)
                                             order by x.visits desc, x.channel)
                              from (select v.channel, count(*) as visits, count(distinct v.who) as people,
                                           count(*) filter (where v.reached >= 3) as carts, count(*) filter (where v.reached >= 4) as checkouts,
                                           count(*) filter (where v.reached = 5) as ordered
                                      from v group by v.channel) x), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'visits', x.visits, 'carts', x.carts, 'ordered', x.ordered) order by x.day)
                          from (select (v.started_at at time zone 'Asia/Kolkata')::date as day, count(*) as visits,
                                       count(*) filter (where v.reached >= 3) as carts, count(*) filter (where v.reached = 5) as ordered
                                  from v group by 1) x), '[]'::jsonb),
      'returning', jsonb_build_object(
        'weeks_shown', 8,
        'orders', (select count(*) from in_period),
        'first_orders', (select count(*) from in_period where in_period.local_at = in_period.first_at),
        'repeat_orders', (select count(*) from in_period where in_period.local_at > in_period.first_at),
        'customers', (select count(distinct in_period.user_id) from in_period),
        'returning_customers', (select count(distinct in_period.user_id) from in_period where in_period.week > in_period.first_week),
        'cohorts', coalesce((select jsonb_agg(jsonb_build_object(
                                     'week', c.week, 'customers', c.customers, 'came_back', c.came_back,
                                     'again', (select jsonb_agg(case when c.week + 7 * k > v_this_week then null
                                                                     else (select count(distinct oc.user_id) from oc join firsts f on f.user_id = oc.user_id
                                                                            where f.first_week = c.week and oc.week = c.week + 7 * k) end order by k)
                                                 from generate_series(1, 8) k))
                                   order by c.week)
                               from cohorts c), '[]'::jsonb))
    )
  );
end;
$$;
-- Only the database owner and Console 2's service (with the order lists) run the core.
revoke execute on function public.report_usage_core(date, date, uuid, text, uuid[], uuid[]) from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_usage_core(date, date, uuid, text, uuid[], uuid[]) from ai_service';
  end if;
end $$;

-- Reports > Usage, for admins (no lists).
create or replace function public.admin_usage_report(p_from date, p_to date, p_store_id uuid default null, p_channel text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.report_usage_core(p_from, p_to, p_store_id, p_channel, null, null);
end;
$$;
revoke execute on function public.admin_usage_report(date, date, uuid, text) from public, anon, service_role;
grant execute on function public.admin_usage_report(date, date, uuid, text) to authenticated;

insert into public.metric_definitions (key, name, definition) values
  ('usage_funnel', 'Usage funnel', 'Visits (one app or browser session) in the period by the furthest step reached: opened, viewed or searched, added to cart, started checkout (pressed Place order, or a checkout that failed), ordered. A visit counts at every step before its furthest. People: signed-in customers by account, others by visit. From the apps'' own usage events; no phone numbers or addresses.'),
  ('returning_customers', 'Returning customers', 'Customers by the India-time week (from Monday) of their first order (not cancelled, not awaiting payment) within the filters, and how many of them ordered again in each of the next 8 weeks.')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;
