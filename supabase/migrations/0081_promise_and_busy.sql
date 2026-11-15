-- 0081: the delivery promise as a range, and the busy rule (owner's point 33). A fixed rule the
-- team sets in Console 1 (Delivery rules > When riders are busy); nothing here is AI.
--
-- 1. The promise is a range per dark store, shown before ordering: "10–15 minutes".
--    stores.promise_from_minutes is its start (new); stores.promised_minutes stays its end, so
--    every order's promised_at (place_order: now + promised_minutes) is the end of the range and
--    lateness everywhere (the control room, support's minutes late, rider trips, the riders'
--    on-time share) is counted from the end, as before. Existing dark stores start 5 minutes
--    before their promise (15 → "10–15").
-- 2. The busy rule (public.busy_rules, one row; admins change it). It starts off: an admin switches
--    it on in Console 1 once the riders' apps are reporting (Delivery rules > When riders are busy). At a dark store, with its open
--    10-minute orders (placed to out for delivery, not a failed delivery) and its online riders
--    (as auto_assign_rider counts them: online, location in the last 10 minutes, within the
--    store's assignment radius, serving the store, doing 10-minute work):
--      over stretch_per_rider (3) orders per rider     → stretched: the promise becomes the
--                                                         stretched range (20–25 minutes)
--      over pause_per_rider (5) orders per rider       → paused_busy
--      no rider online                                  → paused_no_riders
--    Paused: new 10-minute orders (and photo lists to a dark store) are refused, RIDERS_BUSY:<min>
--    or NO_RIDERS:<min> with the minutes to try again in (busy_retry_min 10, no_riders_retry_min
--    15), and they reopen by themselves when the condition clears: the state is worked out when it
--    is asked for (store_busy_states, the order check), not by a timed job.
--    2-day orders (godowns) and B2B orders (shops) are never paused or stretched by this rule:
--    they are other locations, booked into slots or confirmed by the shop. Orders already placed
--    carry on. Like the opening hours (0066), an admin's own orders, Console 2's orders
--    (ration.any_hours) and restores (ration.restoring) are not held to it, and an order billed
--    from a photo list (asked for already) is not either.
-- 3. The busy log (public.store_busy_log): every change of state, with the time, the store, from
--    and to, the reason and the counts, beside the store open/close log in Console 1. A change is
--    written when a state worked out differs from the last one written (store_busy_now): on every
--    10-minute order placed or moving on, a rider going online or offline, a customer's app or
--    website asking, the rule being changed, and an admin reading the log (so a rider whose app
--    stopped reporting is caught then).
--
-- New: stores.promise_from_minutes; tables busy_rules, store_busy_now, store_busy_log; triggers
-- orders_store_riders (before insert), orders_busy_note / orders_busy_note_status (after insert,
-- after update of status), photo_requests_store_riders (before insert), rider_locations_busy_note
-- (after insert, update of is_online, delete). No existing function is replaced.
-- As in 0050/0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. The promise range
-- ---------------------------------------------------------------------------------------------
alter table public.stores add column promise_from_minutes integer not null default 10 check (promise_from_minutes between 1 and 1440);
update public.stores set promise_from_minutes = case when kind = 'dark_store' then greatest(1, promised_minutes - 5) else least(10, greatest(1, promised_minutes)) end;
alter table public.stores add constraint stores_promise_range check (promise_from_minutes <= promised_minutes);

-- ---------------------------------------------------------------------------------------------
-- 2. The rule
-- ---------------------------------------------------------------------------------------------
create table public.busy_rules (
  id boolean primary key default true check (id),
  -- Off until an admin switches it on: switched on with no rider app reporting yet, every
  -- 10-minute order would pause at once (and freshly built databases have no riders online).
  is_on boolean not null default false,
  stretch_per_rider numeric(4, 1) not null default 3 check (stretch_per_rider between 0.5 and 50),   -- over this many open orders per rider: stretched
  pause_per_rider numeric(4, 1) not null default 5 check (pause_per_rider between 0.5 and 50),       -- over this many: paused
  stretch_from_min integer not null default 20 check (stretch_from_min between 1 and 240),
  stretch_to_min integer not null default 25 check (stretch_to_min between 1 and 240),
  busy_retry_min integer not null default 10 check (busy_retry_min between 1 and 240),              -- "Try again in about 10 minutes"
  no_riders_retry_min integer not null default 15 check (no_riders_retry_min between 1 and 240),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (stretch_from_min <= stretch_to_min),
  check (stretch_per_rider < pause_per_rider)
);
insert into public.busy_rules (id) values (true);
alter table public.busy_rules enable row level security;  -- read through the functions below
revoke all on table public.busy_rules from public, anon, authenticated, service_role;

create or replace function core.busy_rules()
returns public.busy_rules language sql stable security definer set search_path = public as $$
  select r from public.busy_rules r where r.id;
$$;

-- Online riders who can take a store's 10-minute orders (the same people auto_assign_rider looks
-- at, whether or not they have an order now).
create or replace function core.store_online_riders(p_store_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.stores s
    join public.rider_locations rl on rl.is_online and rl.updated_at > now() - interval '10 minutes'
     and extensions.st_dwithin(rl.location, s.location, greatest(s.assign_radius_m, s.service_radius_m))
    join public.profiles p on p.id = rl.rider_id
     and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
   where s.id = p_store_id
     and public.rider_serves_store(rl.rider_id, s.id)
     and (core.rider_work(rl.rider_id)).ten_min;
$$;

-- A store's open 10-minute orders: placed and not yet delivered, cancelled or failed. Orders
-- waiting for an online payment do not count until they are paid.
create or replace function core.store_open_ten_min(p_store_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.orders o
   where o.store_id = p_store_id and o.channel = 'ten_min'
     and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
     and not exists (select 1 from public.failed_deliveries f where f.order_id = o.id);
$$;

-- The state of a store now, and what customers are told.
--   state: normal | stretched | paused_busy | paused_no_riders
--   reason: rule_off | not_ten_min | no_riders | over_pause | over_stretch | clear
--   per_rider_limit: the limit that was passed (null when none was)
create or replace function core.store_busy(p_store_id uuid,
  out state text, out reason text, out open_orders integer, out riders integer, out per_rider_limit numeric,
  out promise_from integer, out promise_to integer, out retry_minutes integer)
language plpgsql stable security definer set search_path = public as $$
declare
  r public.busy_rules%rowtype := core.busy_rules();
  s public.stores%rowtype;
begin
  select * into s from public.stores where id = p_store_id;
  state := 'normal';
  promise_from := least(s.promise_from_minutes, s.promised_minutes);
  promise_to := s.promised_minutes;
  if s.id is null or s.kind <> 'dark_store' then
    reason := 'not_ten_min';
    return;
  end if;
  open_orders := core.store_open_ten_min(p_store_id);
  riders := core.store_online_riders(p_store_id);
  if not r.is_on then
    reason := 'rule_off';
  elsif riders = 0 then
    state := 'paused_no_riders';
    reason := 'no_riders';
    retry_minutes := r.no_riders_retry_min;
  elsif open_orders > r.pause_per_rider * riders then
    state := 'paused_busy';
    reason := 'over_pause';
    per_rider_limit := r.pause_per_rider;
    retry_minutes := r.busy_retry_min;
  elsif open_orders > r.stretch_per_rider * riders then
    state := 'stretched';
    reason := 'over_stretch';
    per_rider_limit := r.stretch_per_rider;
    promise_from := greatest(promise_from, r.stretch_from_min);
    promise_to := greatest(promise_to, r.stretch_to_min);
  else
    reason := 'clear';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The busy log
-- ---------------------------------------------------------------------------------------------
-- The last state written for each store (none: normal).
create table public.store_busy_now (
  store_id uuid primary key references public.stores (id) on delete cascade,
  state text not null default 'normal' check (state in ('normal', 'stretched', 'paused_busy', 'paused_no_riders')),
  since timestamptz not null default now()
);
alter table public.store_busy_now enable row level security;  -- no policies
revoke all on table public.store_busy_now from public, anon, authenticated, service_role;

create table public.store_busy_log (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  at timestamptz not null default now(),
  from_state text not null check (from_state in ('normal', 'stretched', 'paused_busy', 'paused_no_riders')),
  to_state text not null check (to_state in ('normal', 'stretched', 'paused_busy', 'paused_no_riders')),
  reason text not null check (reason in ('rule_off', 'not_ten_min', 'no_riders', 'over_pause', 'over_stretch', 'clear')),
  open_orders integer,
  riders integer,
  per_rider_limit numeric(4, 1)
);
create index store_busy_log_at on public.store_busy_log (at desc);
create index store_busy_log_store_at on public.store_busy_log (store_id, at desc);
alter table public.store_busy_log enable row level security;
create policy "store_busy_log admin read" on public.store_busy_log for select using (public.is_admin());
revoke all on table public.store_busy_log from public, anon;
revoke insert, update, delete, truncate on table public.store_busy_log from authenticated, service_role;

-- Works out a store's state and writes a change to the log. Never waits: if another transaction
-- is writing the same store's change at this moment, it writes it (and if it is rolled back, the
-- next look writes it).
create or replace function core.busy_note(p_store_id uuid,
  out state text, out reason text, out open_orders integer, out riders integer, out per_rider_limit numeric,
  out promise_from integer, out promise_to integer, out retry_minutes integer)
language plpgsql security definer set search_path = public as $$
declare
  v_last text;
begin
  select * into state, reason, open_orders, riders, per_rider_limit, promise_from, promise_to, retry_minutes from core.store_busy(p_store_id);
  if reason = 'not_ten_min' then
    return;
  end if;
  select n.state into v_last from public.store_busy_now n where n.store_id = p_store_id;
  if coalesce(v_last, 'normal') = state then
    return;
  end if;
  insert into public.store_busy_now (store_id) values (p_store_id) on conflict (store_id) do nothing;
  select n.state into v_last from public.store_busy_now n where n.store_id = p_store_id for update skip locked;
  if not found or v_last = state then
    return;
  end if;
  insert into public.store_busy_log (store_id, from_state, to_state, reason, open_orders, riders, per_rider_limit)
  values (p_store_id, v_last, state, reason, open_orders, riders, per_rider_limit);
  update public.store_busy_now set state = busy_note.state, since = now() where store_id = p_store_id;
end;
$$;

-- Every dark store (after the rule changes, and before the log is read).
create or replace function core.busy_note_all()
returns void language plpgsql security definer set search_path = public as $$
declare
  s record;
begin
  for s in select id from public.stores where kind = 'dark_store' order by id loop
    perform core.busy_note(s.id);
  end loop;
end;
$$;

revoke execute on function core.busy_rules(), core.store_online_riders(uuid), core.store_open_ten_min(uuid), core.store_busy(uuid),
  core.busy_note(uuid), core.busy_note_all() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Ordering keeps the rule
-- ---------------------------------------------------------------------------------------------
-- Whether a new 10-minute order or photo list at this store is held to the rule: not an admin's
-- own, not Console 2's (ration.any_hours) and not a restore (ration.restoring), as with the hours.
create or replace function core.busy_applies()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role()::text, '') <> 'admin'
     and coalesce(current_setting('ration.any_hours', true), '') <> 'on'
     and coalesce(current_setting('ration.restoring', true), '') <> 'on';
$$;

-- Refuses while paused; returns the state (for the stretched promise).
create or replace function core.require_riders(p_store_id uuid,
  out state text, out promise_to integer)
language plpgsql security definer set search_path = public as $$
declare
  b record;
begin
  select * into b from core.busy_note(p_store_id);
  state := b.state;
  promise_to := b.promise_to;
  if b.state = 'paused_no_riders' then
    raise exception 'NO_RIDERS:%', b.retry_minutes using errcode = 'P0001';
  elsif b.state = 'paused_busy' then
    raise exception 'RIDERS_BUSY:%', b.retry_minutes using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function core.busy_applies(), core.require_riders(uuid) from public, anon, authenticated, service_role;

-- Runs after orders_store_open (triggers fire in name order), so a closed store says closed.
-- The channel is not stamped yet (orders_stamp_entity runs later): the store's kind says it.
create or replace function public.orders_store_riders()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  b record;
begin
  if new.photo_request_id is not null or new.slot_start is not null
     or not exists (select 1 from public.stores where id = new.store_id and kind = 'dark_store')
     or not core.busy_applies() then
    return new;
  end if;
  select * into b from core.require_riders(new.store_id);
  -- Stretched: the promise is the end of the stretched range (lateness counts from it).
  if b.state = 'stretched' and new.promised_at is not null then
    new.promised_at := greatest(new.promised_at, now() + make_interval(mins => b.promise_to));
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_store_riders() from public, anon;
create trigger orders_store_riders before insert on public.orders for each row execute function public.orders_store_riders();

create or replace function public.photo_requests_store_riders()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.stores where id = new.store_id and kind = 'dark_store') and core.busy_applies() then
    perform core.require_riders(new.store_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.photo_requests_store_riders() from public, anon;
create trigger photo_requests_store_riders before insert on public.photo_requests for each row execute function public.photo_requests_store_riders();

-- Changes as they happen: a 10-minute order placed or moving on, a rider going online or offline.
create or replace function public.orders_busy_note()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.busy_note(new.store_id);
  return null;
end;
$$;
revoke execute on function public.orders_busy_note() from public, anon;
create trigger orders_busy_note after insert on public.orders for each row when (new.channel = 'ten_min') execute function public.orders_busy_note();
create trigger orders_busy_note_status after update of status on public.orders for each row
  when (new.channel = 'ten_min' and old.status is distinct from new.status) execute function public.orders_busy_note();

create or replace function public.rider_locations_busy_note()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_loc extensions.geography := case when tg_op = 'DELETE' then old.location else new.location end;
  s record;
begin
  if v_loc is null then
    return null;
  end if;
  for s in select st.id from public.stores st
            where st.kind = 'dark_store' and extensions.st_dwithin(v_loc, st.location, greatest(st.assign_radius_m, st.service_radius_m))
            order by st.id loop
    perform core.busy_note(s.id);
  end loop;
  return null;
end;
$$;
revoke execute on function public.rider_locations_busy_note() from public, anon;
create trigger rider_locations_busy_note after insert or delete on public.rider_locations for each row execute function public.rider_locations_busy_note();
create trigger rider_locations_busy_note_online after update of is_online on public.rider_locations for each row
  when (old.is_online is distinct from new.is_online) execute function public.rider_locations_busy_note();

-- ---------------------------------------------------------------------------------------------
-- 5. Customers (before and after login): the promise and whether 10-minute orders are paused
-- ---------------------------------------------------------------------------------------------
-- For each location asked about: normal, stretched, paused_busy or paused_no_riders, the promise
-- range in minutes and, when paused, the minutes to try again in. No counts: those stay inside.
create or replace function public.store_busy_states(p_ids uuid[])
returns table (id uuid, state text, promise_from integer, promise_to integer, retry_minutes integer)
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  b record;
begin
  if p_ids is null or cardinality(p_ids) > 20 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for v_id in select distinct x from unnest(p_ids) x where exists (select 1 from public.stores s where s.id = x) loop
    select * into b from core.busy_note(v_id);
    id := v_id;
    state := b.state;
    promise_from := b.promise_from;
    promise_to := b.promise_to;
    retry_minutes := b.retry_minutes;
    return next;
  end loop;
end;
$$;
revoke execute on function public.store_busy_states(uuid[]) from public;
grant execute on function public.store_busy_states(uuid[]) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. Console 1: the rule, each store now, and the log
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_busy_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.current_role() = 'store_staff' or public.is_support()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(r) - 'id' || jsonb_build_object('updated_by_name', p.full_name)
            from public.busy_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

create or replace function public.admin_set_busy_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.busy_rules%rowtype;
  k text;
begin
  perform core.require_admin();
  if jsonb_typeof(p_rules) is distinct from 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_rules) loop
    if k in ('id', 'updated_at', 'updated_by') or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'busy_rules' and column_name = k) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  begin
    select * into v from jsonb_populate_record((select r from public.busy_rules r where r.id), p_rules);
    update public.busy_rules set
      is_on = v.is_on, stretch_per_rider = v.stretch_per_rider, pause_per_rider = v.pause_per_rider,
      stretch_from_min = v.stretch_from_min, stretch_to_min = v.stretch_to_min,
      busy_retry_min = v.busy_retry_min, no_riders_retry_min = v.no_riders_retry_min,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  -- The stores change state with the rule now, not at the next order.
  perform core.busy_note_all();
  return public.admin_busy_rules();
end;
$$;

-- Each dark store now: its state, the counts behind it and since when (admins).
create or replace function public.admin_store_busy_now()
returns table (store_id uuid, store_name text, store_code text, state text, reason text, open_orders integer, riders integer,
               promise_from integer, promise_to integer, since timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform core.busy_note_all();
  return query
    select s.id, s.name, s.code, b.state, b.reason, b.open_orders, b.riders, b.promise_from, b.promise_to, n.since
      from public.stores s
      cross join lateral core.store_busy(s.id) b
      left join public.store_busy_now n on n.store_id = s.id
     where s.kind = 'dark_store'
     order by s.name;
end;
$$;

-- The log (admins): one store or all, between two days (India time, both included), newest first.
-- Every store's state is looked at first, so a change nobody had asked about is written now.
create or replace function public.admin_store_busy_log(p_store_id uuid default null, p_from date default null, p_to date default null, p_limit integer default 5000)
returns table (id bigint, at timestamptz, store_id uuid, store_name text, store_code text, from_state text, to_state text,
               reason text, open_orders integer, riders integer, per_rider_limit numeric)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform core.busy_note_all();
  return query
    select l.id, l.at, l.store_id, st.name, st.code, l.from_state, l.to_state, l.reason, l.open_orders, l.riders, l.per_rider_limit
      from public.store_busy_log l
      join public.stores st on st.id = l.store_id
     where (p_store_id is null or l.store_id = p_store_id)
       and (p_from is null or l.at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
       and (p_to is null or l.at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
     order by l.at desc, l.id desc
     limit least(greatest(coalesce(p_limit, 5000), 1), 20000);
end;
$$;

revoke execute on function public.admin_busy_rules(), public.admin_set_busy_rules(jsonb), public.admin_store_busy_now(),
  public.admin_store_busy_log(uuid, date, date, integer) from public, anon, service_role;
grant execute on function public.admin_busy_rules(), public.admin_set_busy_rules(jsonb), public.admin_store_busy_now(),
  public.admin_store_busy_log(uuid, date, date, integer) to authenticated;

-- Each dark store starts from what it is now (nothing written for the stores that are normal).
select core.busy_note_all();
