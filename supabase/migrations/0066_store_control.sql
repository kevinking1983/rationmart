-- Store control (11 Nov 2026): every location is in one of three states, opening hours are kept
-- when ordering, and every change is in the store open/close log.
--
-- 1. The states. Open: the location follows its opening hours (opens_at to closes_at, India time).
--    Closed by hours: outside those hours; it opens again by itself. Closed now: switched off
--    (is_open false), by an admin ("Closed by RATION", closed_by 'admin') or by a B2B shop's own
--    owner or staff (closed_by 'shop'); it stays closed, whatever the hours, until it is opened.
--    public.store_state() gives the state; the same opening and closing time means open all day.
-- 2. Admins close a location now (admin_close_store, with an optional reason from a short list and
--    a note) and open it again (admin_open_store). A location an admin closed is opened again only
--    by an admin: a shop's owner or staff (partner_update_shop) or anyone else is refused
--    (CLOSED_BY_RATION). Shops still close and open their own shop as before.
-- 3. Ordering keeps the hours. A customer's new order or photo list for a location that is not
--    open is refused: STORE_CLOSED (closed now) or STORE_CLOSED_HOURS:<opens_at> (closed by hours).
--    Orders already placed carry on. An admin's own orders (and the database itself, with
--    ration.any_hours = 'on') are not held to the hours. Customers see a closed location as closed
--    (store_open_states: "Closed for now", "Closed, opens at 7 am") instead of "we do not deliver
--    here": the nearest open location of a kind serves a point, else the nearest closed one.
-- 4. The store open/close log (public.store_open_log). Every change of state: the time, the
--    location, from and to, who (an admin, the shop, "system" for the database itself) and the
--    reason. The changes the hours make are recorded too, without a timed job: before any change
--    to a location and whenever the log is read, the hours' openings and closings since the last
--    record are written for it (store_log_hours), with the hours and switch that were in force.
-- 5. A location added without hours is open all day (the column defaults were 06:00 to 23:59; the
--    Console's new-store form still starts at 06:00 to 23:59). Locations already there keep theirs.

-- ---------------------------------------------------------------------------
-- The state of a location
-- ---------------------------------------------------------------------------
alter table public.stores
  add column closed_by text check (closed_by in ('admin', 'shop')),
  add column closed_reason text check (closed_reason in ('rain', 'no_riders', 'power_cut', 'stock_count', 'staff_shortage', 'other')),
  add column closed_note text check (char_length(closed_note) <= 300),
  add column closed_at timestamptz;
-- Closed before this migration: dark stores and godowns only an admin could close; shops closed
-- themselves (they could open again before, so they still can).
update public.stores set closed_by = case when kind = 'retailer' then 'shop' else 'admin' end where not is_open;
alter table public.stores alter column opens_at set default '00:00', alter column closes_at set default '00:00';

-- Within the opening hours at a moment (India time). Overnight hours (22:00 to 02:00) work; the
-- same time twice is open all day.
create or replace function public.within_store_hours(p_opens time, p_closes time, p_at timestamptz default now())
returns boolean language sql stable as $$
  select case when p_opens = p_closes then true
              when p_opens < p_closes then t >= p_opens and t < p_closes
              else t >= p_opens or t < p_closes end
    from (select (p_at at time zone 'Asia/Kolkata')::time as t) x;
$$;

-- open | closed_hours | closed_admin | closed_shop
create or replace function public.store_state(p_is_open boolean, p_closed_by text, p_opens time, p_closes time, p_at timestamptz default now())
returns text language sql stable as $$
  select case when not p_is_open then case when p_closed_by = 'shop' then 'closed_shop' else 'closed_admin' end
              when not public.within_store_hours(p_opens, p_closes, p_at) then 'closed_hours'
              else 'open' end;
$$;

-- For customers (before and after login): open, closed_now or closed_hours, with the hours.
create or replace function public.store_open_states(p_ids uuid[])
returns table (id uuid, state text, opens_at time, closes_at time)
language sql stable as $$
  select s.id,
         case public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at)
           when 'open' then 'open' when 'closed_hours' then 'closed_hours' else 'closed_now' end,
         s.opens_at, s.closes_at
    from public.stores s
   where s.id = any(p_ids);
$$;

-- ---------------------------------------------------------------------------
-- The store open/close log
-- ---------------------------------------------------------------------------
create table public.store_open_log (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  at timestamptz not null default now(),
  from_state text not null check (from_state in ('open', 'closed_hours', 'closed_admin', 'closed_shop')),
  to_state text not null check (to_state in ('open', 'closed_hours', 'closed_admin', 'closed_shop')),
  -- admin: a RATION admin; shop: the shop's owner or staff; hours: its opening hours; system: the database itself
  actor text not null check (actor in ('admin', 'shop', 'staff', 'hours', 'system')),
  changed_by uuid references public.profiles (id) on delete set null,
  reason text,
  note text
);
create index store_open_log_at on public.store_open_log (at desc);
create index store_open_log_store_at on public.store_open_log (store_id, at desc);
alter table public.store_open_log enable row level security;
create policy "store_open_log admin read" on public.store_open_log for select using (public.is_admin());
revoke all on table public.store_open_log from public, anon;
revoke insert, update, delete, truncate on table public.store_open_log from authenticated, service_role;

-- Up to when each location's hours are in the log.
create table public.store_hours_checked (
  store_id uuid primary key references public.stores (id) on delete cascade,
  checked_until timestamptz not null
);
alter table public.store_hours_checked enable row level security;  -- no policies
revoke all on table public.store_hours_checked from public, anon, authenticated, service_role;
insert into public.store_hours_checked (store_id, checked_until) select id, now() from public.stores;

-- Writes the openings and closings the hours made from the last record up to p_until, with the
-- hours and the switch in force then (a location closed now does not change with the hours).
create or replace function public.store_log_hours(p_store_id uuid, p_until timestamptz, p_opens time, p_closes time, p_manual_open boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_from timestamptz;
begin
  select checked_until into v_from from public.store_hours_checked where store_id = p_store_id for update;
  if v_from is null then
    insert into public.store_hours_checked (store_id, checked_until) values (p_store_id, p_until) on conflict (store_id) do nothing;
    return;
  end if;
  if v_from >= p_until then
    return;
  end if;
  if p_manual_open and p_opens <> p_closes then
    insert into public.store_open_log (store_id, at, from_state, to_state, actor)
    select p_store_id, b.at,
           case when public.within_store_hours(p_opens, p_closes, b.at - interval '1 microsecond') then 'open' else 'closed_hours' end,
           case when public.within_store_hours(p_opens, p_closes, b.at) then 'open' else 'closed_hours' end,
           'hours'
      from (select distinct ((d::date + t) at time zone 'Asia/Kolkata') as at
              from generate_series((v_from at time zone 'Asia/Kolkata')::date, (p_until at time zone 'Asia/Kolkata')::date, interval '1 day') d
             cross join unnest(array[p_opens, p_closes]) t) b
     where b.at > v_from and b.at <= p_until
       and public.within_store_hours(p_opens, p_closes, b.at - interval '1 microsecond') <> public.within_store_hours(p_opens, p_closes, b.at)
     order by b.at;
  end if;
  update public.store_hours_checked set checked_until = p_until where store_id = p_store_id;
end;
$$;
revoke execute on function public.store_log_hours(uuid, timestamptz, time, time, boolean) from public, anon, authenticated, service_role;

-- The switch: closed_* follow is_open and cannot be written directly. Only an admin (or the
-- database itself) opens a location an admin closed.
create or replace function public.stores_open_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.current_role()::text;
  v_ration boolean := v_role is null or v_role = 'admin';
  v_admin_close boolean := coalesce(current_setting('ration.store_close', true), '') = 'admin';
begin
  if tg_op = 'INSERT' then
    new.closed_by := case when new.is_open then null when v_ration then 'admin' else 'shop' end;
    new.closed_reason := case when new.is_open then null else nullif(current_setting('ration.store_reason', true), '') end;
    new.closed_note := case when new.is_open then null else nullif(current_setting('ration.store_note', true), '') end;
    new.closed_at := case when new.is_open then null else now() end;
    return new;
  end if;
  new.closed_by := old.closed_by;
  new.closed_reason := old.closed_reason;
  new.closed_note := old.closed_note;
  new.closed_at := old.closed_at;
  if new.is_open and not old.is_open then
    if old.closed_by is distinct from 'shop' and not v_ration then
      raise exception 'CLOSED_BY_RATION' using errcode = 'P0001';
    end if;
    new.closed_by := null;
    new.closed_reason := null;
    new.closed_note := null;
    new.closed_at := null;
  elsif not new.is_open and (old.is_open or (v_admin_close and v_ration)) then
    new.closed_by := case when v_ration then 'admin' else 'shop' end;
    new.closed_reason := nullif(current_setting('ration.store_reason', true), '');
    new.closed_note := nullif(current_setting('ration.store_note', true), '');
    new.closed_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.stores_open_guard() from public, anon;
create trigger stores_open_guard before insert or update on public.stores for each row execute function public.stores_open_guard();

-- Records a change of state, after the hours up to now (with the hours and switch before it).
create or replace function public.stores_open_record()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.current_role()::text;
  v_from text;
  v_to text;
begin
  if tg_op = 'INSERT' then
    insert into public.store_hours_checked (store_id, checked_until) values (new.id, now()) on conflict (store_id) do nothing;
    return null;
  end if;
  if (old.is_open, old.closed_by, old.closed_reason, old.closed_note, old.opens_at, old.closes_at)
     is not distinct from (new.is_open, new.closed_by, new.closed_reason, new.closed_note, new.opens_at, new.closes_at) then
    return null;
  end if;
  perform public.store_log_hours(new.id, now(), old.opens_at, old.closes_at, old.is_open);
  v_from := public.store_state(old.is_open, old.closed_by, old.opens_at, old.closes_at);
  v_to := public.store_state(new.is_open, new.closed_by, new.opens_at, new.closes_at);
  if v_from <> v_to or (old.is_open, old.closed_by, old.closed_reason, old.closed_note) is distinct from (new.is_open, new.closed_by, new.closed_reason, new.closed_note) then
    insert into public.store_open_log (store_id, from_state, to_state, actor, changed_by, reason, note)
    values (new.id, v_from, v_to,
            case when v_role is null then 'system' when v_role = 'admin' then 'admin' when v_role = 'partner' then 'shop' else 'staff' end,
            auth.uid(),
            case when new.is_open then null else new.closed_reason end,
            case when new.is_open then null
                 when (old.opens_at, old.closes_at) is distinct from (new.opens_at, new.closes_at) and new.closed_note is null then null
                 else new.closed_note end);
  end if;
  return null;
end;
$$;
revoke execute on function public.stores_open_record() from public, anon;
create trigger stores_open_record after insert or update on public.stores for each row execute function public.stores_open_record();

-- ---------------------------------------------------------------------------
-- Close now and open now (admins)
-- ---------------------------------------------------------------------------
create or replace function public.admin_close_store(p_store_id uuid, p_reason text default null, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_store public.stores%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_reason is not null and p_reason not in ('rain', 'no_riders', 'power_cut', 'stock_count', 'staff_shortage', 'other') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_reason = 'other' and v_note is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform set_config('ration.store_close', 'admin', true);
  perform set_config('ration.store_reason', coalesce(p_reason, ''), true);
  perform set_config('ration.store_note', coalesce(v_note, ''), true);
  update public.stores set is_open = false where id = p_store_id returning * into v_store;
  perform set_config('ration.store_close', '', true);
  perform set_config('ration.store_reason', '', true);
  perform set_config('ration.store_note', '', true);
  if v_store.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return public.store_state(v_store.is_open, v_store.closed_by, v_store.opens_at, v_store.closes_at);
end;
$$;
revoke execute on function public.admin_close_store(uuid, text, text) from public, anon, service_role;
grant execute on function public.admin_close_store(uuid, text, text) to authenticated;

-- Opens a location closed now: it follows its hours again.
create or replace function public.admin_open_store(p_store_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.stores set is_open = true where id = p_store_id returning * into v_store;
  if v_store.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return public.store_state(v_store.is_open, v_store.closed_by, v_store.opens_at, v_store.closes_at);
end;
$$;
revoke execute on function public.admin_open_store(uuid) from public, anon, service_role;
grant execute on function public.admin_open_store(uuid) to authenticated;

-- The log (admins): one location or all, between two days (India time, both included), newest
-- first. The hours' openings and closings up to now are written first.
create or replace function public.admin_store_log(p_store_id uuid default null, p_from date default null, p_to date default null, p_limit integer default 5000)
returns table (id bigint, at timestamptz, store_id uuid, store_name text, store_code text, from_state text, to_state text,
               actor text, changed_by uuid, actor_name text, reason text, note text)
language plpgsql security definer set search_path = public as $$
declare
  s record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for s in select st.id, st.opens_at, st.closes_at, st.is_open from public.stores st where p_store_id is null or st.id = p_store_id order by st.id loop
    perform public.store_log_hours(s.id, now(), s.opens_at, s.closes_at, s.is_open);
  end loop;
  return query
    select l.id, l.at, l.store_id, st.name, st.code, l.from_state, l.to_state, l.actor, l.changed_by,
           coalesce(nullif(trim(p.full_name), ''), p.phone), l.reason, l.note
      from public.store_open_log l
      join public.stores st on st.id = l.store_id
      left join public.profiles p on p.id = l.changed_by
     where (p_store_id is null or l.store_id = p_store_id)
       and (p_from is null or l.at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
       and (p_to is null or l.at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
     order by l.at desc, l.id desc
     limit least(greatest(coalesce(p_limit, 5000), 1), 20000);
end;
$$;
revoke execute on function public.admin_store_log(uuid, date, date, integer) from public, anon, service_role;
grant execute on function public.admin_store_log(uuid, date, date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Ordering keeps the state
-- ---------------------------------------------------------------------------
-- A new order (not one billed from a photo list, which was asked for already) or photo list.
create or replace function public.require_store_open(p_store_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_state text;
begin
  if coalesce(public.current_role()::text, '') = 'admin' or coalesce(current_setting('ration.any_hours', true), '') = 'on' then
    return;
  end if;
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    return;
  end if;
  v_state := public.store_state(v_store.is_open, v_store.closed_by, v_store.opens_at, v_store.closes_at);
  if v_state = 'closed_hours' then
    raise exception 'STORE_CLOSED_HOURS:%', to_char(v_store.opens_at, 'HH24:MI') using errcode = 'P0001';
  elsif v_state <> 'open' then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.require_store_open(uuid) from public, anon, authenticated, service_role;

create or replace function public.orders_store_open()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.photo_request_id is null then
    perform public.require_store_open(new.store_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_store_open() from public, anon;
create trigger orders_store_open before insert on public.orders for each row execute function public.orders_store_open();

create or replace function public.photo_requests_store_open()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.require_store_open(new.store_id);
  return new;
end;
$$;
revoke execute on function public.photo_requests_store_open() from public, anon;
create trigger photo_requests_store_open before insert on public.photo_requests for each row execute function public.photo_requests_store_open();

-- A closed location still serves its area (customers see it closed); is_open in the answers is
-- whether it takes orders now.
create or replace function public.location_serves(p_store public.stores, p_lat double precision, p_lng double precision)
returns boolean language sql stable as $$
  select (p_store.service_area is not null and extensions.st_covers(p_store.service_area, extensions.st_point(p_lng, p_lat)::extensions.geography))
      or (p_store.service_area is null and extensions.st_dwithin(p_store.location, extensions.st_point(p_lng, p_lat)::extensions.geography, p_store.service_radius_m));
$$;

-- The nearest open location of a kind that delivers to a point, else the nearest closed one.
create or replace function public.find_serving_location(p_kind text, p_lat double precision, p_lng double precision)
returns public.stores
language sql
stable
as $$
  select jsonb_populate_record(s, jsonb_build_object('is_open', public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'open' and public.ordering_open()))
    from public.stores s
   where s.kind = p_kind and public.location_serves(s, p_lat, p_lng)
   order by public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'open' desc,
            extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;

create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'open' and public.ordering_open(),
         s.delivery_mode, s.order_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and s.gstin is not null and public.location_serves(s, p_lat, p_lng)
   order by 12;
$$;
