-- 0144: Morning deliveries (build "morning", pause of 3 Dec 2026; review point 10, decided 2 Dec 2026).
--
-- Milk, curd, bread, eggs and paneer (a list the team keeps in the Console) at the door between
-- 5:30 and 7:00 am (a setting), from the dark store, left in a bag with the rider's photo as proof
-- (no code, no doorbell). Fixed rules the team sets in Settings and Pricing and margins; nothing here
-- is AI.
--
-- * Booking: the first time 1 day, a 3-day trial, 7 days or 10+ deliveries; from the second booking
--   10+; at most 60; "days" are deliveries. A week pattern (any days of the week, switched any time by
--   the cut-off, the count stays and the dates change). Paid upfront for the whole booking through the
--   normal online payment (Cashfree, as dues: morning_payments), prices locked, no cancellation.
-- * Changes by the cut-off (9 pm) the night before: skip (the delivery moves to the end), switch the
--   pattern, more of an item (pay the difference; never less), add-ons (an extra day, extra items on
--   a day), each paid when made. A change whose payment arrives after its morning closed is put on
--   the next open morning (nothing is lost, nothing needs a refund).
-- * The delivery fee by break-even per morning (core.morning_fee): free when the morning's margin
--   covers the stop cost plus the small margin (a % of the stop cost); otherwise the gap plus the
--   small margin, rounded up to ₹5, never more than the stop cost plus the margin; free for bookings
--   of 30+ deliveries. The margin rate comes from real costs (inventory_costs) unless an admin set
--   the break-even override (Pricing and margins); customers see only the value to reach.
-- * Nightly (run_morning_jobs, every 5 minutes; acts after "made at", 9:05 pm): tomorrow's orders are
--   created from the bookings as orders of channel 'morning' (stock held, bills, the CA's Books, rider
--   pay as any order), each with its share of the booking's Cashfree payment as a payments row, so a
--   missing item goes back to source through the normal support refund path. Doors ordered from the
--   store (the road map through morning-route when it answers), cut into rounds with bag labels.
-- * One message two days before the last delivery; no automatic renewal.
-- * Delivery app: the rider takes a round, starts it, and leaves each bag with a photo (bucket
--   door-photos, uploaded through the website's photo page: no new native module), or reports that
--   the door could not be reached (a support ticket).
--
-- New: tables morning_settings, morning_items, morning_bookings, morning_booking_items, morning_payments,
-- morning_payment_attempts, morning_days, morning_day_items; bucket door-photos; the functions below.
-- Altered: orders (channel may be 'morning'; constraint orders_channel_check replaced). Nothing else is
-- replaced. As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings and the list of items
-- ---------------------------------------------------------------------------------------------
create table public.morning_settings (
  id boolean primary key default true check (id),
  window_from time not null default '05:30',
  window_to time not null default '07:00',
  -- Changes for a morning close at this time the night before.
  cutoff time not null default '21:00',
  -- Tomorrow's orders and pick list are made at this time (after the cut-off).
  make_at time not null default '21:05',
  -- Dark stores that take bookings (ticked in Settings).
  store_ids uuid[] not null default '{}',
  -- "Your morning deliveries end on Friday. Book the next ones anytime." two days before the last.
  end_message_on boolean not null default true,
  doors_per_round integer not null default 18 check (doors_per_round between 1 and 60),
  -- The margin on morning items while no cost is known yet (the break-even then uses it).
  unknown_cost_margin_pct numeric not null default 20 check (unknown_cost_margin_pct > 0 and unknown_cost_margin_pct <= 90),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (window_from < window_to),
  check (cutoff > window_to),
  check (make_at >= cutoff)
);
insert into public.morning_settings (id, store_ids)
select true, coalesce(array_agg(id order by name), '{}') from public.stores where kind = 'dark_store';
alter table public.morning_settings enable row level security;  -- no policies: the functions below
revoke all on table public.morning_settings from public, anon, authenticated;
grant select on table public.morning_settings to service_role;
create trigger log_setting_change after update on public.morning_settings
  for each row execute function core.log_setting_change('morning_deliveries');

-- The same list at every store (decided); removing an item keeps it on bookings already paid.
create table public.morning_items (
  product_id uuid primary key references public.products (id) on delete cascade,
  -- Its name, so the settings log reads in words.
  name text not null,
  sort integer not null default 0,
  added_at timestamptz not null default now(),
  added_by uuid references public.profiles (id) on delete set null
);
alter table public.morning_items enable row level security;
revoke all on table public.morning_items from public, anon, authenticated;
grant select on table public.morning_items to service_role;
create trigger log_setting_change after insert or delete on public.morning_items
  for each row execute function core.log_setting_change('morning_items', 'name');
-- To start: milk, curd, bread, eggs and paneer (where the catalogue has them).
insert into public.morning_items (product_id, name, sort)
select p.id, p.name, x.ord::integer * 10
  from unnest(array['amul-toned-milk-500ml', 'amul-curd-400g', 'britannia-sandwich-bread-400g', 'eggoz-brown-eggs-6pcs', 'amul-paneer-200g']) with ordinality x(slug, ord)
  join public.products p on p.slug = x.slug
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- 2. Bookings, their mornings and their payments
-- ---------------------------------------------------------------------------------------------
create sequence public.morning_booking_seq;

create table public.morning_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_number text not null unique,
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  address_id uuid references public.addresses (id) on delete set null,
  address_snapshot jsonb not null,
  -- ISO days of the week (1 Monday ... 7 Sunday).
  pattern smallint[] not null check (cardinality(pattern) between 1 and 7 and pattern <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  deliveries integer not null check (deliveries between 1 and 60),
  first_booking boolean not null,
  each_morning bigint not null check (each_morning > 0),
  fee_per_morning bigint not null default 0 check (fee_per_morning >= 0),
  free_reason text check (free_reason in ('value', 'loyalty')),
  items_total bigint not null,
  fees_total bigint not null,
  total bigint not null,
  status text not null default 'pending_payment' check (status in ('pending_payment', 'active', 'ended', 'expired')),
  paid_at timestamptz,
  ended_at timestamptz,
  end_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index morning_bookings_user_idx on public.morning_bookings (user_id, created_at desc);
create index morning_bookings_store_idx on public.morning_bookings (store_id, status);

-- The usual items of each morning (quantities grow with "more of an item"), prices locked.
create table public.morning_booking_items (
  booking_id uuid not null references public.morning_bookings (id) on delete cascade,
  product_id uuid not null references public.products (id),
  name text not null,
  unit_label text not null,
  image_url text,
  unit_price bigint not null check (unit_price >= 0),
  mrp bigint not null,
  quantity integer not null check (quantity between 1 and 20),
  primary key (booking_id, product_id)
);

create table public.morning_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.morning_bookings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('booking', 'increase', 'extra_day', 'extra_items')),
  amount bigint not null check (amount > 0),
  -- What is applied once paid (the mornings it is for).
  change jsonb not null default '{}'::jsonb,
  status text not null default 'created' check (status in ('created', 'captured', 'expired')),
  provider text not null default 'cashfree' check (provider = 'cashfree'),
  provider_order_id text unique,
  provider_payment_id text unique,
  method public.payment_method,
  raw jsonb,
  paid_at timestamptz,
  applied_at timestamptz,
  -- When some of it went to a later morning (its morning had closed when the money came).
  applied_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index morning_payments_booking_idx on public.morning_payments (booking_id);

-- Each Cashfree order opened for a payment (as customer_dues_payments): a new one when the old closed.
create table public.morning_payment_attempts (
  provider_order_id text primary key,
  payment_id uuid not null references public.morning_payments (id) on delete cascade,
  amount bigint not null check (amount > 0),
  status text not null default 'created' check (status in ('created', 'captured')),
  created_at timestamptz not null default now()
);
create index morning_payment_attempts_payment_idx on public.morning_payment_attempts (payment_id);

create table public.morning_days (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.morning_bookings (id) on delete cascade,
  on_date date not null,
  kind text not null default 'pattern' check (kind in ('pattern', 'extra')),
  status text not null default 'planned' check (status in ('planned', 'skipped', 'made', 'delivered', 'not_reached')),
  -- A delivery that moved to the end after a skip: the day it came from.
  moved_from date,
  fee bigint not null default 0 check (fee >= 0),
  -- The payment that paid this morning (the booking, or the extra day).
  payment_id uuid references public.morning_payments (id) on delete set null,
  -- The order made the night before (orders keep no link back: a push never carries bookings).
  order_id uuid references public.orders (id) on delete set null,
  seq integer,
  round integer,
  bag text,
  photo_path text,
  photo_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index morning_days_one_a_day on public.morning_days (booking_id, on_date) where status <> 'skipped';
create unique index morning_days_order_idx on public.morning_days (order_id) where order_id is not null;
create index morning_days_date_idx on public.morning_days (on_date, status);

-- Each morning's items with the payment that paid them (so a refund goes back to the right one).
create table public.morning_day_items (
  id bigint generated always as identity primary key,
  day_id uuid not null references public.morning_days (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity integer not null check (quantity > 0),
  unit_price bigint not null check (unit_price >= 0),
  payment_id uuid references public.morning_payments (id) on delete set null
);
create index morning_day_items_day_idx on public.morning_day_items (day_id);

do $$
declare t text;
begin
  foreach t in array array['morning_bookings', 'morning_booking_items', 'morning_payments', 'morning_payment_attempts', 'morning_days', 'morning_day_items'] loop
    execute format('alter table public.%I enable row level security', t);  -- no policies: the functions below
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select on table public.%I to service_role', t);
  end loop;
end $$;

-- Morning orders are orders of their own channel (no 10-minute promise, no offers to riders).
alter table public.orders drop constraint orders_channel_check;
alter table public.orders add constraint orders_channel_check check (channel in ('ten_min', 'two_day', 'b2b', 'morning'));

-- ---------------------------------------------------------------------------------------------
-- 3. The photo at the door (private bucket)
-- ---------------------------------------------------------------------------------------------
-- Paths are "<order id>/<anything>.jpg". The rider of an order on its way may add one; the customer,
-- the rider, the store's staff, support and admins may see it.
create or replace function public.door_photo_access(p_name text, p_write boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.orders o
     where o.id::text = split_part(p_name, '/', 1) and o.channel = 'morning'
       and case when p_write then o.rider_id = auth.uid() and o.status = 'out_for_delivery'
                else o.user_id = auth.uid() or o.rider_id = auth.uid() or public.is_location_staff(o.store_id) or public.is_support() end);
$$;
revoke execute on function public.door_photo_access(text, boolean) from public, anon;
grant execute on function public.door_photo_access(text, boolean) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; door-photos bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('door-photos', 'door-photos', false, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'image/heic'])
  on conflict (id) do update set public = false;
  execute $p$create policy "door photos read" on storage.objects for select to authenticated using (bucket_id = 'door-photos' and public.door_photo_access(name, false))$p$;
  execute $p$create policy "door photos upload" on storage.objects for insert to authenticated with check (bucket_id = 'door-photos' and public.door_photo_access(name, true))$p$;
end $$;

-- Whether a photo is in the bucket (always yes where there is no storage schema: the CI database).
create or replace function core.door_photo_exists(p_path text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v boolean;
begin
  if to_regclass('storage.objects') is null then
    return true;
  end if;
  execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)' into v using 'door-photos', p_path;
  return v;
end;
$$;
revoke execute on function core.door_photo_exists(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. The rules: open days, the store, break-even and the fee, the dates of a pattern
-- ---------------------------------------------------------------------------------------------
create or replace function core.morning_settings()
returns public.morning_settings language sql stable security definer set search_path = public as $$
  select s from public.morning_settings s where s.id;
$$;

-- The first morning still open to changes at p_now (India time): tomorrow until the cut-off, then
-- the day after.
create or replace function core.morning_open_from(p_now timestamptz default now())
returns date language sql stable security definer set search_path = public as $$
  select (p_now at time zone 'Asia/Kolkata')::date
         + case when (p_now at time zone 'Asia/Kolkata')::time < (core.morning_settings()).cutoff then 1 else 2 end;
$$;

-- "9 pm on Sunday" style: when changes for a morning close.
create or replace function core.morning_closes_at(p_day date)
returns timestamptz language sql stable security definer set search_path = public as $$
  select ((p_day - 1)::timestamp + (core.morning_settings()).cutoff) at time zone 'Asia/Kolkata';
$$;

-- The dark store that brings morning deliveries to a point: the nearest dark store that takes
-- bookings and serves it, open now or not (the demo store never), or null.
create or replace function core.morning_store_for(p_lat double precision, p_lng double precision, p_user_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.stores s
   where s.kind = 'dark_store' and s.id = any ((core.morning_settings()).store_ids) and not coalesce(s.is_demo, false)
     and p_lat is not null and public.location_serves(s, p_lat, p_lng)
   order by extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;

-- A morning item's price at a store today.
create or replace function core.morning_price(p_store_id uuid, p_product_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(i.price_override, p.price)
    from public.products p left join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
   where p.id = p_product_id;
$$;

-- Break-even for a store's mornings:
--   need        the stop cost plus the small margin (a % of it)
--   rate        the margin on morning items: from the override (need / override), else from real
--               costs (the list's prices against their latest costs), else the setting for unknown costs
--   break_even  the morning value whose margin covers need, rounded up to ₹10 (what customers see)
create or replace function core.morning_break_even(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_stop numeric := coalesce(core.pricing_value('morning.stop_cost', p_store_id), 0);
  v_pct numeric := coalesce(core.pricing_value('morning.margin_pct', p_store_id), 0);
  v_override numeric := core.pricing_value('morning.break_even_override', p_store_id);
  v_small bigint := ceil(v_stop * v_pct / 100.0)::bigint;
  v_need bigint := v_stop::bigint + v_small;
  v_sale numeric;
  v_margin numeric;
  v_rate numeric;
  v_source text;
  v_be bigint;
begin
  if v_override is not null and v_override > 0 then
    v_be := v_override::bigint;
    v_rate := v_need / v_override;
    v_source := 'override';
  else
    select sum(x.price), sum(x.price - x.cost) into v_sale, v_margin
      from (select core.morning_price(p_store_id, m.product_id) as price,
                   coalesce((select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = m.product_id),
                            (select c.last_unit_cost from public.inventory_costs c where c.product_id = m.product_id order by c.updated_at desc limit 1)) as cost
              from public.morning_items m) x
     where x.cost is not null and x.price > 0;
    if v_sale > 0 and v_margin > 0 then
      v_rate := v_margin / v_sale;
      v_source := 'costs';
    else
      v_rate := (core.morning_settings()).unknown_cost_margin_pct / 100.0;
      v_source := 'estimate';
    end if;
    v_be := case when v_need = 0 then 0 else (ceil(v_need / v_rate / 1000.0) * 1000)::bigint end;
  end if;
  return jsonb_build_object('stop_cost', v_stop::bigint, 'small_margin', v_small, 'need', v_need, 'rate', round(v_rate, 4),
                            'break_even', v_be, 'source', v_source,
                            'free_from_deliveries', coalesce(core.pricing_value('morning.free_from_deliveries', p_store_id), 30)::integer);
end;
$$;

-- The delivery fee for one morning of p_value in a booking of p_deliveries (null: an add-on day,
-- whose own fee never counts the loyalty rule). 0 when free.
create or replace function core.morning_fee(p_store_id uuid, p_value bigint, p_deliveries integer)
returns bigint language plpgsql stable security definer set search_path = public as $$
declare
  b jsonb := core.morning_break_even(p_store_id);
  v_margin bigint;
  v_fee bigint;
begin
  if p_deliveries is not null and p_deliveries >= (b->>'free_from_deliveries')::integer then
    return 0;
  end if;
  if p_value >= (b->>'break_even')::bigint then
    return 0;
  end if;
  v_margin := floor(p_value * (b->>'rate')::numeric)::bigint;
  if v_margin >= (b->>'need')::bigint then
    return 0;
  end if;
  -- The gap plus the small margin, rounded up to ₹5, never more than the stop cost plus the margin.
  v_fee := (ceil((greatest(0, (b->>'stop_cost')::bigint - v_margin) + (b->>'small_margin')::bigint) / 500.0) * 500)::bigint;
  return least(v_fee, (b->>'need')::bigint);
end;
$$;

-- The next p_count dates from p_from on the pattern's days of the week, leaving out p_skip.
create or replace function core.morning_dates(p_pattern smallint[], p_from date, p_count integer, p_skip date[] default '{}')
returns date[] language sql immutable as $$
  select coalesce(array_agg(d order by d), '{}')
    from (select d::date as d
            from generate_series(p_from::timestamp, (p_from + 7 * 70)::timestamp, interval '1 day') d
           where extract(isodow from d)::smallint = any (p_pattern) and not (d::date = any (coalesce(p_skip, '{}')))
           order by d limit greatest(p_count, 0)) x;
$$;

-- The lines of a morning: products of the list, 1 to 20 each, priced at the store now.
create or replace function core.morning_lines(p_store_id uuid, p_items jsonb)
returns table (product_id uuid, name text, unit_label text, image_url text, unit_price bigint, mrp bigint, quantity integer)
language plpgsql stable security definer set search_path = public as $$
declare
  e record;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  for e in select (x->>'product_id')::uuid as pid, sum((x->>'quantity')::int)::int as q from jsonb_array_elements(p_items) x group by 1 loop
    if e.q is null or e.q < 1 or e.q > 20 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.morning_items m join public.products p on p.id = m.product_id and p.is_active where m.product_id = e.pid) then
      raise exception 'NOT_A_MORNING_ITEM' using errcode = 'P0001';
    end if;
    return query select p.id, p.name, p.unit_label, p.images[1], core.morning_price(p_store_id, p.id), p.mrp, e.q from public.products p where p.id = e.pid;
  end loop;
end;
$$;

-- Whether this is the person's first booking (none paid before).
create or replace function core.morning_first_booking(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.morning_bookings b where b.user_id = p_user_id and b.status in ('active', 'ended'));
$$;

-- A booking as the customer would pay it (no writes): dates, each morning, the fee, totals.
create or replace function core.morning_quote(p_user_id uuid, p_address_id uuid, p_items jsonb, p_deliveries integer, p_pattern smallint[],
                                              p_starts date, p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_addr public.addresses%rowtype;
  v_store uuid;
  v_first boolean := core.morning_first_booking(p_user_id);
  v_open date := core.morning_open_from(p_now);
  v_each bigint;
  v_fee bigint;
  v_dates date[];
  b jsonb;
  v_pattern smallint[];
begin
  select * into v_addr from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_store := core.morning_store_for(v_addr.lat, v_addr.lng, p_user_id);
  if v_store is null then
    raise exception 'MORNING_NOT_HERE' using errcode = 'P0001';
  end if;
  if p_deliveries is null or p_deliveries < 1 or p_deliveries > 60
     or (v_first and not (p_deliveries in (1, 3, 7) or p_deliveries >= 10))
     or (not v_first and p_deliveries < 10) then
    raise exception 'BAD_DELIVERIES' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_pattern from unnest(p_pattern) x where x between 1 and 7;
  if cardinality(v_pattern) = 0 then
    raise exception 'BAD_PATTERN' using errcode = 'P0001';
  end if;
  if p_starts is not null and p_starts < v_open then
    raise exception 'MORNING_CLOSED' using errcode = 'P0001';
  end if;
  select sum(l.unit_price * l.quantity) into v_each from core.morning_lines(v_store, p_items) l;
  v_dates := core.morning_dates(v_pattern, greatest(coalesce(p_starts, v_open), v_open), p_deliveries);
  v_fee := core.morning_fee(v_store, v_each, p_deliveries);
  b := core.morning_break_even(v_store);
  return jsonb_build_object(
    'store_id', v_store, 'first_booking', v_first, 'deliveries', p_deliveries, 'pattern', to_jsonb(v_pattern),
    'dates', to_jsonb(v_dates), 'each_morning', v_each, 'fee_per_morning', v_fee,
    'free_reason', case when v_fee > 0 then null when p_deliveries >= (b->>'free_from_deliveries')::integer then 'loyalty' else 'value' end,
    'items_total', v_each * p_deliveries, 'fees_total', v_fee * p_deliveries, 'total', (v_each + v_fee) * p_deliveries,
    'break_even', (b->>'break_even')::bigint, 'free_from_deliveries', (b->>'free_from_deliveries')::integer,
    'lines', (select jsonb_agg(to_jsonb(l)) from core.morning_lines(v_store, p_items) l));
end;
$$;

-- orders_stamp_entity (latest 0090), as it was, except that a morning order keeps its channel (the
-- store's kind would make it a 10-minute order).
create or replace function public.orders_stamp_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;
  v_dec integer;
  v_morning boolean := new.channel is not distinct from 'morning';
begin
  select s.brand_id, b.legal_entity_id, public.channel_of(s.kind) into new.brand_id, new.legal_entity_id, new.channel
    from public.stores s join core.brands b on b.id = s.brand_id
   where s.id = new.store_id;
  if v_morning then
    new.channel := 'morning';
  end if;
  if new.order_number is null then
    if coalesce(current_setting('ration.order_fitted', true), '') = 'on' then
      select f.order_count, f.order_decimal into v_count, v_dec from core.fitted_order_slot(coalesce(new.created_at, now())) f;
    else
      v_count := core.next_order_count();
      v_dec := 0;
    end if;
    new.order_number := core.order_display_number(new.brand_id, v_count, v_dec, coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Customers: what is offered, a quote, booking, the bookings, skip, pattern, changes
-- ---------------------------------------------------------------------------------------------
create or replace function core.morning_require_user()
returns uuid language plpgsql stable as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return auth.uid();
end;
$$;

-- What the booking screen shows for an address (the default one when none is given).
create or replace function public.morning_offer(p_address_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := core.morning_require_user();
  v_addr public.addresses%rowtype;
  v_store public.stores%rowtype;
  s public.morning_settings := core.morning_settings();
  v_first boolean := core.morning_first_booking(v_user);
  b jsonb;
begin
  if p_address_id is not null then
    select * into v_addr from public.addresses where id = p_address_id and user_id = v_user;
  else
    select * into v_addr from public.addresses where user_id = v_user order by is_default desc, created_at desc limit 1;
  end if;
  if v_addr.id is not null then
    select * into v_store from public.stores where id = core.morning_store_for(v_addr.lat, v_addr.lng, v_user);
  end if;
  if v_store.id is not null then
    b := core.morning_break_even(v_store.id);
  end if;
  return jsonb_build_object(
    'address', case when v_addr.id is null then null else jsonb_build_object('id', v_addr.id, 'label', v_addr.label, 'line1', v_addr.line1, 'line2', v_addr.line2, 'pincode', v_addr.pincode) end,
    'store', case when v_store.id is null then null else jsonb_build_object('id', v_store.id, 'name', v_store.name) end,
    'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'), 'cutoff', to_char(s.cutoff, 'HH24:MI'),
    'first_booking', v_first, 'choices', case when v_first then '[1, 3, 7]'::jsonb else '[]'::jsonb end, 'min_custom', 10, 'max', 60,
    'open_from', core.morning_open_from(now()),
    'break_even', (b->>'break_even')::bigint, 'free_from_deliveries', (b->>'free_from_deliveries')::integer,
    'items', case when v_store.id is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'image_url', p.images[1],
                                          'price', core.morning_price(v_store.id, p.id), 'mrp', p.mrp) order by m.sort, p.name)
        from public.morning_items m join public.products p on p.id = m.product_id and p.is_active), '[]'::jsonb) end);
end;
$$;

create or replace function public.morning_quote(p_address_id uuid, p_items jsonb, p_deliveries integer, p_pattern smallint[], p_starts date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  return core.morning_quote(core.morning_require_user(), p_address_id, p_items, p_deliveries, p_pattern, p_starts) - 'store_id';
end;
$$;

-- Puts a morning's lines on a day, paid by p_payment.
create or replace function core.morning_put_lines(p_day_id uuid, p_lines jsonb, p_payment_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price, payment_id)
  select p_day_id, (l->>'product_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::bigint, p_payment_id
    from jsonb_array_elements(p_lines) l where (l->>'quantity')::int > 0;
$$;

-- Books mornings (not yet paid): the booking, its mornings and the payment to make. The app then
-- pays it through morning-pay; once Cashfree confirms, the booking is active.
create or replace function public.morning_book(p_address_id uuid, p_items jsonb, p_deliveries integer, p_pattern smallint[],
                                               p_starts date default null, p_expected_total bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := core.morning_require_user();
  q jsonb;
  v_id uuid;
  v_pay uuid;
  v_number text;
  v_day uuid;
  d date;
begin
  perform public.ordering_check(v_user);
  q := core.morning_quote(v_user, p_address_id, p_items, p_deliveries, p_pattern, p_starts);
  if p_expected_total is not null and p_expected_total <> (q->>'total')::bigint then
    raise exception 'PRICE_CHANGED:%', q->>'total' using errcode = 'P0001';
  end if;
  -- One booking waits for payment at a time: an earlier unpaid one is dropped.
  update public.morning_bookings set status = 'expired', updated_at = now() where user_id = v_user and status = 'pending_payment';
  update public.morning_payments set status = 'expired', updated_at = now()
   where status = 'created' and booking_id in (select id from public.morning_bookings where user_id = v_user and status = 'expired');

  v_number := 'MB-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || '-' || lpad(nextval('public.morning_booking_seq')::text, 4, '0');
  insert into public.morning_bookings (booking_number, user_id, store_id, address_id, address_snapshot, pattern, deliveries, first_booking,
                                       each_morning, fee_per_morning, free_reason, items_total, fees_total, total)
  select v_number, v_user, (q->>'store_id')::uuid, a.id, to_jsonb(a) - 'location',
         array(select jsonb_array_elements_text(q->'pattern')::smallint), p_deliveries, (q->>'first_booking')::boolean,
         (q->>'each_morning')::bigint, (q->>'fee_per_morning')::bigint, q->>'free_reason',
         (q->>'items_total')::bigint, (q->>'fees_total')::bigint, (q->>'total')::bigint
    from public.addresses a where a.id = p_address_id
  returning id into v_id;
  insert into public.morning_booking_items (booking_id, product_id, name, unit_label, image_url, unit_price, mrp, quantity)
  select v_id, (l->>'product_id')::uuid, l->>'name', l->>'unit_label', l->>'image_url', (l->>'unit_price')::bigint, (l->>'mrp')::bigint, (l->>'quantity')::int
    from jsonb_array_elements(q->'lines') l;
  insert into public.morning_payments (booking_id, user_id, kind, amount) values (v_id, v_user, 'booking', (q->>'total')::bigint) returning id into v_pay;
  for d in select jsonb_array_elements_text(q->'dates')::date loop
    insert into public.morning_days (booking_id, on_date, fee, payment_id) values (v_id, d, (q->>'fee_per_morning')::bigint, v_pay) returning id into v_day;
    perform core.morning_put_lines(v_day, q->'lines', v_pay);
  end loop;
  return jsonb_build_object('booking_id', v_id, 'booking_number', v_number, 'payment_id', v_pay, 'amount', (q->>'total')::bigint, 'dates', q->'dates');
end;
$$;

-- A booking the caller owns (locked), or NOT_FOUND.
create or replace function core.morning_own_booking(p_booking_id uuid)
returns public.morning_bookings language plpgsql security definer set search_path = public as $$
declare
  b public.morning_bookings%rowtype;
begin
  select * into b from public.morning_bookings where id = p_booking_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return b;
end;
$$;

-- The first date from p_from with no delivery of the booking yet (any day of the week).
create or replace function core.morning_free_date(p_booking_id uuid, p_from date)
returns date language sql stable security definer set search_path = public as $$
  select min(d)::date from generate_series(p_from::timestamp, (p_from + 400)::timestamp, interval '1 day') d
   where not exists (select 1 from public.morning_days x where x.booking_id = p_booking_id and x.on_date = d::date and x.status <> 'skipped');
$$;

-- The lines of a day, as jsonb (product, quantity, price), for copying.
create or replace function core.morning_day_lines(p_day_id uuid)
returns table (product_id uuid, quantity integer, unit_price bigint, payment_id uuid)
language sql stable security definer set search_path = public as $$
  select i.product_id, i.quantity, i.unit_price, i.payment_id from public.morning_day_items i where i.day_id = p_day_id;
$$;

-- Skip a morning (by the cut-off): the delivery moves to the end, on the pattern's next day.
create or replace function core.morning_skip(p_day_id uuid, p_now timestamptz default now())
returns date language plpgsql security definer set search_path = public as $$
declare
  d public.morning_days%rowtype;
  b public.morning_bookings%rowtype;
  v_open date := core.morning_open_from(p_now);
  v_last date;
  v_new date;
  v_id uuid;
begin
  select * into d from public.morning_days where id = p_day_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  b := core.morning_own_booking(d.booking_id);
  if b.status <> 'active' or d.status <> 'planned' then
    raise exception 'NOT_CHANGEABLE' using errcode = 'P0001';
  end if;
  if d.on_date < v_open then
    raise exception 'MORNING_CLOSED' using errcode = 'P0001';
  end if;
  select max(on_date) into v_last from public.morning_days where booking_id = b.id and status <> 'skipped';
  update public.morning_days set status = 'skipped' where id = d.id;
  v_new := (core.morning_dates(b.pattern, greatest(v_last + 1, v_open), 1,
                               array(select on_date from public.morning_days where booking_id = b.id and status <> 'skipped')))[1];
  insert into public.morning_days (booking_id, on_date, kind, fee, payment_id, moved_from)
  values (b.id, v_new, d.kind, d.fee, d.payment_id, d.on_date) returning id into v_id;
  insert into public.morning_day_items (day_id, product_id, quantity, unit_price, payment_id)
  select v_id, l.product_id, l.quantity, l.unit_price, l.payment_id from core.morning_day_lines(d.id) l;
  update public.morning_bookings set updated_at = now() where id = b.id;
  return v_new;
end;
$$;

create or replace function public.morning_skip(p_day_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.morning_require_user();
  return jsonb_build_object('moved_to', core.morning_skip(p_day_id, now()));
end;
$$;

-- Switch the week pattern (by the cut-off): the open pattern mornings get the new pattern's dates,
-- as many as before; delivered mornings and extra days stay where they are.
create or replace function core.morning_switch_pattern(p_booking_id uuid, p_pattern smallint[], p_now timestamptz default now())
returns date[] language plpgsql security definer set search_path = public as $$
declare
  b public.morning_bookings%rowtype := core.morning_own_booking(p_booking_id);
  v_open date := core.morning_open_from(p_now);
  v_pattern smallint[];
  v_ids uuid[];
  v_dates date[];
  i integer;
begin
  select coalesce(array_agg(distinct x order by x), '{}') into v_pattern from unnest(p_pattern) x where x between 1 and 7;
  if cardinality(v_pattern) = 0 then
    raise exception 'BAD_PATTERN' using errcode = 'P0001';
  end if;
  if b.status <> 'active' then
    raise exception 'NOT_CHANGEABLE' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(id order by on_date), '{}') into v_ids
    from public.morning_days where booking_id = b.id and kind = 'pattern' and status = 'planned' and on_date >= v_open;
  v_dates := core.morning_dates(v_pattern, v_open, cardinality(v_ids),
                                array(select on_date from public.morning_days where booking_id = b.id and status <> 'skipped' and not (id = any (v_ids))));
  -- Out of the way first, so no two mornings ever share a date while they move.
  update public.morning_days set on_date = on_date + 20000 where id = any (v_ids);
  for i in 1 .. cardinality(v_ids) loop
    update public.morning_days set on_date = v_dates[i] where id = v_ids[i];
  end loop;
  update public.morning_bookings set pattern = v_pattern, updated_at = now() where id = b.id;
  return v_dates;
end;
$$;

create or replace function public.morning_switch_pattern(p_booking_id uuid, p_pattern smallint[])
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.morning_require_user();
  return jsonb_build_object('dates', to_jsonb(core.morning_switch_pattern(p_booking_id, p_pattern, now())));
end;
$$;

-- A paid change: "more of an item" on every open morning (increase), an extra day (extra_day) or
-- extra items on one morning (extra_items). Answers the payment to make; applied once paid.
create or replace function core.morning_change(p_booking_id uuid, p_kind text, p_details jsonb, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.morning_bookings%rowtype := core.morning_own_booking(p_booking_id);
  v_open date := core.morning_open_from(p_now);
  v_pid uuid;
  v_q integer;
  v_price bigint;
  v_days uuid[];
  v_lines jsonb;
  v_value bigint;
  v_fee bigint := 0;
  v_amount bigint;
  v_change jsonb;
  v_date date;
  d public.morning_days%rowtype;
  v_pay uuid;
begin
  if b.status <> 'active' then
    raise exception 'NOT_CHANGEABLE' using errcode = 'P0001';
  end if;
  if p_kind = 'increase' then
    v_pid := (p_details->>'product_id')::uuid;
    v_q := (p_details->>'quantity')::int;
    if v_q is null or v_q < 1 or v_q > 10 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select unit_price into v_price from public.morning_booking_items where booking_id = b.id and product_id = v_pid;
    if v_price is null then
      select l.unit_price into v_price from core.morning_lines(b.store_id, jsonb_build_array(jsonb_build_object('product_id', v_pid, 'quantity', 1))) l;
    end if;
    select coalesce(array_agg(id order by on_date), '{}') into v_days from public.morning_days where booking_id = b.id and status = 'planned' and on_date >= v_open;
    if cardinality(v_days) = 0 then
      raise exception 'NOTHING_LEFT' using errcode = 'P0001';
    end if;
    v_amount := v_q * v_price * cardinality(v_days);
    v_change := jsonb_build_object('product_id', v_pid, 'quantity', v_q, 'unit_price', v_price, 'day_ids', to_jsonb(v_days));
  elsif p_kind = 'extra_day' then
    v_date := (p_details->>'on_date')::date;
    if v_date is null or v_date < v_open then
      raise exception 'MORNING_CLOSED' using errcode = 'P0001';
    end if;
    if v_date > v_open + 120 or exists (select 1 from public.morning_days where booking_id = b.id and on_date = v_date and status <> 'skipped') then
      raise exception 'BAD_DAY' using errcode = 'P0001';
    end if;
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'quantity', quantity, 'unit_price', unit_price)), sum(quantity * unit_price)
      into v_lines, v_value from public.morning_booking_items where booking_id = b.id;
    -- No fee when the booking has free delivery; otherwise that day's own fee.
    v_fee := case when b.fee_per_morning = 0 then 0 else core.morning_fee(b.store_id, v_value, null) end;
    v_amount := v_value + v_fee;
    v_change := jsonb_build_object('on_date', v_date, 'fee', v_fee, 'lines', v_lines);
  elsif p_kind = 'extra_items' then
    select * into d from public.morning_days where id = (p_details->>'day_id')::uuid and booking_id = b.id;
    if not found or d.status <> 'planned' then
      raise exception 'NOT_CHANGEABLE' using errcode = 'P0001';
    end if;
    if d.on_date < v_open then
      raise exception 'MORNING_CLOSED' using errcode = 'P0001';
    end if;
    select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'quantity', l.quantity,
                                        'unit_price', coalesce((select bi.unit_price from public.morning_booking_items bi where bi.booking_id = b.id and bi.product_id = l.product_id), l.unit_price))),
           sum(l.quantity * coalesce((select bi.unit_price from public.morning_booking_items bi where bi.booking_id = b.id and bi.product_id = l.product_id), l.unit_price))
      into v_lines, v_amount from core.morning_lines(b.store_id, p_details->'items') l;
    v_change := jsonb_build_object('day_id', d.id, 'lines', v_lines);
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.morning_payments (booking_id, user_id, kind, amount, change) values (b.id, b.user_id, p_kind, v_amount, v_change) returning id into v_pay;
  return jsonb_build_object('payment_id', v_pay, 'kind', p_kind, 'amount', v_amount, 'fee', v_fee, 'days', coalesce(cardinality(v_days), 1));
end;
$$;

create or replace function public.morning_change(p_booking_id uuid, p_kind text, p_details jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.morning_require_user();
  return core.morning_change(p_booking_id, p_kind, p_details, now());
end;
$$;

-- A paid payment's change, once (the booking becomes active; a change goes on its mornings). What
-- can no longer go on its morning (its cut-off passed while paying) goes on the next open morning.
create or replace function core.morning_apply(p_payment_id uuid, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.morning_payments%rowtype;
  b public.morning_bookings%rowtype;
  v_open date := core.morning_open_from(p_now);
  v_ids uuid[];
  v_dates date[];
  v_day uuid;
  v_moved integer;
  v_line jsonb;
  v_note text;
  i integer;
begin
  select * into p from public.morning_payments where id = p_payment_id for update;
  if not found or p.status <> 'captured' or p.applied_at is not null then
    return;
  end if;
  select * into b from public.morning_bookings where id = p.booking_id for update;
  if p.kind = 'booking' then
    -- Paid after its first morning closed (or after it had expired): the same count from the first open morning.
    select coalesce(array_agg(id order by on_date), '{}') into v_ids from public.morning_days where booking_id = b.id and status = 'planned';
    if exists (select 1 from public.morning_days where id = any (v_ids) and on_date < v_open) then
      v_dates := core.morning_dates(b.pattern, v_open, cardinality(v_ids));
      update public.morning_days set on_date = on_date + 20000 where id = any (v_ids);
      for i in 1 .. cardinality(v_ids) loop
        update public.morning_days set on_date = v_dates[i] where id = v_ids[i];
      end loop;
      v_note := format('Paid after the cut-off: the mornings start on %s.', to_char(v_dates[1], 'Dy DD Mon'));
    end if;
    update public.morning_bookings set status = 'active', paid_at = coalesce(paid_at, now()), updated_at = now() where id = b.id;
  elsif p.kind = 'increase' then
    select coalesce(array_agg(id), '{}') into v_ids from public.morning_days
     where id in (select jsonb_array_elements_text(p.change->'day_ids')::uuid) and status = 'planned' and on_date >= v_open;
    insert into public.morning_day_items (day_id, product_id, quantity, unit_price, payment_id)
    select x, (p.change->>'product_id')::uuid, (p.change->>'quantity')::int, (p.change->>'unit_price')::bigint, p.id from unnest(v_ids) x;
    v_moved := jsonb_array_length(p.change->'day_ids') - cardinality(v_ids);
    if v_moved > 0 then
      v_day := core.morning_next_open_day(b.id, v_open, p.id);
      insert into public.morning_day_items (day_id, product_id, quantity, unit_price, payment_id)
      values (v_day, (p.change->>'product_id')::uuid, (p.change->>'quantity')::int * v_moved, (p.change->>'unit_price')::bigint, p.id);
      v_note := format('%s morning%s had closed: those items come on %s.', v_moved, case when v_moved = 1 then '' else 's' end,
                       to_char((select on_date from public.morning_days where id = v_day), 'Dy DD Mon'));
    end if;
    insert into public.morning_booking_items (booking_id, product_id, name, unit_label, image_url, unit_price, mrp, quantity)
    select b.id, pr.id, pr.name, pr.unit_label, pr.images[1], (p.change->>'unit_price')::bigint, pr.mrp, least(20, (p.change->>'quantity')::int)
      from public.products pr where pr.id = (p.change->>'product_id')::uuid
    on conflict (booking_id, product_id) do update set quantity = least(20, public.morning_booking_items.quantity + excluded.quantity);
  elsif p.kind = 'extra_day' then
    v_dates := array[(p.change->>'on_date')::date];
    if v_dates[1] < v_open or exists (select 1 from public.morning_days where booking_id = b.id and on_date = v_dates[1] and status <> 'skipped') then
      v_dates[1] := core.morning_free_date(b.id, v_open);
      v_note := format('Paid after the cut-off: the extra day is %s.', to_char(v_dates[1], 'Dy DD Mon'));
    end if;
    insert into public.morning_days (booking_id, on_date, kind, fee, payment_id) values (b.id, v_dates[1], 'extra', (p.change->>'fee')::bigint, p.id)
    returning id into v_day;
    perform core.morning_put_lines(v_day, p.change->'lines', p.id);
  elsif p.kind = 'extra_items' then
    select id into v_day from public.morning_days where id = (p.change->>'day_id')::uuid and status = 'planned' and on_date >= v_open;
    if v_day is null then
      v_day := core.morning_next_open_day(b.id, v_open, p.id);
      v_note := format('Paid after the cut-off: the items come on %s.', to_char((select on_date from public.morning_days where id = v_day), 'Dy DD Mon'));
    end if;
    perform core.morning_put_lines(v_day, p.change->'lines', p.id);
  end if;
  update public.morning_payments set applied_at = now(), applied_note = v_note, updated_at = now() where id = p.id;
  update public.morning_bookings set status = 'active', ended_at = null, updated_at = now() where id = b.id and status = 'ended';
end;
$$;

-- The booking's next open morning; when none is left, an extra morning (no fee) on the first free date.
create or replace function core.morning_next_open_day(p_booking_id uuid, p_open date, p_payment_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v uuid;
begin
  select id into v from public.morning_days where booking_id = p_booking_id and status = 'planned' and on_date >= p_open order by on_date limit 1;
  if v is null then
    insert into public.morning_days (booking_id, on_date, kind, fee, payment_id)
    values (p_booking_id, core.morning_free_date(p_booking_id, p_open), 'extra', 0, p_payment_id) returning id into v;
  end if;
  return v;
end;
$$;

-- A booking as the customer's screens show it (the calendar, Account > Morning deliveries).
create or replace function core.morning_booking_json(b public.morning_bookings, p_open date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'store_id', b.store_id,
    'store', (select name from public.stores where id = b.store_id),
    'address', jsonb_build_object('line1', b.address_snapshot->>'line1', 'line2', b.address_snapshot->>'line2', 'recipient_name', b.address_snapshot->>'recipient_name'),
    'pattern', to_jsonb(b.pattern), 'deliveries', b.deliveries, 'first_booking', b.first_booking,
    'each_morning', b.each_morning, 'fee_per_morning', b.fee_per_morning, 'free_reason', b.free_reason, 'total', b.total,
    'paid_at', b.paid_at, 'created_at', b.created_at, 'open_from', p_open,
    'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label, 'image_url', i.image_url,
                                                           'unit_price', i.unit_price, 'quantity', i.quantity) order by i.name)
                         from public.morning_booking_items i where i.booking_id = b.id), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', d.id, 'on_date', d.on_date, 'kind', d.kind, 'status', d.status, 'moved_from', d.moved_from, 'fee', d.fee,
                         'order_id', d.order_id, 'order_number', o.order_number, 'delivered_at', o.delivered_at, 'photo_path', d.photo_path, 'photo_at', d.photo_at,
                         'rider', (select split_part(coalesce(pr.full_name, ''), ' ', 1) from public.profiles pr where pr.id = o.rider_id),
                         'changeable', d.status = 'planned' and d.on_date >= p_open and b.status = 'active',
                         'closes_at', core.morning_closes_at(d.on_date),
                         'value', (select coalesce(sum(x.quantity * x.unit_price), 0) from public.morning_day_items x where x.day_id = d.id),
                         'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', y.product_id, 'name', pr.name, 'quantity', y.q) order by pr.name), '[]'::jsonb)
                                     from (select x.product_id, sum(x.quantity)::int as q from public.morning_day_items x where x.day_id = d.id group by x.product_id) y
                                     join public.products pr on pr.id = y.product_id),
                         'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount', r.amount, 'destination', r.destination, 'at', r.created_at,
                                                                                   'items', (select string_agg(oi.name, ', ') from jsonb_array_elements(r.items) e
                                                                                              join public.order_items oi on oi.id = (e->>'order_item_id')::uuid))), '[]'::jsonb)
                                       from public.support_refunds r where r.order_id = d.order_id and d.order_id is not null))
                       order by d.on_date, d.created_at)
                  from public.morning_days d left join public.orders o on o.id = d.order_id where d.booking_id = b.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'amount', p.amount, 'status', p.status, 'paid_at', p.paid_at,
                                                              'method', p.method, 'note', p.applied_note) order by p.created_at)
                            from public.morning_payments p where p.booking_id = b.id and p.status <> 'expired'), '[]'::jsonb),
    'done', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status in ('delivered', 'not_reached')),
    'to_come', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status in ('planned', 'made')),
    'last_date', (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'));
$$;

create or replace function public.morning_my_bookings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := core.morning_require_user();
  v_open date := core.morning_open_from(now());
begin
  return jsonb_build_object(
    'open_from', v_open, 'cutoff', to_char((core.morning_settings()).cutoff, 'HH24:MI'),
    'window_from', to_char((core.morning_settings()).window_from, 'HH24:MI'), 'window_to', to_char((core.morning_settings()).window_to, 'HH24:MI'),
    'first_booking', core.morning_first_booking(v_user),
    'bookings', coalesce((select jsonb_agg(core.morning_booking_json(b, v_open) order by (b.status = 'active') desc, b.created_at desc)
                            from public.morning_bookings b where b.user_id = v_user and b.status <> 'expired'), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Payments (the morning-pay function and the Cashfree webhook, with the service key)
-- ---------------------------------------------------------------------------------------------
create or replace function public.morning_payment_checkout(p_payment_id uuid, p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.morning_payments%rowtype;
begin
  select * into p from public.morning_payments where id = p_payment_id and user_id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object('payment_id', p.id, 'kind', p.kind, 'amount', p.amount, 'status', p.status,
    'booking_number', (select booking_number from public.morning_bookings where id = p.booking_id),
    'attempts', coalesce((select jsonb_agg(jsonb_build_object('provider_order_id', a.provider_order_id, 'amount', a.amount, 'status', a.status) order by a.created_at)
                            from public.morning_payment_attempts a where a.payment_id = p.id), '[]'::jsonb));
end;
$$;

create or replace function public.attach_morning_payment(p_payment_id uuid, p_provider_order_id text, p_amount bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.morning_payments where id = p_payment_id and status = 'created') then
    raise exception 'NOT_PAYABLE' using errcode = 'P0001';
  end if;
  insert into public.morning_payment_attempts (provider_order_id, payment_id, amount) values (p_provider_order_id, p_payment_id, p_amount)
  on conflict (provider_order_id) do nothing;
end;
$$;

-- A successful Cashfree payment, once: the payment is captured and its change applied. A payment
-- for a booking that had expired brings it back (its mornings from the first open one).
create or replace function public.confirm_morning_payment(p_provider_order_id text, p_provider_payment_id text, p_amount bigint,
                                                          p_method public.payment_method, p_raw jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  a public.morning_payment_attempts%rowtype;
  p public.morning_payments%rowtype;
begin
  select * into a from public.morning_payment_attempts where provider_order_id = p_provider_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into p from public.morning_payments where id = a.payment_id for update;
  if p.status = 'captured' then
    return case when p.provider_payment_id = p_provider_payment_id then 'captured' else 'already_paid' end;
  end if;
  if p_amount is not null and p_amount <> a.amount then
    raise exception 'AMOUNT_MISMATCH' using errcode = 'P0001';
  end if;
  update public.morning_payment_attempts set status = 'captured' where provider_order_id = a.provider_order_id;
  update public.morning_payments
     set status = 'captured', provider_order_id = a.provider_order_id, provider_payment_id = p_provider_payment_id,
         method = coalesce(p_method, 'upi'), raw = p_raw, paid_at = now(), updated_at = now()
   where id = p.id;
  perform core.morning_apply(p.id, now());
  return 'captured';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Nightly: the next morning's orders, the doors in order, the rounds
-- ---------------------------------------------------------------------------------------------
-- The doors of a store's morning in order: nearest first from the store, then nearest from each
-- door (straight line; morning-route puts them in road order when the road map answers), cut into
-- rounds of doors_per_round with bag labels M-01, M-02, ...
create or replace function core.morning_order_doors(p_store_id uuid, p_day date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.stores%rowtype;
  v_per integer := (core.morning_settings()).doors_per_round;
  v_lat double precision;
  v_lng double precision;
  v_next uuid;
  v_n integer := 0;
begin
  select * into s from public.stores where id = p_store_id;
  v_lat := s.lat;
  v_lng := s.lng;
  update public.morning_days d set seq = null from public.morning_bookings b
   where b.id = d.booking_id and b.store_id = p_store_id and d.on_date = p_day and d.order_id is not null;
  loop
    select d.id into v_next
      from public.morning_days d join public.orders o on o.id = d.order_id
     where o.store_id = p_store_id and d.on_date = p_day and d.seq is null
     order by (coalesce(core.order_lat(o), v_lat) - v_lat) ^ 2 + ((coalesce(core.order_lng(o), v_lng) - v_lng) * cos(radians(v_lat))) ^ 2, o.order_number
     limit 1;
    exit when v_next is null;
    v_n := v_n + 1;
    update public.morning_days set seq = v_n, round = (v_n - 1) / v_per + 1, bag = 'M-' || lpad(v_n::text, 2, '0') where id = v_next;
    select core.order_lat(o), core.order_lng(o) into v_lat, v_lng from public.orders o join public.morning_days d on d.order_id = o.id where d.id = v_next;
    v_lat := coalesce(v_lat, s.lat);
    v_lng := coalesce(v_lng, s.lng);
  end loop;
  return v_n;
end;
$$;

-- Makes the orders of one morning from the planned days of active bookings (idempotent: a day is
-- made once). Each order: channel 'morning', accepted (paid), the window as its slot, the stock held
-- as any order, and one payments row per booking payment it draws on (Cashfree, captured), so the
-- support refund path sends a missing item's money back to where it came from.
create or replace function core.morning_make_orders(p_day date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  d record;
  v_order uuid;
  v_subtotal bigint;
  v_total bigint;
  v_method public.payment_method;
  v_n integer := 0;
  v_store uuid;
  v_start timestamptz := (p_day::timestamp + s.window_from) at time zone 'Asia/Kolkata';
  v_end timestamptz := (p_day::timestamp + s.window_to) at time zone 'Asia/Kolkata';
  r record;
  v_k integer;
begin
  -- Made at night, whatever the store's own hours.
  perform set_config('ration.any_hours', 'on', true);
  for d in
    select x.*, b.user_id, b.store_id, b.address_snapshot, b.booking_number
      from public.morning_days x join public.morning_bookings b on b.id = x.booking_id
     where x.on_date = p_day and x.status = 'planned' and b.status = 'active'
     order by b.store_id, x.id
     for update of x
  loop
    select coalesce(sum(quantity * unit_price), 0) into v_subtotal from public.morning_day_items where day_id = d.id;
    continue when v_subtotal = 0;
    v_total := v_subtotal + d.fee;
    select coalesce((select method from public.morning_payments where id = d.payment_id),
                    (select method from public.morning_payments where booking_id = d.booking_id and status = 'captured' and method is not null order by paid_at limit 1),
                    'upi') into v_method;
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee, handling_fee,
                               small_order_fee, bag_fee, carry_bags, tip, total, promised_at, slot_start, slot_end, channel)
    values (d.user_id, d.store_id, d.address_snapshot, 'accepted', v_method, v_subtotal, 0, d.fee, 0, 0, 0, true, 0, v_total,
            v_end, v_start, v_end, 'morning')
    returning id into v_order;
    insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
    select v_order, p.id, p.name, p.unit_label, p.images[1], x.q, x.unit_price, p.mrp, x.q * x.unit_price
      from (select product_id, unit_price, sum(quantity)::int as q from public.morning_day_items where day_id = d.id group by product_id, unit_price) x
      join public.products p on p.id = x.product_id;
    -- Held for the morning, as an order holds stock (it may go below what is on the shelf tonight:
    -- the suppliers deliver at 5 am; the pick list shows what is short).
    update public.inventory i set reserved = i.reserved + x.q
      from (select product_id, sum(quantity)::int as q from public.morning_day_items where day_id = d.id group by product_id) x
     where i.store_id = d.store_id and i.product_id = x.product_id;
    -- Its share of each booking payment: the items each paid for, the fee with the payment that paid the morning.
    -- In the order they were paid (the booking first), which is the order a refund takes them in.
    v_k := 0;
    for r in
      select mp.id, mp.provider_order_id, mp.provider_payment_id, mp.method,
             coalesce((select sum(i.quantity * i.unit_price) from public.morning_day_items i where i.day_id = d.id and i.payment_id = mp.id), 0)
             + case when mp.id = d.payment_id then d.fee else 0 end as share
        from public.morning_payments mp
       where mp.booking_id = d.booking_id and mp.status = 'captured'
       order by mp.kind = 'booking' desc, mp.paid_at, mp.id
    loop
      continue when r.share <= 0;
      v_k := v_k + 1;
      insert into public.payments (order_id, provider, provider_order_id, provider_payment_id, method, amount, status, raw, created_at)
      values (v_order, 'cashfree', r.provider_order_id, r.provider_payment_id || '/' || (select order_number from public.orders where id = v_order),
              coalesce(r.method, v_method), r.share, 'captured', jsonb_build_object('morning_payment_id', r.id, 'booking', d.booking_number),
              now() + make_interval(secs => v_k / 1000000.0));
    end loop;
    update public.morning_days set status = 'made', order_id = v_order where id = d.id;
    perform public.append_order_event(v_order, 'accepted', format('Morning delivery from booking %s (paid upfront)', d.booking_number), null);
    v_n := v_n + 1;
  end loop;
  for v_store in select distinct o.store_id from public.morning_days x join public.orders o on o.id = x.order_id where x.on_date = p_day loop
    if not exists (select 1 from public.morning_days x join public.orders o on o.id = x.order_id
                    where x.on_date = p_day and o.store_id = v_store and o.rider_id is not null) then
      perform core.morning_order_doors(v_store, p_day);
    end if;
  end loop;
  return v_n;
end;
$$;

-- A morning order moving on: its day follows (delivered).
create or replace function core.morning_orders_follow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'delivered' then
    update public.morning_days set status = 'delivered' where order_id = new.id and status in ('made', 'not_reached');
  end if;
  return null;
end;
$$;
revoke execute on function core.morning_orders_follow() from public, anon, authenticated, service_role;
create trigger orders_morning_follow after update of status on public.orders
  for each row when (new.channel = 'morning' and old.status is distinct from new.status) execute function core.morning_orders_follow();

-- Sends the road-ordering job (morning-route) when the functions are set up.
create or replace function core.kick_morning_route(p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return;
  end if;
  perform net.http_post(url := v_url || '/morning-route', body := jsonb_build_object('day', p_day),
                        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
                        timeout_milliseconds := 60000);
end;
$$;

-- What morning-route needs: each store's doors of a morning (pins only) while no round is taken.
create or replace function public.morning_route_input(p_day date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('store_id', s.id, 'lat', s.lat, 'lng', s.lng, 'doors', x.doors)), '[]'::jsonb)
    from (select o.store_id, jsonb_agg(jsonb_build_object('order_id', o.id, 'lat', core.order_lat(o), 'lng', core.order_lng(o)) order by d.seq) as doors
            from public.morning_days d join public.orders o on o.id = d.order_id
           where d.on_date = p_day and core.order_lat(o) is not null
           group by o.store_id
          having bool_and(o.rider_id is null)) x
    join public.stores s on s.id = x.store_id;
$$;

-- Saves the road order of a store's doors (morning-route), while no round is taken.
create or replace function public.morning_route_save(p_day date, p_store_id uuid, p_order_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_per integer := (core.morning_settings()).doors_per_round;
  i integer;
  v_n integer := 0;
begin
  if exists (select 1 from public.morning_days d join public.orders o on o.id = d.order_id
              where d.on_date = p_day and o.store_id = p_store_id and o.rider_id is not null) then
    return 0;
  end if;
  update public.morning_days d set seq = null from public.orders o
   where o.id = d.order_id and d.on_date = p_day and o.store_id = p_store_id and o.id = any (p_order_ids);
  for i in 1 .. coalesce(cardinality(p_order_ids), 0) loop
    update public.morning_days d set seq = v_n + 1, round = v_n / v_per + 1, bag = 'M-' || lpad((v_n + 1)::text, 2, '0')
      from public.orders o where o.id = d.order_id and d.on_date = p_day and o.store_id = p_store_id and o.id = p_order_ids[i] and d.seq is null;
    if found then v_n := v_n + 1; end if;
  end loop;
  -- Doors the road map left out (no pin) go last.
  update public.morning_days d set seq = x.n, round = (x.n - 1) / v_per + 1, bag = 'M-' || lpad(x.n::text, 2, '0')
    from (select d2.id, v_n + row_number() over (order by o.order_number) as n
            from public.morning_days d2 join public.orders o on o.id = d2.order_id
           where d2.on_date = p_day and o.store_id = p_store_id and d2.seq is null) x
   where d.id = x.id;
  return v_n;
end;
$$;

-- "Your morning deliveries end on Friday. Book the next ones anytime." (a message the customer
-- waits for: their booking ends), sent once, two days before the last delivery.
create or replace function core.morning_end_messages(p_today date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  b record;
  v_n integer := 0;
begin
  if not (core.morning_settings()).end_message_on then
    return 0;
  end if;
  for b in
    select x.id, x.user_id, max(d.on_date) as last_date
      from public.morning_bookings x join public.morning_days d on d.booking_id = x.id and d.status <> 'skipped'
     where x.status = 'active' and x.end_message_at is null
     group by x.id, x.user_id
    having max(d.on_date) = p_today + 2
  loop
    update public.morning_bookings set end_message_at = now() where id = b.id;
    perform core.notify_post(jsonb_build_object('type', 'MORNING', 'kind', 'ends', 'record',
      jsonb_build_object('booking_id', b.id, 'user_id', b.user_id, 'day_name', trim(to_char(b.last_date, 'Day')))));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Every 5 minutes: after "made at", tomorrow's orders (and once more early in the morning, should
-- the evening run have been missed); the message before the last delivery; bookings never paid
-- expire after a day; bookings with nothing left end.
create or replace function core.run_morning_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_made integer := 0;
  v_msgs integer := 0;
begin
  if v_time >= s.make_at then
    v_made := core.morning_make_orders(v_today + 1);
    if v_made > 0 then
      perform core.kick_morning_route(v_today + 1);
    end if;
  elsif v_time < s.window_from then
    v_made := core.morning_make_orders(v_today);
  end if;
  if v_time >= s.make_at then
    v_msgs := core.morning_end_messages(v_today);
  end if;
  update public.morning_bookings set status = 'expired', updated_at = now() where status = 'pending_payment' and created_at < p_now - interval '1 day';
  update public.morning_payments set status = 'expired', updated_at = now() where status = 'created' and created_at < p_now - interval '1 day';
  update public.morning_bookings b set status = 'ended', ended_at = p_now, updated_at = now()
   where b.status = 'active' and not exists (select 1 from public.morning_days d where d.booking_id = b.id and d.status in ('planned', 'made'));
  return jsonb_build_object('made', v_made, 'messages', v_msgs);
end;
$$;

create or replace function public.run_morning_jobs()
returns jsonb language sql security definer set search_path = public as $$
  select core.run_morning_jobs(now());
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-morning-jobs', '*/5 * * * *', 'select public.run_morning_jobs()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 8. The Console: bookings per store, the settings, the list of items, the pick list
-- ---------------------------------------------------------------------------------------------
-- Stores the caller may see: admins all dark stores (and any with bookings), staff their own.
create or replace function core.morning_my_stores()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id order by s.name), '{}') from public.stores s
   where (s.kind = 'dark_store' or exists (select 1 from public.morning_bookings b where b.store_id = s.id))
     and (public.is_admin() or (public.current_role() = 'store_staff' and public.is_store_member(s.id)));
$$;

create or replace function public.admin_morning_view(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
  v_stores uuid[];
  v_today date := core.ist_today();
  v_tomorrow date := core.ist_today() + 1;
  s public.morning_settings := core.morning_settings();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_stores := array(select x from unnest(core.morning_my_stores()) x where p_store_id is null or x = p_store_id);
  return jsonb_build_object(
    'today', v_today, 'tomorrow', v_tomorrow, 'admin', v_admin,
    'settings', jsonb_build_object('window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
                                   'cutoff', to_char(s.cutoff, 'HH24:MI'), 'make_at', to_char(s.make_at, 'HH24:MI')),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'code', st.code, 'on', st.id = any (s.store_ids)) order by st.name), '[]'::jsonb)
                 from public.stores st where st.id = any (core.morning_my_stores())),
    'stats', jsonb_build_object(
      'active', (select count(*) from public.morning_bookings b where b.store_id = any (v_stores) and b.status = 'active'),
      'doors_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                          where b.store_id = any (v_stores) and b.status = 'active' and d.on_date = v_tomorrow and d.status in ('planned', 'made')),
      'skipped_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                            where b.store_id = any (v_stores) and d.on_date = v_tomorrow and d.status = 'skipped'),
      'to_deliver', (select coalesce(sum(d.fee + (select coalesce(sum(i.quantity * i.unit_price), 0) from public.morning_day_items i where i.day_id = d.id)), 0)
                       from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                      where b.store_id = any (v_stores) and b.status = 'active' and d.status in ('planned', 'made')),
      'ending_soon', (select count(*) from public.morning_bookings b where b.store_id = any (v_stores) and b.status = 'active'
                        and (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped') <= v_today + 2),
      'refunds_7d', (select count(*) from public.support_refunds r join public.orders o on o.id = r.order_id
                      where o.channel = 'morning' and o.store_id = any (v_stores) and r.created_at > now() - interval '7 days'),
      'refunds_7d_amount', (select coalesce(sum(r.amount), 0) from public.support_refunds r join public.orders o on o.id = r.order_id
                             where o.channel = 'morning' and o.store_id = any (v_stores) and r.created_at > now() - interval '7 days')),
    'bookings', (select coalesce(jsonb_agg(x.j order by x.active desc, x.created_at desc), '[]'::jsonb) from (
       select b.status = 'active' as active, b.created_at, jsonb_build_object(
         'id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'store_id', b.store_id, 'store', st.name,
         'customer', nullif(split_part(coalesce(pr.full_name, ''), ' ', 1), ''), 'user_id', case when v_admin then b.user_id end,
         'phone', case when v_admin then pr.phone end, 'area', b.address_snapshot->>'line2',
         'pattern', to_jsonb(b.pattern), 'deliveries', b.deliveries,
         'done', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status in ('delivered', 'not_reached')),
         'all', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'),
         'next', (select min(on_date) from public.morning_days d where d.booking_id = b.id and d.status in ('planned', 'made')),
         'next_skipped', exists (select 1 from public.morning_days d where d.booking_id = b.id and d.on_date = v_tomorrow and d.status = 'skipped'),
         'last', (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'),
         'each_morning', b.each_morning, 'fee_per_morning', b.fee_per_morning, 'free_reason', b.free_reason,
         'paid', (select coalesce(sum(p.amount), 0) from public.morning_payments p where p.booking_id = b.id and p.status = 'captured'),
         'created_at', b.created_at) as j
         from public.morning_bookings b join public.stores st on st.id = b.store_id join public.profiles pr on pr.id = b.user_id
        where b.store_id = any (v_stores) and b.status <> 'expired'
        order by b.status = 'active' desc, b.created_at desc limit 1000) x),
    'per_store', (select coalesce(jsonb_agg(jsonb_build_object(
        'store_id', st.id, 'store', st.name,
        'active', (select count(*) from public.morning_bookings b where b.store_id = st.id and b.status = 'active'),
        'doors_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                            where b.store_id = st.id and b.status = 'active' and d.on_date = v_tomorrow and d.status in ('planned', 'made')),
        'rounds_tomorrow', (select count(distinct d.round) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                             where b.store_id = st.id and d.on_date = v_tomorrow and d.round is not null),
        'riders_tomorrow', (select count(distinct o.rider_id) from public.morning_days d join public.orders o on o.id = d.order_id
                             where o.store_id = st.id and d.on_date = v_tomorrow and o.rider_id is not null),
        -- Free delivery from (the break-even customers see), and whether costs, the override or the estimate made it.
        'break_even', (core.morning_break_even(st.id)->>'break_even')::bigint,
        'break_even_source', core.morning_break_even(st.id)->>'source') order by st.name), '[]'::jsonb)
        from public.stores st where st.id = any (v_stores)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', m.product_id, 'name', p.name, 'unit_label', p.unit_label, 'price', p.price,
                                                            'active', p.is_active,
                                                            'bookings', (select count(*) from public.morning_booking_items bi join public.morning_bookings b on b.id = bi.booking_id
                                                                          where bi.product_id = m.product_id and b.status = 'active' and b.store_id = any (v_stores)))
                                        order by m.sort, p.name), '[]'::jsonb)
                from public.morning_items m join public.products p on p.id = m.product_id));
end;
$$;

create or replace function public.admin_morning_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object('window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
    'cutoff', to_char(s.cutoff, 'HH24:MI'), 'make_at', to_char(s.make_at, 'HH24:MI'), 'store_ids', to_jsonb(s.store_ids),
    'end_message_on', s.end_message_on, 'doors_per_round', s.doors_per_round, 'unknown_cost_margin_pct', s.unknown_cost_margin_pct,
    'updated_at', s.updated_at, 'updated_by_name', (select coalesce(full_name, phone) from public.profiles where id = s.updated_by),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'code', st.code, 'on', st.id = any (s.store_ids)) order by st.name), '[]'::jsonb)
                 from public.stores st where st.kind = 'dark_store'),
    'items', (select count(*) from public.morning_items));
end;
$$;

create or replace function public.admin_set_morning_settings(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  v_stores uuid[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_settings ? 'store_ids' then
    v_stores := array(select jsonb_array_elements_text(p_settings->'store_ids')::uuid);
    if exists (select 1 from unnest(v_stores) x where not exists (select 1 from public.stores st where st.id = x and st.kind = 'dark_store')) then
      raise exception 'BAD_SETTINGS' using errcode = 'P0001';
    end if;
  end if;
  begin
    update public.morning_settings set
      window_from = coalesce((p_settings->>'window_from')::time, s.window_from),
      window_to = coalesce((p_settings->>'window_to')::time, s.window_to),
      cutoff = coalesce((p_settings->>'cutoff')::time, s.cutoff),
      make_at = coalesce((p_settings->>'make_at')::time, s.make_at),
      store_ids = coalesce(v_stores, s.store_ids),
      end_message_on = coalesce((p_settings->>'end_message_on')::boolean, s.end_message_on),
      doors_per_round = coalesce((p_settings->>'doors_per_round')::integer, s.doors_per_round),
      unknown_cost_margin_pct = coalesce((p_settings->>'unknown_cost_margin_pct')::numeric, s.unknown_cost_margin_pct),
      updated_at = now(), updated_by = auth.uid()
    where id;
  exception when check_violation or invalid_datetime_format or invalid_text_representation or datetime_field_overflow then
    raise exception 'BAD_SETTINGS' using errcode = 'P0001';
  end;
  return public.admin_morning_settings();
end;
$$;

-- Adds (p_on) or removes a product from the morning list (the same at every store).
create or replace function public.admin_morning_set_item(p_product_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on then
    insert into public.morning_items (product_id, name, sort, added_by)
    select p.id, p.name, coalesce((select max(sort) from public.morning_items), 0) + 10, auth.uid() from public.products p where p.id = p_product_id
    on conflict do nothing;
    if not found and not exists (select 1 from public.morning_items where product_id = p_product_id) then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  else
    delete from public.morning_items where product_id = p_product_id;
  end if;
end;
$$;

-- Tomorrow's (or any day's) morning pick list for a store: what to pack against the stock now, and
-- the bags by round and door (first names and the door only, as on the rider's screen).
create or replace function public.staff_morning_pick_list(p_day date, p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  v_made boolean;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_made := exists (select 1 from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                     where b.store_id = p_store_id and d.on_date = p_day and d.order_id is not null);
  return jsonb_build_object(
    'day', p_day, 'store_id', p_store_id, 'store', (select name from public.stores where id = p_store_id), 'made', v_made,
    'make_at', to_char(s.make_at, 'HH24:MI'), 'cutoff', to_char(s.cutoff, 'HH24:MI'), 'window_from', to_char(s.window_from, 'HH24:MI'),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name) order by st.name), '[]'::jsonb) from public.stores st where st.id = any (core.morning_my_stores())),
    -- Before the orders are made: what the bookings hold so far (it can still change until the cut-off).
    'totals', (select coalesce(jsonb_agg(jsonb_build_object('product_id', t.product_id, 'name', p.name, 'unit_label', p.unit_label, 'to_pack', t.q,
                                                             'in_stock', coalesce(i.quantity, 0), 'short', greatest(0, t.q - coalesce(i.quantity, 0))) order by p.name), '[]'::jsonb)
                 from (select x.product_id, sum(x.q)::int as q from (
                         select oi.product_id, oi.quantity as q from public.morning_days d join public.orders o on o.id = d.order_id join public.order_items oi on oi.order_id = o.id
                          where v_made and o.store_id = p_store_id and d.on_date = p_day and o.status <> 'cancelled'
                         union all
                         select di.product_id, di.quantity from public.morning_days d join public.morning_bookings b on b.id = d.booking_id join public.morning_day_items di on di.day_id = d.id
                          where not v_made and b.store_id = p_store_id and b.status = 'active' and d.on_date = p_day and d.status = 'planned') x
                       group by x.product_id) t
                 join public.products p on p.id = t.product_id
                 left join public.inventory i on i.store_id = p_store_id and i.product_id = t.product_id),
    'doors', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
               where b.store_id = p_store_id and d.on_date = p_day and d.status in ('planned', 'made', 'delivered', 'not_reached')),
    'rounds', (select coalesce(jsonb_agg(r.j order by r.round), '[]'::jsonb) from (
       select d.round, jsonb_build_object('round', d.round,
         'riders', (select coalesce(jsonb_agg(distinct coalesce(split_part(rp.full_name, ' ', 1), 'Rider')), '[]'::jsonb)
                      from public.morning_days d2 join public.orders o2 on o2.id = d2.order_id join public.profiles rp on rp.id = o2.rider_id
                     where o2.store_id = p_store_id and d2.on_date = p_day and d2.round = d.round),
         'doors', jsonb_agg(jsonb_build_object(
            'seq', d.seq, 'bag', d.bag, 'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'day_status', d.status,
            'for', coalesce(nullif(split_part(coalesce(o.address_snapshot->>'recipient_name', pr.full_name, ''), ' ', 1), ''), 'Customer'),
            'door', concat_ws(', ', o.address_snapshot->>'line1', o.address_snapshot->>'line2'),
            'booking_number', b.booking_number, 'photo', d.photo_path is not null,
            'items', (select jsonb_agg(jsonb_build_object('order_item_id', oi.id, 'name', oi.name, 'quantity', oi.quantity,
                                                          'refunded', coalesce((select sum((e->>'quantity')::int) from public.support_refunds sr, jsonb_array_elements(sr.items) e
                                                                                 where sr.order_id = o.id and (e->>'order_item_id')::uuid = oi.id), 0)) order by oi.name)
                        from public.order_items oi where oi.order_id = o.id)) order by d.seq)) as j
         from public.morning_days d join public.orders o on o.id = d.order_id join public.morning_bookings b on b.id = d.booking_id
         join public.profiles pr on pr.id = o.user_id
        where o.store_id = p_store_id and d.on_date = p_day and d.round is not null
        group by d.round) r));
end;
$$;

-- A missing item at packing: through support (the support refund path), to source, for that item
-- and that morning. A help request is opened on the order with the item, paid at once back to how
-- the customer paid, and the customer reads one clear line on it.
create or replace function public.staff_morning_missing(p_order_item_id uuid, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select x from public.support_settings x);
  v_done integer;
  v_amount bigint;
  v_ticket uuid;
  v_number text;
  v_refund uuid;
  v_items jsonb;
  v_day date;
begin
  select * into i from public.order_items where id = p_order_item_id;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null or o.channel <> 'morning' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status in ('cancelled', 'refunded') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  select coalesce(sum((e->>'quantity')::int), 0) into v_done from public.support_refunds r, jsonb_array_elements(r.items) e
   where r.order_id = o.id and (e->>'order_item_id')::uuid = i.id;
  if p_quantity is null or p_quantity < 1 or p_quantity > i.quantity - v_done then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  v_amount := i.unit_price * p_quantity;
  v_items := jsonb_build_array(jsonb_build_object('order_item_id', i.id, 'quantity', p_quantity));
  select on_date into v_day from public.morning_days where order_id = o.id;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, source, refund_preference, first_response_due, created_by)
  values (core.next_document_number(coalesce(o.brand_id, public.default_brand_id()), 'ticket'), o.user_id, o.id, 'missing_item', 'app', 'original',
          now() + make_interval(mins => coalesce(v_settings.first_response_minutes, 30)), auth.uid())
  returning id, ticket_number into v_ticket, v_number;
  insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (v_ticket, i.id, p_quantity);
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (v_ticket, auth.uid(), 'system',
          format('%s%s was not in your morning bag on %s. ₹%s is on its way back to how you paid.',
                 i.name, case when p_quantity > 1 then format(' (%s of them)', p_quantity) else '' end,
                 trim(to_char(coalesce(v_day, core.ist_today()), 'Dy DD Mon')), public.rupees_text(v_amount)), false),
         (v_ticket, auth.uid(), 'system', 'Marked missing by the store on the morning pick list; refunded to source through support.', true);
  perform public.support_log(v_ticket, 'opened', jsonb_build_object('source', 'morning_pick_list', 'category', 'missing_item'));
  v_refund := public.pay_support_refund(v_ticket, v_amount, 'original', v_items, null, null);
  update public.support_tickets set status = 'resolved' where id = v_ticket;
  perform public.append_order_event(o.id, o.status, format('%s × %s missing: ₹%s back to source (help request %s)', i.name, p_quantity, public.rupees_text(v_amount), v_number), auth.uid());
  return jsonb_build_object('ticket_id', v_ticket, 'ticket_number', v_number, 'amount', v_amount, 'support_refund_id', v_refund);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. The delivery app: the morning rounds, taking one, starting it, each door
-- ---------------------------------------------------------------------------------------------
create or replace function core.morning_require_rider()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- Today's and tomorrow's rounds at the stores the rider works for: counts only until a round is
-- theirs (the doors then come through the orders, as any delivery).
create or replace function public.rider_morning_rounds()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := core.ist_today();
  s public.morning_settings := core.morning_settings();
begin
  perform core.morning_require_rider();
  return jsonb_build_object('today', v_today, 'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
    'rounds', (select coalesce(jsonb_agg(x.j order by x.on_date, x.store, x.round), '[]'::jsonb) from (
      select d.on_date, st.name as store, d.round, jsonb_build_object(
        'store_id', st.id, 'store', st.name, 'store_lat', st.lat, 'store_lng', st.lng, 'day', d.on_date, 'round', d.round,
        'doors', count(*), 'done', count(*) filter (where d.status in ('delivered', 'not_reached')),
        'mine', count(*) filter (where o.rider_id = auth.uid()), 'free', count(*) filter (where o.rider_id is null),
        'taken_by', (select string_agg(distinct split_part(coalesce(rp.full_name, 'Rider'), ' ', 1), ', ') from public.profiles rp
                      where rp.id = any (array_agg(o.rider_id)) and rp.id <> auth.uid()),
        'started', bool_or(o.status in ('picked_up', 'out_for_delivery', 'delivered') and o.rider_id = auth.uid())) as j
        from public.morning_days d join public.orders o on o.id = d.order_id join public.stores st on st.id = o.store_id
       where d.on_date between v_today and v_today + 1 and d.round is not null and o.status <> 'cancelled'
         and public.rider_serves_store(auth.uid(), st.id)
       group by d.on_date, st.id, st.name, st.lat, st.lng, d.round) x),
    -- The rider's own doors (to draw the round), in order.
    'doors', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'day', d.on_date,
                 'store_id', o.store_id, 'round', d.round, 'seq', d.seq, 'bag', d.bag, 'day_status', d.status, 'photo_at', d.photo_at,
                 'for', coalesce(nullif(split_part(coalesce(o.address_snapshot->>'recipient_name', pr.full_name, ''), ' ', 1), ''), 'Customer'),
                 'address', jsonb_build_object('line1', o.address_snapshot->>'line1', 'line2', o.address_snapshot->>'line2', 'landmark', o.address_snapshot->>'landmark',
                                               'pincode', o.address_snapshot->>'pincode', 'lat', core.order_lat(o), 'lng', core.order_lng(o)),
                 'items', (select string_agg(case when oi.quantity > 1 then oi.name || ' × ' || oi.quantity else oi.name end, ', ' order by oi.name)
                             from public.order_items oi where oi.order_id = o.id)) order by d.on_date, o.store_id, d.round, d.seq), '[]'::jsonb)
                from public.morning_days d join public.orders o on o.id = d.order_id join public.profiles pr on pr.id = o.user_id
               where o.rider_id = auth.uid() and d.on_date between v_today and v_today + 1 and o.status <> 'cancelled'));
end;
$$;

-- Takes a round: its doors nobody has yet become the rider's (assigning to oneself, a fixed rule).
create or replace function public.rider_take_morning_round(p_store_id uuid, p_day date, p_round integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
  v_id uuid;
begin
  perform core.morning_require_rider();
  if p_day not between core.ist_today() and core.ist_today() + 1 or not public.rider_serves_store(auth.uid(), p_store_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_n := 0;
  for v_id in select o.id from public.morning_days d join public.orders o on o.id = d.order_id
               where o.store_id = p_store_id and d.on_date = p_day and d.round = p_round and o.rider_id is null
                 and o.status in ('accepted', 'packing', 'ready')
               order by d.seq for update of o skip locked loop
    update public.orders set rider_id = auth.uid() where id = v_id;
    perform public.append_order_event(v_id, (select status from public.orders where id = v_id), format('Morning round %s taken by the rider', p_round), auth.uid());
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  return v_n;
end;
$$;

-- Starts the round on its morning: the rider's bags are picked up and on their way.
create or replace function public.rider_start_morning_round(p_store_id uuid, p_day date, p_round integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  perform core.morning_require_rider();
  if p_day <> core.ist_today() then
    raise exception 'NOT_TODAY' using errcode = 'P0001';
  end if;
  for v_id in select o.id from public.morning_days d join public.orders o on o.id = d.order_id
               where o.store_id = p_store_id and d.on_date = p_day and d.round = p_round and o.rider_id = auth.uid()
                 and o.status in ('accepted', 'packing', 'ready') order by d.seq loop
    perform public.advance_order(v_id, 'picked_up', auth.uid(), 'Morning round started');
    perform public.advance_order(v_id, 'out_for_delivery', auth.uid(), null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- A door done: the bag left at the door with the photo (in door-photos under the order's id).
create or replace function public.rider_morning_door(p_order_id uuid, p_photo_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  a record;
begin
  perform core.morning_require_rider();
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid() and channel = 'morning' and status = 'out_for_delivery' for update;
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_photo_path is null or split_part(p_photo_path, '/', 1) <> o.id::text or not core.door_photo_exists(p_photo_path) then
    raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  update public.morning_days set photo_path = p_photo_path, photo_at = now() where order_id = o.id;
  perform public.advance_order(o.id, 'delivered', auth.uid(), 'Left at the door with a photo');
  insert into public.order_door (order_id, rider_id, delivered_m) values (o.id, auth.uid(), a.distance_m)
  on conflict (order_id) do update set rider_id = excluded.rider_id, delivered_m = excluded.delivered_m, updated_at = now();
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m, note)
  values (o.id, 'delivered', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m, 'Morning delivery: photo at the door');
  return jsonb_build_object('delivered', true, 'distance_m', a.distance_m);
end;
$$;

-- The door could not be reached (gate locked, no entry): support gets an urgent ticket with where
-- and when; the bag comes back to the store.
create or replace function public.rider_morning_cant_reach(p_order_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  a record;
  v jsonb;
  v_note text := left(nullif(trim(p_note), ''), 300);
begin
  perform core.morning_require_rider();
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid() and channel = 'morning' and status = 'out_for_delivery' for update;
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  v := core.door_ticket(o,
         format('Morning delivery: the rider could not reach the door at %s (%s m from the pin)%s. The bag goes back to the store.',
                core.ist_time(now()), coalesce(a.distance_m::text, '?'), case when v_note is not null then ': ' || v_note else '' end),
         'Our rider could not reach your door this morning, so your bag went back to the store. Support will contact you about it.',
         jsonb_build_object('lat', a.lat, 'lng', a.lng, 'distance_m', a.distance_m, 'morning', true));
  update public.morning_days set status = 'not_reached' where order_id = o.id;
  perform public.append_order_event(o.id, o.status, 'Morning delivery: the rider could not reach the door' || coalesce(': ' || v_note, ''), auth.uid());
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  f record;
begin
  -- core: only through the functions above.
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'core' and (p.proname like 'morning%' or p.proname in ('door_photo_exists', 'kick_morning_route', 'run_morning_jobs')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
revoke execute on function public.orders_stamp_entity() from public, anon, authenticated, service_role;
-- Customers, staff, admins and riders (each function checks who is calling).
revoke execute on function public.morning_offer(uuid), public.morning_quote(uuid, jsonb, integer, smallint[], date),
  public.morning_book(uuid, jsonb, integer, smallint[], date, bigint), public.morning_my_bookings(), public.morning_skip(uuid),
  public.morning_switch_pattern(uuid, smallint[]), public.morning_change(uuid, text, jsonb),
  public.admin_morning_view(uuid), public.admin_morning_settings(), public.admin_set_morning_settings(jsonb), public.admin_morning_set_item(uuid, boolean),
  public.staff_morning_pick_list(date, uuid), public.staff_morning_missing(uuid, integer),
  public.rider_morning_rounds(), public.rider_take_morning_round(uuid, date, integer), public.rider_start_morning_round(uuid, date, integer),
  public.rider_morning_door(uuid, text), public.rider_morning_cant_reach(uuid, text) from public, anon;
grant execute on function public.morning_offer(uuid), public.morning_quote(uuid, jsonb, integer, smallint[], date),
  public.morning_book(uuid, jsonb, integer, smallint[], date, bigint), public.morning_my_bookings(), public.morning_skip(uuid),
  public.morning_switch_pattern(uuid, smallint[]), public.morning_change(uuid, text, jsonb),
  public.admin_morning_view(uuid), public.admin_morning_settings(), public.admin_set_morning_settings(jsonb), public.admin_morning_set_item(uuid, boolean),
  public.staff_morning_pick_list(date, uuid), public.staff_morning_missing(uuid, integer),
  public.rider_morning_rounds(), public.rider_take_morning_round(uuid, date, integer), public.rider_start_morning_round(uuid, date, integer),
  public.rider_morning_door(uuid, text), public.rider_morning_cant_reach(uuid, text) to authenticated;
-- The service key only (morning-pay, the Cashfree webhook, morning-route, the timed job).
revoke execute on function public.morning_payment_checkout(uuid, uuid), public.attach_morning_payment(uuid, text, bigint),
  public.confirm_morning_payment(text, text, bigint, public.payment_method, jsonb), public.run_morning_jobs(),
  public.morning_route_input(date), public.morning_route_save(date, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.morning_payment_checkout(uuid, uuid), public.attach_morning_payment(uuid, text, bigint),
  public.confirm_morning_payment(text, text, bigint, public.payment_method, jsonb), public.run_morning_jobs(),
  public.morning_route_input(date), public.morning_route_save(date, uuid, uuid[]) to service_role;

comment on table public.morning_bookings is 'Morning deliveries (0144): a customer''s booking of mornings, paid upfront (customer data: never pushed from the test system).';

-- ---------------------------------------------------------------------------------------------
-- 11. Morning orders go to riders by rounds, never one by one
-- ---------------------------------------------------------------------------------------------
-- orders_auto_assign_trigger and assign_waiting_orders (latest 0007), as they were, except that a
-- morning order is left alone (staff moving one to packing or ready must not offer that door to
-- the nearest rider: its round's rider takes it with the round).
create or replace function public.orders_auto_assign_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.rider_id is null and new.status in ('packing', 'ready') and new.status is distinct from old.status and new.channel is distinct from 'morning' then
    perform public.auto_assign_rider(new.id);
  end if;
  -- A finished delivery frees its rider for the next waiting order.
  if old.rider_id is not null and new.status in ('delivered', 'cancelled') and new.status is distinct from old.status then
    perform public.assign_waiting_orders();
  end if;
  return null;
end;
$$;

create or replace function public.assign_waiting_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_assigned integer := 0;
begin
  for v_id in
    select id from public.orders
    where rider_id is null and status in ('packing', 'ready') and channel <> 'morning'
    order by created_at
    limit 50
  loop
    if public.auto_assign_rider(v_id) is not null then
      v_assigned := v_assigned + 1;
    end if;
  end loop;
  return v_assigned;
end;
$$;
revoke execute on function public.assign_waiting_orders() from public, anon, authenticated;
revoke execute on function public.orders_auto_assign_trigger() from public, anon, authenticated;
