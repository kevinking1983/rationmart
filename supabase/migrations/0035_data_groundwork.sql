-- 0035: data groundwork (no AI). What later reports and models need, recorded from now on.
--
-- * analytics_events: what shoppers searched, saw and put in or took out of their cart, and
--   checkouts that did not become orders. Written only through log_events (the apps batch them);
--   read only by admins. Kept 400 days.
-- * stock_outages: when each listed item was unavailable at each location (start and end), so lost
--   demand can be told apart from low demand.
-- * Cost snapshots: the last goods-received cost of each item at each location, and the cost of
--   every new order line at the time it was ordered (for margin per order). Kept apart from the
--   tables customers read.
-- * admin_unmet_demand: the "Unmet customer demand" report.

-- ---------------------------------------------------------------------------
-- Events from the apps
-- ---------------------------------------------------------------------------
create table public.analytics_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,                       -- the signed-in shopper, if any (no foreign key: kept if the account goes)
  session_id text not null,           -- one app or browser session
  app text not null check (app in ('app', 'web')),
  event text not null check (event in ('search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_error')),
  section text check (section in ('ten_min', 'two_day', 'b2b')),
  store_id uuid,
  product_id uuid,
  query text,                         -- search: what was typed (as settled, not every keystroke)
  results integer,                    -- search: products found
  available integer,                  -- search: of those, in stock; product_view: units available
  quantity integer,                   -- cart: units after the change; checkout: lines in the cart
  payload jsonb                       -- small extras (checkout: the cart lines; checkout_error: the code)
);
create index analytics_events_event_idx on public.analytics_events (event, created_at desc);
create index analytics_events_store_idx on public.analytics_events (store_id, created_at desc);
create index analytics_events_user_idx on public.analytics_events (user_id, created_at desc) where user_id is not null;
alter table public.analytics_events enable row level security;
create policy "analytics_events admin read" on public.analytics_events for select using (public.is_admin());

-- The apps send events in batches of up to 50. Anything odd is dropped rather than refused, so
-- logging never gets in a shopper's way.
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
   where e->>'event' in ('search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_error');
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.log_events(text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- When items were out of stock
-- ---------------------------------------------------------------------------
create table public.stock_outages (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index stock_outages_open_idx on public.stock_outages (store_id, product_id) where ended_at is null;
create index stock_outages_started_idx on public.stock_outages (store_id, started_at desc);
alter table public.stock_outages enable row level security;
create policy "stock_outages staff read" on public.stock_outages for select using (public.is_staff());

-- Locations that keep stock in RATION: dark stores, godowns, and shops that are accepted at once
-- when in stock (shops that check every order by hand keep no stock here).
create or replace function public.tracks_stock(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select kind in ('dark_store', 'godown') or (kind = 'retailer' and order_mode = 'auto') from public.stores where id = p_store_id), false);
$$;

create or replace function public.inventory_track_outage()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_out boolean := new.listed and new.quantity - new.reserved <= 0;
  v_was boolean := tg_op = 'UPDATE' and old.listed and old.quantity - old.reserved <= 0;
begin
  if v_out = v_was or not public.tracks_stock(new.store_id) then
    return null;
  end if;
  if v_out then
    insert into public.stock_outages (store_id, product_id) values (new.store_id, new.product_id) on conflict do nothing;
  else
    update public.stock_outages set ended_at = now() where store_id = new.store_id and product_id = new.product_id and ended_at is null;
  end if;
  return null;
end;
$$;
create trigger inventory_track_outage after insert or update of quantity, reserved, listed on public.inventory
  for each row execute function public.inventory_track_outage();

-- What is out right now starts being tracked today.
insert into public.stock_outages (store_id, product_id)
select i.store_id, i.product_id from public.inventory i
 where i.listed and i.quantity - i.reserved <= 0 and public.tracks_stock(i.store_id);

-- ---------------------------------------------------------------------------
-- Costs: last goods-received cost per location, and each order line's cost when ordered
-- ---------------------------------------------------------------------------
create table public.inventory_costs (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  last_unit_cost bigint not null,     -- paise, from the latest goods received with a cost
  updated_at timestamptz not null default now(),
  primary key (store_id, product_id)
);
alter table public.inventory_costs enable row level security;
create policy "inventory_costs admin read" on public.inventory_costs for select using (public.is_admin());

create or replace function public.stock_movements_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.inventory_costs (store_id, product_id, last_unit_cost, updated_at)
  values (new.store_id, new.product_id, new.unit_cost, new.created_at)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost, updated_at = excluded.updated_at
   where public.inventory_costs.updated_at <= excluded.updated_at;
  return null;
end;
$$;
create trigger stock_movements_cost after insert on public.stock_movements
  for each row when (new.kind = 'intake' and new.unit_cost is not null and new.unit_cost > 0)
  execute function public.stock_movements_cost();

insert into public.inventory_costs (store_id, product_id, last_unit_cost, updated_at)
select distinct on (store_id, product_id) store_id, product_id, unit_cost, created_at
  from public.stock_movements where kind = 'intake' and unit_cost > 0
 order by store_id, product_id, created_at desc;

create table public.order_item_costs (
  order_item_id uuid primary key,     -- no foreign key: kept through a void and back
  order_id uuid not null,
  unit_cost bigint not null,          -- paise, the location's last goods-received cost when ordered
  created_at timestamptz not null default now()
);
create index order_item_costs_order_idx on public.order_item_costs (order_id);
alter table public.order_item_costs enable row level security;
create policy "order_item_costs admin read" on public.order_item_costs for select using (public.is_admin());

create or replace function public.order_items_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_item_costs (order_item_id, order_id, unit_cost)
  select new.id, new.order_id, c.last_unit_cost
    from public.orders o join public.inventory_costs c on c.store_id = o.store_id and c.product_id = new.product_id
   where o.id = new.order_id
  on conflict (order_item_id) do nothing;
  return null;
end;
$$;
create trigger order_items_cost after insert on public.order_items
  for each row execute function public.order_items_cost();

-- ---------------------------------------------------------------------------
-- Keeping it tidy
-- ---------------------------------------------------------------------------
create or replace function public.purge_housekeeping()
returns void language sql security definer set search_path = public as $$
  delete from public.idempotency_keys where created_at < now() - interval '2 days';
  delete from public.webhook_events where received_at < now() - interval '30 days';
  delete from public.analytics_events where created_at < now() - interval '400 days';
  delete from public.stock_outages where ended_at < now() - interval '400 days';
$$;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Report: unmet customer demand
-- ---------------------------------------------------------------------------
-- Over the last p_days, optionally for one location: searches that found nothing (or nothing in
-- stock), items viewed while out of stock, how long items were out, checkouts that did not become
-- an order within two hours, checkout errors, and people asking for areas not served.
create or replace function public.admin_unmet_demand(p_days integer default 7, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365)));
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  with ev as (
    select * from public.analytics_events
     where created_at >= v_from and (p_store_id is null or store_id = p_store_id)
  ),
  searches as (
    select query, count(*) as times, count(distinct coalesce(user_id::text, session_id)) as people,
           count(*) filter (where results = 0) as no_results, max(created_at) as last_at
      from ev where event = 'search' and query is not null and (results = 0 or available = 0)
     group by query order by count(*) desc limit 50
  ),
  oos_views as (
    select e.store_id, e.product_id, count(*) as views, count(distinct coalesce(e.user_id::text, e.session_id)) as people
      from ev e where e.event = 'product_view' and e.available <= 0 and e.product_id is not null
     group by e.store_id, e.product_id
  ),
  outages as (
    select o.store_id, o.product_id,
           sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 3600.0 as hours,
           bool_or(o.ended_at is null) as out_now
      from public.stock_outages o
     where coalesce(o.ended_at, now()) > v_from and (p_store_id is null or o.store_id = p_store_id)
     group by o.store_id, o.product_id
  ),
  items as (
    select coalesce(v.store_id, u.store_id) as store_id, coalesce(v.product_id, u.product_id) as product_id,
           coalesce(v.views, 0) as views, coalesce(v.people, 0) as people, round(coalesce(u.hours, 0)::numeric, 1) as hours_out, coalesce(u.out_now, false) as out_now
      from oos_views v full join outages u on u.store_id = v.store_id and u.product_id = v.product_id
     order by coalesce(v.views, 0) desc, coalesce(u.hours, 0) desc limit 50
  ),
  checkouts as (
    select distinct on (coalesce(user_id::text, session_id)) coalesce(user_id::text, session_id) as who, user_id, created_at
      from ev where event = 'checkout_view' order by coalesce(user_id::text, session_id), created_at
  )
  select jsonb_build_object(
    'days', greatest(1, least(coalesce(p_days, 7), 365)),
    'searches', coalesce((select jsonb_agg(to_jsonb(s)) from searches s), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('store_id', i.store_id, 'store', st.name, 'product_id', i.product_id, 'item_code', p.item_code,
                                                           'name', p.name, 'unit_label', p.unit_label, 'views_while_out', i.views, 'people', i.people,
                                                           'hours_out', i.hours_out, 'out_now', i.out_now))
                       from items i join public.products p on p.id = i.product_id join public.stores st on st.id = i.store_id), '[]'::jsonb),
    'checkouts', jsonb_build_object(
      'started', (select count(*) from checkouts),
      'ordered', (select count(*) from checkouts c where c.user_id is not null and exists (
                    select 1 from public.orders o where o.user_id = c.user_id and o.created_at between c.created_at - interval '5 minutes' and c.created_at + interval '2 hours'))),
    'checkout_errors', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'times', times)) from (
                          select coalesce(payload->>'code', 'unknown') as code, count(*) as times from ev where event = 'checkout_error' group by 1 order by 2 desc limit 20) x), '[]'::jsonb),
    'waitlist', (select count(*) from public.waitlist w where w.created_at >= v_from)
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.tracks_stock(uuid) from public, anon, authenticated;
