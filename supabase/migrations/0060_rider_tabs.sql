-- 0060: rider tabs. RATION's riders are paid in person by the company, from a tab per rider that
-- adds up as deliveries are allotted to them. No payment gateway and no automatic payout.
--
-- * Pay per delivery = a fixed amount per drop + a rate per km, never less than a minimum; two
--   kinds of rider: on their own bike or on RATION's bike (RATION pays the fuel). Starting rates
--   (paise; an admin changes them in Console 1 > Riders and tabs):
--     own bike      2500 per drop + 900 per km, minimum 3500
--     RATION's bike 2500 per drop + 300 per km, minimum 3000
--   km = the straight line from the location to the customer's pin x the road factor (1.4), one
--   decimal; the rate per km covers the ride back. The tip goes to the rider in full.
-- * A line goes on the rider's tab when an order is allotted to them (pending) and counts once the
--   order is delivered, or failed at the door (the rider rode there): earned. Moved to another
--   rider, the line moves; cancelled before delivery, or the order removed (a void in the test
--   system), it goes void. Each line keeps the bike kind and the rates in force when it was made,
--   so a rate change only reaches new deliveries; its km, tip and amount follow the order.
-- * No tab: a B2B shop's own delivery partners (store_members role 'delivery').
-- * The company records what it paid (cash, UPI or bank, on a date) and any bonus or deduction,
--   each under the admin who records it; an entry is cancelled, never deleted. Balance = earned +
--   bonuses - deductions - payments. Cash collected at the door is not on the tab: riders hand it
--   in (Cash and UPI page).
-- * Fixed rules the team sets (allowed automation, CLAUDE.md), not AI.
-- * Each system keeps its own rates, bike kinds, lines and payments (never pushed): orders a push
--   brings into production get their lines there (core.rider_tab_sync_orders, run by the push),
--   at production's rates. Tabs start now: open orders get their lines; deliveries before this
--   migration are not added (an admin can add them with a bonus entry).

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.rider_pay_rates (
  id boolean primary key default true check (id),
  own_per_drop bigint not null default 2500 check (own_per_drop between 0 and 100000),
  own_per_km bigint not null default 900 check (own_per_km between 0 and 100000),
  own_minimum bigint not null default 3500 check (own_minimum between 0 and 100000),
  company_per_drop bigint not null default 2500 check (company_per_drop between 0 and 100000),
  company_per_km bigint not null default 300 check (company_per_km between 0 and 100000),
  company_minimum bigint not null default 3000 check (company_minimum between 0 and 100000),
  road_factor numeric(3, 2) not null default 1.40 check (road_factor between 1 and 3),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.rider_pay_rates (id) values (true);

-- A rider's bike: their own unless an admin says RATION's.
create table public.rider_vehicles (
  rider_id uuid primary key references public.profiles (id) on delete cascade,
  vehicle text not null check (vehicle in ('own', 'company')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table public.rider_tab_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,                 -- no foreign key: the line outlives a void (test system)
  order_number text not null,
  rider_id uuid not null,                 -- people and stores without links: a push or pull that
  store_id uuid,                          -- replaces people leaves the tabs as they are
  status text not null check (status in ('pending', 'earned', 'void')),
  void_reason text check (void_reason in ('cancelled', 'reassigned', 'unassigned', 'order_removed', 'no_tab')),
  vehicle text not null check (vehicle in ('own', 'company')),
  rates jsonb not null,                   -- {per_drop, per_km, minimum, road_factor} when allotted
  km numeric(6, 1) not null default 0,
  drop_pay bigint not null default 0,
  km_pay bigint not null default 0,
  pay bigint not null default 0,          -- drop + km, at least the minimum
  tip bigint not null default 0,
  amount bigint not null default 0,       -- pay + tip
  allotted_at timestamptz not null default now(),
  earned_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (order_id, rider_id)
);
create unique index rider_tab_lines_live_idx on public.rider_tab_lines (order_id) where status <> 'void';
create index rider_tab_lines_rider_idx on public.rider_tab_lines (rider_id, coalesce(earned_at, allotted_at) desc);

create table public.rider_tab_entries (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null,
  kind text not null check (kind in ('payment', 'bonus', 'deduction')),
  amount bigint not null check (amount > 0 and amount <= 100000000),
  method text check (method in ('cash', 'upi', 'bank')),
  paid_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  note text check (char_length(note) <= 300),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  check ((kind = 'payment') = (method is not null)),
  check ((cancelled_at is null) = (cancelled_by is null))
);
create index rider_tab_entries_rider_idx on public.rider_tab_entries (rider_id, paid_on desc, created_at desc);

-- Read and written only through the functions below.
alter table public.rider_pay_rates enable row level security;
alter table public.rider_vehicles enable row level security;
alter table public.rider_tab_lines enable row level security;
alter table public.rider_tab_entries enable row level security;
revoke all on table public.rider_pay_rates, public.rider_vehicles, public.rider_tab_lines, public.rider_tab_entries
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Working out a line
-- ---------------------------------------------------------------------------------------------
-- Whether a rider has a tab: everyone but a B2B shop's own delivery partners.
create or replace function core.rider_has_tab(p_rider_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_rider_id is not null
     and exists (select 1 from public.profiles where id = p_rider_id)
     and not exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery');
$$;

-- The rates for a bike kind now, as a line keeps them.
create or replace function core.rider_rates_for(p_vehicle text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_vehicle = 'company'
           then jsonb_build_object('per_drop', r.company_per_drop, 'per_km', r.company_per_km, 'minimum', r.company_minimum, 'road_factor', r.road_factor)
           else jsonb_build_object('per_drop', r.own_per_drop, 'per_km', r.own_per_km, 'minimum', r.own_minimum, 'road_factor', r.road_factor) end
    from public.rider_pay_rates r where r.id;
$$;

create or replace function core.rider_vehicle_of(p_rider_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select vehicle from public.rider_vehicles where rider_id = p_rider_id), 'own');
$$;

-- An order's line as it should stand now: made on allotment, moved with the rider, earned on
-- delivery or a failed delivery, void when cancelled, unassigned or removed. Idempotent.
create or replace function core.rider_tab_sync(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_failed public.failed_deliveries%rowtype;
  v_rider uuid;
  v_state text;
  v_line public.rider_tab_lines%rowtype;
  v_vehicle text;
  v_rates jsonb;
  v_km numeric;
  v_drop bigint;
  v_kmpay bigint;
  v_pay bigint;
  v_store_lat double precision;
  v_store_lng double precision;
  v_lat double precision;
  v_lng double precision;
  v_earned timestamptz;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    update public.rider_tab_lines set status = 'void', void_reason = 'order_removed', updated_at = now()
     where order_id = p_order_id and status <> 'void';
    return;
  end if;
  select * into v_failed from public.failed_deliveries where order_id = p_order_id;
  v_rider := coalesce(v_order.rider_id, v_failed.rider_id);
  v_state := case
    when v_order.delivered_at is not null or v_order.status = 'delivered' or v_failed.order_id is not null then 'earned'
    when v_order.status in ('cancelled', 'refunded', 'pending_payment') then null
    else 'pending' end;

  -- Lines of anyone else go; with no rider, no tab or no delivery, every line goes.
  update public.rider_tab_lines
     set status = 'void', updated_at = now(),
         void_reason = case when v_rider is null then 'unassigned'
                            when rider_id <> v_rider then 'reassigned'
                            when v_state is null then 'cancelled'
                            else 'no_tab' end
   where order_id = p_order_id and status <> 'void'
     and (v_rider is null or rider_id <> v_rider or v_state is null or not core.rider_has_tab(v_rider));
  if v_rider is null or v_state is null or not core.rider_has_tab(v_rider) then
    return;
  end if;

  select * into v_line from public.rider_tab_lines where order_id = p_order_id and rider_id = v_rider;
  if found then
    v_vehicle := v_line.vehicle;
    v_rates := v_line.rates;
  else
    v_vehicle := core.rider_vehicle_of(v_rider);
    v_rates := core.rider_rates_for(v_vehicle);
  end if;

  select s.lat, s.lng into v_store_lat, v_store_lng from public.stores s where s.id = v_order.store_id;
  v_lat := case when v_order.address_snapshot->>'lat' ~ '^-?[0-9.]+$' then (v_order.address_snapshot->>'lat')::double precision end;
  v_lng := case when v_order.address_snapshot->>'lng' ~ '^-?[0-9.]+$' then (v_order.address_snapshot->>'lng')::double precision end;
  v_km := case when v_store_lat is null or v_lat is null or v_lng is null then 0
               else round((extensions.st_distance(extensions.st_point(v_store_lng, v_store_lat)::extensions.geography,
                                                  extensions.st_point(v_lng, v_lat)::extensions.geography) / 1000.0
                           * (v_rates->>'road_factor')::numeric)::numeric, 1) end;
  v_drop := (v_rates->>'per_drop')::bigint;
  v_kmpay := round((v_rates->>'per_km')::numeric * v_km)::bigint;
  v_pay := greatest((v_rates->>'minimum')::bigint, v_drop + v_kmpay);
  v_earned := case when v_state = 'earned'
                then coalesce(v_line.earned_at, v_order.delivered_at, v_failed.failed_at, now()) end;

  if v_line.id is null then
    insert into public.rider_tab_lines (order_id, order_number, rider_id, store_id, status, vehicle, rates, km, drop_pay, km_pay, pay, tip, amount, allotted_at, earned_at)
    values (v_order.id, v_order.order_number, v_rider, v_order.store_id, v_state, v_vehicle, v_rates, v_km, v_drop, v_kmpay, v_pay,
            greatest(v_order.tip, 0), v_pay + greatest(v_order.tip, 0), least(now(), coalesce(v_earned, now())), v_earned);
  else
    update public.rider_tab_lines
       set order_number = v_order.order_number, store_id = v_order.store_id, status = v_state, void_reason = null,
           km = v_km, drop_pay = v_drop, km_pay = v_kmpay, pay = v_pay, tip = greatest(v_order.tip, 0), amount = v_pay + greatest(v_order.tip, 0),
           earned_at = v_earned, updated_at = now()
     where id = v_line.id
       and (status, void_reason, km, pay, tip, earned_at, order_number, store_id)
           is distinct from (v_state, null::text, v_km, v_pay, greatest(v_order.tip, 0), v_earned, v_order.order_number, v_order.store_id);
  end if;
end;
$$;

-- Many orders at once (a push brings orders into production; null = every order with a rider),
-- and lines whose order is gone go void.
create or replace function core.rider_tab_sync_orders(p_order_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  for v_id in
    select id from public.orders where (p_order_ids is null and rider_id is not null) or id = any (p_order_ids)
    union
    select order_id from public.failed_deliveries where p_order_ids is null or order_id = any (p_order_ids)
  loop
    perform core.rider_tab_sync(v_id);
    v_n := v_n + 1;
  end loop;
  update public.rider_tab_lines l set status = 'void', void_reason = 'order_removed', updated_at = now()
   where l.status <> 'void' and not exists (select 1 from public.orders o where o.id = l.order_id);
  return v_n;
end;
$$;

revoke execute on function core.rider_has_tab(uuid), core.rider_rates_for(text), core.rider_vehicle_of(uuid),
  core.rider_tab_sync(uuid), core.rider_tab_sync_orders(uuid[]) from public, anon, authenticated, service_role;

create or replace function public.rider_tab_order_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.rider_tab_sync(case when tg_op = 'DELETE' then old.id else new.id end);
  return null;
end;
$$;
revoke execute on function public.rider_tab_order_changed() from public, anon, authenticated, service_role;

create or replace function public.rider_tab_failed_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.rider_tab_sync(case when tg_op = 'DELETE' then old.order_id else new.order_id end);
  return null;
end;
$$;
revoke execute on function public.rider_tab_failed_changed() from public, anon, authenticated, service_role;

create trigger orders_rider_tab after insert or delete on public.orders
  for each row execute function public.rider_tab_order_changed();
create trigger orders_rider_tab_update after update of rider_id, status, delivered_at, tip, store_id, address_snapshot on public.orders
  for each row execute function public.rider_tab_order_changed();
create trigger failed_deliveries_rider_tab after insert or delete on public.failed_deliveries
  for each row execute function public.rider_tab_failed_changed();

-- Tabs start now: the orders still on their way.
select core.rider_tab_sync_orders(coalesce(array_agg(id), '{}'))
  from public.orders
 where rider_id is not null and delivered_at is null
   and status not in ('delivered', 'cancelled', 'refunded', 'pending_payment');

-- ---------------------------------------------------------------------------------------------
-- Reading a tab
-- ---------------------------------------------------------------------------------------------
-- One rider's tab: totals (all time) and the lines and entries in a period (India dates, by the
-- day delivered, or allotted while pending; entries by the day paid). Callers check who asks.
create or replace function core.rider_tab(p_rider_id uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with lines as (select * from public.rider_tab_lines where rider_id = p_rider_id),
       entries as (select * from public.rider_tab_entries where rider_id = p_rider_id),
       t as (
         select coalesce((select sum(amount) from lines where status = 'earned'), 0) as earned,
                coalesce((select count(*) from lines where status = 'earned'), 0) as earned_count,
                coalesce((select sum(amount) from lines where status = 'pending'), 0) as pending,
                coalesce((select count(*) from lines where status = 'pending'), 0) as pending_count,
                coalesce((select sum(tip) from lines where status = 'earned'), 0) as tips,
                coalesce((select sum(amount) from entries where kind = 'bonus' and cancelled_at is null), 0) as bonuses,
                coalesce((select sum(amount) from entries where kind = 'deduction' and cancelled_at is null), 0) as deductions,
                coalesce((select sum(amount) from entries where kind = 'payment' and cancelled_at is null), 0) as paid,
                (select max(paid_on) from entries where kind = 'payment' and cancelled_at is null) as last_paid_on)
  select jsonb_build_object(
    'rider', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'vehicle', core.rider_vehicle_of(p.id),
                                        'has_tab', core.rider_has_tab(p.id))
                from public.profiles p where p.id = p_rider_id),
    'summary', (select jsonb_build_object('earned', earned, 'earned_count', earned_count, 'pending', pending, 'pending_count', pending_count,
                                          'tips', tips, 'bonuses', bonuses, 'deductions', deductions, 'paid', paid,
                                          'balance', earned + bonuses - deductions - paid, 'last_paid_on', last_paid_on) from t),
    'from', p_from, 'to', p_to,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
                'id', l.id, 'order_id', l.order_id, 'order_number', l.order_number, 'store_id', l.store_id, 'store_name', s.name,
                'status', l.status, 'void_reason', l.void_reason, 'vehicle', l.vehicle, 'rates', l.rates, 'km', l.km,
                'drop_pay', l.drop_pay, 'km_pay', l.km_pay, 'pay', l.pay, 'tip', l.tip, 'amount', l.amount,
                'allotted_at', l.allotted_at, 'earned_at', l.earned_at)
              order by coalesce(l.earned_at, l.allotted_at) desc)
              from lines l left join public.stores s on s.id = l.store_id
             where ((coalesce(l.earned_at, l.allotted_at) at time zone 'Asia/Kolkata')::date between p_from and p_to)
                or l.status = 'pending'), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
                'id', e.id, 'kind', e.kind, 'amount', e.amount, 'method', e.method, 'paid_on', e.paid_on, 'note', e.note,
                'created_by_name', cb.full_name, 'created_at', e.created_at,
                'cancelled_at', e.cancelled_at, 'cancelled_by_name', xb.full_name, 'cancel_reason', e.cancel_reason)
              order by e.paid_on desc, e.created_at desc)
              from entries e left join public.profiles cb on cb.id = e.created_by left join public.profiles xb on xb.id = e.cancelled_by
             where e.paid_on between p_from and p_to), '[]'::jsonb));
$$;
revoke execute on function core.rider_tab(uuid, date, date) from public, anon, authenticated, service_role;

create or replace function core.rider_tab_period(p_from date, p_to date)
returns table (d_from date, d_to date) language plpgsql stable as $$
begin
  d_to := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
  d_from := coalesce(p_from, d_to - 30);
  if d_from > d_to or d_to - d_from > 400 then
    raise exception 'BAD_PERIOD' using errcode = 'P0001';
  end if;
  return next;
end;
$$;
revoke execute on function core.rider_tab_period(date, date) from public, anon, authenticated, service_role;

create or replace function core.require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function core.require_admin() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Console 1: Riders and tabs (admins)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_rider_pay_rates()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select jsonb_build_object('own_per_drop', own_per_drop, 'own_per_km', own_per_km, 'own_minimum', own_minimum,
                                    'company_per_drop', company_per_drop, 'company_per_km', company_per_km, 'company_minimum', company_minimum,
                                    'road_factor', road_factor, 'updated_at', r.updated_at, 'updated_by_name', p.full_name)
            from public.rider_pay_rates r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- New rates reach deliveries allotted from now on; lines already made keep theirs.
create or replace function public.admin_set_rider_pay_rates(p_rates jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform core.require_admin();
  if jsonb_typeof(p_rates) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  foreach k in array array['own_per_drop', 'own_per_km', 'own_minimum', 'company_per_drop', 'company_per_km', 'company_minimum', 'road_factor'] loop
    if not (p_rates ? k) or jsonb_typeof(p_rates->k) <> 'number' then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  begin
    update public.rider_pay_rates
       set own_per_drop = (p_rates->>'own_per_drop')::bigint, own_per_km = (p_rates->>'own_per_km')::bigint, own_minimum = (p_rates->>'own_minimum')::bigint,
           company_per_drop = (p_rates->>'company_per_drop')::bigint, company_per_km = (p_rates->>'company_per_km')::bigint,
           company_minimum = (p_rates->>'company_minimum')::bigint, road_factor = round((p_rates->>'road_factor')::numeric, 2),
           updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or numeric_value_out_of_range or invalid_text_representation then
    raise exception 'BAD_RATES' using errcode = 'P0001';
  end;
  return public.admin_rider_pay_rates();
end;
$$;

-- A rider's bike. Their pending lines take the new kind and today's rates for it (the admin is
-- correcting who rides what); earned lines keep theirs.
create or replace function public.admin_set_rider_vehicle(p_rider_id uuid, p_vehicle text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_line uuid;
begin
  perform core.require_admin();
  if p_vehicle is null or p_vehicle not in ('own', 'company') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not core.rider_has_tab(p_rider_id) then
    raise exception 'NO_TAB' using errcode = 'P0001';
  end if;
  insert into public.rider_vehicles (rider_id, vehicle, updated_at, updated_by) values (p_rider_id, p_vehicle, now(), auth.uid())
  on conflict (rider_id) do update set vehicle = excluded.vehicle, updated_at = now(), updated_by = auth.uid();
  for v_line in
    update public.rider_tab_lines set vehicle = p_vehicle, rates = core.rider_rates_for(p_vehicle), updated_at = now()
     where rider_id = p_rider_id and status = 'pending' and vehicle <> p_vehicle
    returning order_id
  loop
    perform core.rider_tab_sync(v_line);
  end loop;
  return jsonb_build_object('rider_id', p_rider_id, 'vehicle', p_vehicle);
end;
$$;

-- Every rider with a tab (and anyone with lines or entries): bike, what is pending, earned, paid
-- and the balance.
create or replace function public.admin_rider_tabs()
returns table (rider_id uuid, name text, phone text, vehicle text, has_tab boolean, pending_count bigint, pending bigint,
               earned bigint, bonuses bigint, deductions bigint, paid bigint, balance bigint, last_paid_on date, last_delivery_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return query
  with riders as (
    select p.id from public.profiles p where p.role = 'rider' and core.rider_has_tab(p.id)
    union select l.rider_id from public.rider_tab_lines l
    union select e.rider_id from public.rider_tab_entries e)
  select p.id, p.full_name, p.phone, core.rider_vehicle_of(p.id), core.rider_has_tab(p.id),
         coalesce(l.pending_count, 0), coalesce(l.pending, 0), coalesce(l.earned, 0),
         coalesce(e.bonuses, 0), coalesce(e.deductions, 0), coalesce(e.paid, 0),
         coalesce(l.earned, 0) + coalesce(e.bonuses, 0) - coalesce(e.deductions, 0) - coalesce(e.paid, 0),
         e.last_paid_on, l.last_delivery_at
    from riders r join public.profiles p on p.id = r.id
    left join lateral (select count(*) filter (where x.status = 'pending') as pending_count,
                              sum(x.amount) filter (where x.status = 'pending')::bigint as pending,
                              sum(x.amount) filter (where x.status = 'earned')::bigint as earned,
                              max(x.earned_at) as last_delivery_at
                         from public.rider_tab_lines x where x.rider_id = p.id) l on true
    left join lateral (select sum(y.amount) filter (where y.kind = 'bonus')::bigint as bonuses,
                              sum(y.amount) filter (where y.kind = 'deduction')::bigint as deductions,
                              sum(y.amount) filter (where y.kind = 'payment')::bigint as paid,
                              max(y.paid_on) filter (where y.kind = 'payment') as last_paid_on
                         from public.rider_tab_entries y where y.rider_id = p.id and y.cancelled_at is null) e on true
   order by coalesce(l.earned, 0) + coalesce(e.bonuses, 0) - coalesce(e.deductions, 0) - coalesce(e.paid, 0) desc, p.full_name nulls last;
end;
$$;

create or replace function public.admin_rider_tab(p_rider_id uuid, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from date;
  v_to date;
begin
  perform core.require_admin();
  if not exists (select 1 from public.profiles where id = p_rider_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select d_from, d_to into v_from, v_to from core.rider_tab_period(p_from, p_to);
  return core.rider_tab(p_rider_id, v_from, v_to);
end;
$$;

-- A payment made in person (cash, UPI or bank, on a date), a bonus or a deduction, under the admin.
create or replace function public.admin_rider_tab_record(p_rider_id uuid, p_kind text, p_amount bigint, p_method text default null,
                                                         p_paid_on date default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform core.require_admin();
  if p_kind is null or p_kind not in ('payment', 'bonus', 'deduction') or p_amount is null or p_amount <= 0 or p_amount > 100000000
     or (p_kind = 'payment' and (p_method is null or p_method not in ('cash', 'upi', 'bank')))
     or (p_kind <> 'payment' and p_method is not null)
     or (p_paid_on is not null and (p_paid_on > v_today or p_paid_on < v_today - 400))
     or char_length(coalesce(p_note, '')) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_kind <> 'payment' and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'NOTE_NEEDED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.rider_tab_lines where rider_id = p_rider_id) and not core.rider_has_tab(p_rider_id) then
    raise exception 'NO_TAB' using errcode = 'P0001';
  end if;
  insert into public.rider_tab_entries (rider_id, kind, amount, method, paid_on, note, created_by)
  values (p_rider_id, p_kind, p_amount, p_method, coalesce(p_paid_on, v_today), nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'summary', core.rider_tab(p_rider_id, v_today, v_today)->'summary');
end;
$$;

-- An entry recorded by mistake is cancelled (kept, with who and why), never deleted.
create or replace function public.admin_rider_tab_cancel_entry(p_entry_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_rider uuid;
begin
  perform core.require_admin();
  if nullif(trim(coalesce(p_reason, '')), '') is null or char_length(p_reason) > 300 then
    raise exception 'NOTE_NEEDED' using errcode = 'P0001';
  end if;
  update public.rider_tab_entries set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = trim(p_reason)
   where id = p_entry_id and cancelled_at is null
  returning rider_id into v_rider;
  if v_rider is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', p_entry_id, 'rider_id', v_rider);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- RATION Delivery app: the rider's own tab
-- ---------------------------------------------------------------------------------------------
create or replace function public.rider_my_tab(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from date;
  v_to date;
begin
  if auth.uid() is null or coalesce(public.current_role()::text, '') <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select d_from, d_to into v_from, v_to from core.rider_tab_period(p_from, p_to);
  return core.rider_tab(auth.uid(), v_from, v_to) - 'rider'
         || jsonb_build_object('has_tab', core.rider_has_tab(auth.uid()), 'vehicle', core.rider_vehicle_of(auth.uid()),
                               'rates', core.rider_rates_for(core.rider_vehicle_of(auth.uid())));
end;
$$;

revoke execute on function public.admin_rider_pay_rates(), public.admin_set_rider_pay_rates(jsonb), public.admin_set_rider_vehicle(uuid, text),
  public.admin_rider_tabs(), public.admin_rider_tab(uuid, date, date), public.admin_rider_tab_record(uuid, text, bigint, text, date, text),
  public.admin_rider_tab_cancel_entry(uuid, text), public.rider_my_tab(date, date)
  from public, anon, service_role;
grant execute on function public.admin_rider_pay_rates(), public.admin_set_rider_pay_rates(jsonb), public.admin_set_rider_vehicle(uuid, text),
  public.admin_rider_tabs(), public.admin_rider_tab(uuid, date, date), public.admin_rider_tab_record(uuid, text, bigint, text, date, text),
  public.admin_rider_tab_cancel_entry(uuid, text), public.rider_my_tab(date, date)
  to authenticated;
