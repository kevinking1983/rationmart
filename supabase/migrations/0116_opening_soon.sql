-- 0116: Applying before any store opens (decided 26 Nov 2026): the "opening soon" shop, a demo store
-- for the app and payment reviewers, and the reviewer logins.
--
-- At application time only the registered office exists; no dark store or godown is operational.
--
-- 1. Opening soon (Console > Settings > Opening soon; a fixed setting the team controls, not AI).
--    While it is on, no dark store or godown serves customers (the company owner still sees them,
--    as with the ordering switch, so a store can be tried before it opens). The website and the apps
--    keep showing the whole catalogue from the active default list (0098) even with a location set,
--    and setting a location or checking out says "We're opening soon in <city>. Join the list and
--    we'll tell you", with the area waitlist (0084). The policy pages say "launching soon in <city>"
--    with the planned areas. opening_soon() is what visitors read (no login needed).
-- 2. A store marked "Demo for reviewers" (stores.is_demo; Console > Stores, at most one dark store
--    and one godown). Only the reviewer logins reach it: for them it serves wherever they are, and
--    no other store does. Everybody else never finds it (find_serving_location, location_serves),
--    riders who are not its own never get its orders (rider_serves_store), it never notifies the
--    area waitlist, and the busy rule does not pause it (it has no real riders). Its online payments
--    go to Cashfree's test mode (the edge functions ask payment_test_mode): no real money, no real
--    delivery. admin_demo_store_stock puts demo stock on its listed items (an admin's stock entry,
--    'adjustment' lines named DEMO, logged under the admin).
-- 3. Reviewer logins (Console > Settings > Reviewer logins): a fixed phone number and a 6-digit code
--    for Google's and Cashfree's reviewers, one per app (customer, delivery), that skip the SMS. Off
--    by default (reviewer_login_settings.is_on), only the configured numbers, the code kept only as a
--    salted hash, five wrong codes lock the number for 15 minutes, and every try on a configured
--    number is logged (reviewer_login_log; the Console shows it). The reviewer-login edge function
--    checks the code (reviewer_login_check) and opens the session; it works only where the system
--    allows it (REVIEWER_LOGINS=on for the edge functions: production always, the test system only
--    when its settings file says so). reviewer_login_ready then links the login: the delivery
--    reviewer becomes a delivery partner of the demo dark store only, and a test order waits for
--    them there (core.demo_order_ensure: placed by the system with place_order, cash on delivery,
--    delivery code 1234). Both reviewer numbers are invited (ordering is invite-only before launch).
--    The send-sms hook sends nothing to a reviewer number (reviewer_login_skips_sms).
--
-- Replaced here (latest definitions in brackets): find_serving_location (0088; now runs with its
-- owner's rights through core.find_serving_location_for, so it can tell a reviewer), location_serves
-- (0066), place_order (0089; only the serving check names the customer), rider_serves_store (0024),
-- core.store_busy (0081).
-- Tables altered: stores (is_demo).
-- New: opening_soon_settings, reviewer_login_settings, reviewer_logins, reviewer_login_log;
-- opening_soon, admin_opening_soon, admin_set_opening_soon, is_reviewer, admin_reviewer_logins,
-- admin_set_reviewer_logins_on, admin_save_reviewer_login, admin_remove_reviewer_login,
-- admin_demo_store_stock, reviewer_login_check, reviewer_login_ready, reviewer_login_skips_sms,
-- reviewer_user, payment_test_mode, store_test_mode, refund_test_mode; core.is_reviewer_user, core.opening_soon_hides,
-- core.find_serving_location_for, core.demo_order_ensure, core.log_store_demo (trigger on stores).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Opening soon
-- ---------------------------------------------------------------------------------------------
create table public.opening_soon_settings (
  id boolean primary key default true check (id),
  is_on boolean not null default false,
  city text not null default 'Hyderabad' check (char_length(city) between 1 and 60),
  -- The areas the first stores will serve, as the policy pages list them.
  planned_areas text[] not null default '{}' check (cardinality(planned_areas) <= 40),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.opening_soon_settings (id) values (true) on conflict do nothing;
alter table public.opening_soon_settings enable row level security;  -- no policies: the functions below
revoke all on table public.opening_soon_settings from public, anon, authenticated;
grant select on table public.opening_soon_settings to service_role;
create trigger log_setting_change after update on public.opening_soon_settings
  for each row execute function core.log_setting_change('opening_soon');

-- What visitors read (no login needed): on or off, the city and the planned areas.
create or replace function public.opening_soon()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('on', s.is_on, 'city', s.city, 'areas', to_jsonb(s.planned_areas))
                     from public.opening_soon_settings s where s.id),
                  jsonb_build_object('on', false, 'city', 'Hyderabad', 'areas', '[]'::jsonb));
$$;

create or replace function public.admin_opening_soon()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('is_on', s.is_on, 'city', s.city, 'areas', to_jsonb(s.planned_areas), 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    -- Stores customers would otherwise find: while it is on they are hidden.
                                    'stores_hidden', (select count(*) from public.stores x where x.kind in ('dark_store', 'godown') and not x.is_demo))
            from public.opening_soon_settings s where s.id);
end;
$$;

-- The city and each area: 1 to 60 characters; repeated areas are kept once, in the order typed.
create or replace function public.admin_set_opening_soon(p_on boolean, p_city text, p_areas text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_city text := nullif(regexp_replace(trim(coalesce(p_city, '')), '\s+', ' ', 'g'), '');
  v_areas text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on is null or v_city is null or char_length(v_city) > 60 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(a order by n), '{}') into v_areas
    from (select distinct on (lower(a)) a, n
            from (select regexp_replace(trim(x), '\s+', ' ', 'g') as a, n from unnest(coalesce(p_areas, '{}')) with ordinality u(x, n)) y
           where a <> '' order by lower(a), n) z;
  if cardinality(v_areas) > 40 or exists (select 1 from unnest(v_areas) a where char_length(a) > 60) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.opening_soon_settings set is_on = p_on, city = v_city, planned_areas = v_areas, updated_by = auth.uid(), updated_at = now()
   where id and (is_on, city, planned_areas) is distinct from (p_on, v_city, v_areas);
  return public.admin_opening_soon();
end;
$$;

-- While it is on, no dark store or godown serves anyone but the company owner.
create or replace function core.opening_soon_hides(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.is_on from public.opening_soon_settings s where s.id), false)
     and not (p_uid is not null and exists (select 1 from public.owners o where o.user_id = p_uid));
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The demo store and the reviewer logins
-- ---------------------------------------------------------------------------------------------
alter table public.stores add column is_demo boolean not null default false;
alter table public.stores add constraint stores_demo_kind check (not is_demo or kind in ('dark_store', 'godown'));
create unique index stores_one_demo_per_kind on public.stores (kind) where is_demo;
comment on column public.stores.is_demo is 'Demo for reviewers (0116): only the reviewer logins reach it; online payments in Cashfree''s test mode.';

-- Marking or unmarking a store as the demo store is logged with the reviewer logins.
create or replace function core.log_store_demo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and not new.is_demo or tg_op = 'UPDATE' and new.is_demo is not distinct from old.is_demo then
    return null;
  end if;
  insert into public.admin_settings_log (setting, admin_id, before, after)
  values ('reviewer_logins', (select p.id from public.profiles p where p.id = auth.uid()),
          case when tg_op = 'UPDATE' then jsonb_build_object('store', old.name, 'demo_store', old.is_demo) end,
          jsonb_build_object('store', new.name, 'demo_store', new.is_demo));
  return null;
end;
$$;
revoke execute on function core.log_store_demo() from public, anon, authenticated, service_role;
create trigger log_store_demo after insert or update of is_demo on public.stores for each row execute function core.log_store_demo();

create table public.reviewer_login_settings (
  id boolean primary key default true check (id),
  is_on boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.reviewer_login_settings (id) values (true) on conflict do nothing;
alter table public.reviewer_login_settings enable row level security;  -- no policies
revoke all on table public.reviewer_login_settings from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.reviewer_login_settings
  for each row execute function core.log_setting_change('reviewer_logins');

-- code_hash is sha256 (hex) of code_salt followed by the code: the plain code is never stored.
create table public.reviewer_logins (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^91[6-9][0-9]{9}$'),
  app text not null check (app in ('customer', 'delivery')),
  code_salt text not null,
  code_hash text not null,
  note text check (note is null or char_length(note) <= 120),
  enabled boolean not null default true,
  -- The login, once the reviewer has logged in.
  user_id uuid references public.profiles (id) on delete set null,
  failed_tries integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reviewer_logins enable row level security;  -- no policies
revoke all on table public.reviewer_logins from public, anon, authenticated, service_role;

-- Every try on a configured number (numbers that are not reviewer logins are never written here).
create table public.reviewer_login_log (
  id bigint generated always as identity primary key,
  login_id uuid references public.reviewer_logins (id) on delete set null,
  phone text not null,
  app text not null,
  outcome text not null check (outcome in ('ok', 'wrong_code', 'locked', 'off', 'disabled', 'wrong_app')),
  detail text,
  at timestamptz not null default now()
);
create index reviewer_login_log_at on public.reviewer_login_log (at desc);
alter table public.reviewer_login_log enable row level security;  -- no policies
revoke all on table public.reviewer_login_log from public, anon, authenticated, service_role;

-- A person logged in with an enabled reviewer login, while reviewer logins are on.
create or replace function core.is_reviewer_user(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_uid is not null
     and coalesce((select s.is_on from public.reviewer_login_settings s where s.id), false)
     and exists (select 1 from public.reviewer_logins r where r.user_id = p_uid and r.enabled);
$$;

-- For the read rules and location_serves (visitors too): whether the caller is a reviewer login.
create or replace function public.is_reviewer()
returns boolean language sql stable security definer set search_path = public as $$
  select core.is_reviewer_user(auth.uid());
$$;

-- The edge functions (payment-options): whether a login is a reviewer login.
create or replace function public.reviewer_user(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select core.is_reviewer_user(p_uid);
$$;

-- Whether an order (or a store, before the order exists) takes Cashfree's test mode: the demo store's.
create or replace function public.payment_test_mode(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.is_demo from public.orders o join public.stores s on s.id = o.store_id where o.id = p_order_id), false);
$$;
create or replace function public.store_test_mode(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.is_demo from public.stores s where s.id = p_store_id), false);
$$;

-- The Cashfree webhook: whether a refund (ours, or Cashfree's id for it) is of a demo store order.
create or replace function public.refund_test_mode(p_refund_id uuid, p_provider_refund_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select bool_and(s.is_demo)
                     from public.refunds r join public.payments p on p.id = r.payment_id
                     join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
                    where r.id = p_refund_id or r.provider_refund_id = p_provider_refund_id), false);
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Who a store serves
-- ---------------------------------------------------------------------------------------------
-- As 0066; the demo store serves only the reviewer logins, wherever they are.
create or replace function public.location_serves(p_store public.stores, p_lat double precision, p_lng double precision)
returns boolean language sql stable as $$
  select case when p_store.is_demo then public.is_reviewer()
              else (p_store.service_area is not null and extensions.st_covers(p_store.service_area, extensions.st_point(p_lng, p_lat)::extensions.geography))
                   or (p_store.service_area is null and extensions.st_dwithin(p_store.location, extensions.st_point(p_lng, p_lat)::extensions.geography, p_store.service_radius_m))
         end;
$$;

-- As 0088 (a godown closed by its hours counts as open), for a given person: a reviewer login gets
-- the demo store of the kind and nothing else; everybody else never the demo store, and while
-- "opening soon" is on no store at all (except the company owner). Dark stores and godowns only.
create or replace function core.find_serving_location_for(p_kind text, p_lat double precision, p_lng double precision, p_uid uuid)
returns public.stores language sql stable security definer set search_path = public as $$
  select jsonb_populate_record(s, jsonb_build_object('is_open', x.state = 'open' and public.ordering_open_for(p_uid)))
    from public.stores s
    cross join lateral (select case when s.kind = 'godown' and public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'closed_hours' then 'open'
                                    else public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) end as state) x
   where p_kind in ('dark_store', 'godown') and s.kind = p_kind
     and case when core.is_reviewer_user(p_uid) then s.is_demo
              else not s.is_demo and not core.opening_soon_hides(p_uid)
                   and ((s.service_area is not null and extensions.st_covers(s.service_area, extensions.st_point(p_lng, p_lat)::extensions.geography))
                        or (s.service_area is null and extensions.st_dwithin(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography, s.service_radius_m)))
         end
   order by x.state = 'open' desc,
            extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;
revoke execute on function core.find_serving_location_for(text, double precision, double precision, uuid) from public, anon, authenticated, service_role;

-- The caller's nearest location of a kind (serving_store and serving_locations show it). Dark stores
-- and godowns are public anyway; it runs with its owner's rights to tell a reviewer login.
create or replace function public.find_serving_location(p_kind text, p_lat double precision, p_lng double precision)
returns public.stores language sql stable security definer set search_path = public as $$
  select * from core.find_serving_location_for(p_kind, p_lat, p_lng, auth.uid());
$$;

-- As 0024; the demo store's orders go only to its own delivery partners (and admins).
create or replace function public.rider_serves_store(p_rider_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
           when (select role from public.profiles where id = p_rider_id) = 'admin' then true
           when exists (select 1 from public.stores where id = p_store_id and is_demo)
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           when exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery')
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           else not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer' and delivery_mode = 'self')
         end;
$$;

-- As 0081; the demo store has no real riders, so the busy rule never pauses it.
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
  if s.is_demo then
    reason := 'rule_off';
  elsif not r.is_on then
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
-- 4. Reviewer logins: the Console
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_reviewer_logins()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'is_on', coalesce((select s.is_on from public.reviewer_login_settings s where s.id), false),
    'logins', coalesce((select jsonb_agg(jsonb_build_object(
               'id', r.id, 'phone', r.phone, 'app', r.app, 'note', r.note, 'enabled', r.enabled, 'linked', r.user_id is not null,
               'last_login_at', r.last_login_at, 'locked_until', case when r.locked_until > now() then r.locked_until end,
               'created_at', r.created_at,
               -- The delivery reviewer's test order waiting in the demo store.
               'test_order', (select o.order_number from public.orders o join public.stores s on s.id = o.store_id
                               where r.app = 'delivery' and r.user_id is not null and s.is_demo and o.rider_id = r.user_id
                                 and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
                               order by o.created_at desc limit 1))
             order by r.app, r.created_at) from public.reviewer_logins r), '[]'::jsonb),
    'demo_stores', coalesce((select jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
               'items', (select count(*) from public.inventory i where i.store_id = s.id and i.listed),
               'in_stock', (select count(*) from public.inventory i where i.store_id = s.id and i.listed and i.quantity - i.reserved > 0))
             order by s.kind) from public.stores s where s.is_demo), '[]'::jsonb),
    'tries', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'phone', l.phone, 'app', l.app, 'outcome', l.outcome, 'detail', l.detail) order by l.at desc, l.id desc)
                         from (select * from public.reviewer_login_log x order by x.at desc, x.id desc limit 30) l), '[]'::jsonb));
end;
$$;

create or replace function public.admin_set_reviewer_logins_on(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.reviewer_login_settings set is_on = p_on, updated_by = auth.uid(), updated_at = now() where id and is_on is distinct from p_on;
  return public.admin_reviewer_logins();
end;
$$;

-- Adds a login (p_id null: phone, app and code needed) or changes one (note, on or off, and a new
-- code when p_code is given; the phone and the app stay). A code is 6 digits and not an easy one.
-- Both reviewer numbers are invited, so they can order while ordering is invite-only.
create or replace function public.admin_save_reviewer_login(p_id uuid, p_phone text, p_app text, p_code text, p_note text, p_enabled boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_code text := nullif(trim(coalesce(p_code, '')), '');
  v_note text := nullif(regexp_replace(trim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
  v_salt text;
  v_row public.reviewer_logins%rowtype;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_code is not null and (v_code !~ '^[0-9]{6}$' or v_code ~ '^(.)\1{5}$' or v_code in ('123456', '654321', '012345', '123123')) then
    raise exception 'WEAK_CODE' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 120 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_code is not null then
    v_salt := encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex');
  end if;
  if p_id is null then
    if v_phone !~ '^91[6-9][0-9]{9}$' then
      raise exception 'INVALID_PHONE' using errcode = 'P0001';
    end if;
    if p_app is null or p_app not in ('customer', 'delivery') or v_code is null then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.reviewer_logins where phone = v_phone) then
      raise exception 'ALREADY_ADDED' using errcode = 'P0001';
    end if;
    insert into public.reviewer_logins (phone, app, code_salt, code_hash, note, enabled, user_id, created_by)
    values (v_phone, p_app, v_salt, encode(sha256(convert_to(v_salt || v_code, 'UTF8')), 'hex'), v_note, coalesce(p_enabled, true),
            (select p.id from public.profiles p where p.phone = v_phone), auth.uid())
    returning id into v_id;
    insert into public.invites (phone, channels, note, created_by) values (v_phone, null, 'Reviewer login (app review)', auth.uid())
    on conflict (phone) do nothing;
    insert into public.admin_settings_log (setting, admin_id, before, after)
    values ('reviewer_logins', auth.uid(), null, jsonb_build_object('phone', v_phone, 'app', p_app, 'note', v_note, 'enabled', coalesce(p_enabled, true)));
    return v_id;
  end if;
  select * into v_row from public.reviewer_logins where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.reviewer_logins
     set note = v_note, enabled = coalesce(p_enabled, enabled),
         code_salt = coalesce(v_salt, code_salt),
         code_hash = case when v_code is null then code_hash else encode(sha256(convert_to(v_salt || v_code, 'UTF8')), 'hex') end,
         failed_tries = case when v_code is null then failed_tries else 0 end,
         locked_until = case when v_code is null then locked_until end,
         updated_at = now()
   where id = p_id;
  if v_row.note is distinct from v_note or v_row.enabled is distinct from coalesce(p_enabled, v_row.enabled) or v_code is not null then
    insert into public.admin_settings_log (setting, admin_id, before, after)
    values ('reviewer_logins', auth.uid(),
            jsonb_build_object('phone', v_row.phone, 'note', v_row.note, 'enabled', v_row.enabled),
            -- Never the code itself: only that it changed.
            jsonb_build_object('phone', v_row.phone, 'note', v_note, 'enabled', coalesce(p_enabled, v_row.enabled))
              || case when v_code is not null then jsonb_build_object('code', 'changed') else '{}'::jsonb end);
  end if;
  return p_id;
end;
$$;

-- Removes a login; its invite goes too when it was made for it. The account itself stays (its
-- orders are records), but it is no longer a reviewer login, so it never reaches the demo store.
create or replace function public.admin_remove_reviewer_login(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row public.reviewer_logins%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.reviewer_logins where id = p_id returning * into v_row;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  delete from public.invites where phone = v_row.phone and note = 'Reviewer login (app review)';
  if v_row.user_id is not null then
    delete from public.store_members m using public.stores s
     where m.store_id = s.id and s.is_demo and m.user_id = v_row.user_id and m.role = 'delivery';
  end if;
  insert into public.admin_settings_log (setting, admin_id, before, after)
  values ('reviewer_logins', auth.uid(), jsonb_build_object('phone', v_row.phone, 'app', v_row.app, 'note', v_row.note), null);
end;
$$;

-- Demo stock: every listed item of the demo store gets at least p_units (an admin's stock entry,
-- 'adjustment' lines named DEMO). Loose sizes come from their basin, which is stocked instead.
create or replace function public.admin_demo_store_stock(p_store_id uuid, p_units integer default 50)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_units is null or p_units not between 1 and 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and is_demo) then
    raise exception 'NOT_A_DEMO_STORE' using errcode = 'P0001';
  end if;
  for r in
    select i.product_id, i.quantity
      from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and (i.listed or p.is_basin) and p.is_active and i.quantity < p_units
       and not exists (select 1 from public.loose_size_of(i.product_id) z where z.group_id is not null)
     order by i.product_id
  loop
    perform public.apply_stock_change(p_store_id, r.product_id, p_units - r.quantity, 'adjustment', 'DEMO', 'Demo stock for app review (not real goods)');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Reviewer logins: logging in (the reviewer-login edge function, with the service key)
-- ---------------------------------------------------------------------------------------------
-- Checks a fixed code. A number that is not a reviewer login answers {ok: false} and is not logged
-- (customers' typos stay out of the log). Five wrong codes lock the number for 15 minutes.
create or replace function public.reviewer_login_check(p_phone text, p_code text, p_app text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v public.reviewer_logins%rowtype;
  v_outcome text;
  v_user uuid;
begin
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  select * into v from public.reviewer_logins where phone = v_phone for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  v_outcome := case when not coalesce((select s.is_on from public.reviewer_login_settings s where s.id), false) then 'off'
                    when not v.enabled then 'disabled'
                    when v.app is distinct from p_app then 'wrong_app'
                    when v.locked_until > now() then 'locked'
                    when coalesce(p_code, '') !~ '^[0-9]{6}$' or encode(sha256(convert_to(v.code_salt || p_code, 'UTF8')), 'hex') <> v.code_hash then 'wrong_code'
               end;
  if v_outcome = 'wrong_code' then
    update public.reviewer_logins
       set failed_tries = case when failed_tries + 1 >= 5 then 0 else failed_tries + 1 end,
           locked_until = case when failed_tries + 1 >= 5 then now() + interval '15 minutes' else locked_until end
     where id = v.id;
  end if;
  if v_outcome is not null then
    insert into public.reviewer_login_log (login_id, phone, app, outcome, detail)
    values (v.id, v.phone, coalesce(p_app, '?'), v_outcome, case when v_outcome = 'wrong_code' and v.failed_tries + 1 >= 5 then 'Locked for 15 minutes' end);
    return jsonb_build_object('ok', false);
  end if;
  update public.reviewer_logins set failed_tries = 0, locked_until = null where id = v.id;
  v_user := coalesce((select p.id from public.profiles p where p.id = v.user_id), (select p.id from public.profiles p where p.phone = v.phone));
  return jsonb_build_object('ok', true, 'login_id', v.id, 'user_id', v_user, 'phone', v.phone, 'app', v.app);
end;
$$;

-- The session is open: link the login. The delivery reviewer becomes a delivery partner of the demo
-- dark store only, with a test order waiting there. Answers the test order's number (or null).
create or replace function public.reviewer_login_ready(p_login_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.reviewer_logins%rowtype;
  v_store uuid;
  v_order text;
begin
  update public.reviewer_logins set user_id = p_user_id, last_login_at = now(), updated_at = now() where id = p_login_id returning * into v;
  if not found or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.app = 'delivery' then
    select id into v_store from public.stores where is_demo and kind = 'dark_store';
    -- A customer login becomes a rider; staff and admins keep their role.
    update public.profiles set role = 'rider' where id = p_user_id and role = 'customer';
    if v_store is not null then
      insert into public.store_members (store_id, user_id, role) values (v_store, p_user_id, 'delivery') on conflict (store_id, user_id) do nothing;
      v_order := core.demo_order_ensure(p_user_id);
    end if;
  end if;
  insert into public.reviewer_login_log (login_id, phone, app, outcome, detail)
  values (v.id, v.phone, v.app, 'ok', case when v_order is not null then 'Test order ' || v_order || ' waiting' end);
  return jsonb_build_object('test_order', v_order);
end;
$$;

-- The send-sms hook: no SMS goes to a reviewer number (they log in with their fixed code).
create or replace function public.reviewer_login_skips_sms(p_phone text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.reviewer_logins r
                  where r.phone = regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^(?=[6-9][0-9]{9}$)', '91'));
$$;

-- One test order waiting for the delivery reviewer in the demo dark store: placed by the system with
-- place_order for the customer reviewer (or, without one, for the delivery reviewer), cash on
-- delivery, to a test address at the store, ready for pick-up and assigned to them, delivery code
-- 1234. Not AI: a fixed rule of the reviewer logins. Answers the order's number, or null when the
-- demo store has nothing in stock.
create or replace function core.demo_order_ensure(p_rider uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_number text;
  v_customer uuid;
  v_address uuid;
  v_items jsonb;
  v_placed jsonb;
  v_order uuid;
begin
  select * into v_store from public.stores where is_demo and kind = 'dark_store';
  if not found then
    return null;
  end if;
  select o.order_number into v_number from public.orders o
   where o.store_id = v_store.id and o.rider_id = p_rider and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
   order by o.created_at desc limit 1;
  if v_number is not null then
    return v_number;
  end if;
  v_customer := coalesce((select r.user_id from public.reviewer_logins r join public.profiles p on p.id = r.user_id
                           where r.app = 'customer' and r.enabled order by r.created_at limit 1), p_rider);
  select a.id into v_address from public.addresses a where a.user_id = v_customer and a.line1 = 'Test address for app review' limit 1;
  if v_address is null then
    insert into public.addresses (user_id, label, recipient_name, line1, line2, city, state, pincode, lat, lng)
    values (v_customer, 'other', 'App review', 'Test address for app review', v_store.address, 'Hyderabad', 'Telangana',
            coalesce(substring(v_store.address from '[1-9][0-9]{5}'), '500001'), v_store.lat, v_store.lng)
    returning id into v_address;
  end if;
  select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'quantity', 1)) into v_items
    from (select i.product_id from public.inventory i join public.products p on p.id = i.product_id
           where i.store_id = v_store.id and i.listed and p.is_active and not p.is_basin and i.quantity - i.reserved >= 1
           order by p.name, p.id limit 2) x;
  if v_items is null then
    return null;
  end if;
  -- As Console 2's orders: the store's hours and the busy rule do not hold it back.
  perform set_config('ration.any_hours', 'on', true);
  v_placed := public.place_order(v_customer, v_store.id, v_address, v_items, 'cod'::public.payment_method, null, 0,
                                 'Test order for app review: no real goods and no real money. The delivery code is 1234.', null, null, false);
  perform set_config('ration.any_hours', '', true);
  v_order := (v_placed->>'order_id')::uuid;
  update public.order_delivery_codes set code = '1234' where order_id = v_order;
  perform public.advance_order(v_order, 'ready', null, 'Test order for app review: ready for the delivery reviewer');
  update public.orders set rider_id = p_rider where id = v_order;
  return v_placed->>'order_number';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Placing an order (as 0089): the serving check names the customer (a reviewer login gets the
--    demo store; place_order runs with the service key, where there is no auth.uid()).
-- ---------------------------------------------------------------------------------------------
create or replace function public.place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_coupon_code text default null,
  p_tip bigint default 0,
  p_customer_note text default null,
  p_expected_total bigint default null,
  p_slot_start timestamptz default null,
  p_use_wallet boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_coupon public.coupons%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_price bigint;
  v_subtotal bigint := 0;
  v_mrp_total bigint := 0;
  v_base_delivery bigint := 0;
  v_delivery bigint := 0;
  v_small_order bigint := 0;
  v_handling bigint := 500;
  v_discount bigint := 0;
  v_free_delivery boolean := false;
  v_tip bigint := greatest(0, least(coalesce(p_tip, 0), 10000));
  v_total bigint;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_redeemed integer;
  v_slot_end timestamptz;
  v_remaining integer;
  v_method public.payment_method := p_payment_method;
  v_balance bigint;
  v_wallet bigint := 0;
begin
  -- The launch event: nobody orders while ordering is closed, except the company owner.
  perform public.ordering_check(p_user_id);
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;

  select * into v_store from public.stores where id = p_store_id for share;
  if not found or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- B2B orders go through retailer confirmation (b2b_place_order), not here.
  if v_store.kind = 'retailer' then
    raise exception 'B2B_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, public.channel_of(v_store.kind)) then
    raise exception '%', case when (select is_enabled from public.sections where channel = public.channel_of(v_store.kind)) then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  -- The address must be served by the requested location, and it must be the nearest of its
  -- kind (customers do not choose their dark store or godown).
  if (select id from core.find_serving_location_for(v_store.kind, v_address.lat, v_address.lng, p_user_id)) is distinct from p_store_id then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;

  -- 2-day orders book a delivery slot; one booking at a time per slot so it cannot overfill.
  if v_store.kind = 'godown' then
    if p_slot_start is null then
      raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtext(p_store_id::text || p_slot_start::text));
    select a.slot_end, a.remaining into v_slot_end, v_remaining from public.available_slots(p_store_id) a where a.slot_start = p_slot_start;
    if v_slot_end is null then
      raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
    end if;
    if v_remaining < 1 then
      raise exception 'SLOT_FULL' using errcode = 'P0001';
    end if;
  end if;

  -- Price every line from the database, locking inventory rows in a stable order.
  for v_item in
    select (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity
    from jsonb_array_elements(p_items) e
    order by (e->>'product_id')
  loop
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 50 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select * into v_product from public.products where id = v_item.product_id and is_active;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE:%', v_item.product_id using errcode = 'P0001';
    end if;
    select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_item.product_id for update;
    if not found or (v_inv.quantity - v_inv.reserved) < v_item.quantity then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = 'P0001';
    end if;
    v_price := coalesce(v_inv.price_override, v_product.price);
    v_subtotal := v_subtotal + v_price * v_item.quantity;
    v_mrp_total := v_mrp_total + v_product.mrp * v_item.quantity;
    update public.inventory set reserved = reserved + v_item.quantity where store_id = p_store_id and product_id = v_item.product_id;
    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name, 'unit_label', v_product.unit_label,
      'image_url', v_product.images[1], 'quantity', v_item.quantity, 'unit_price', v_price,
      'mrp', v_product.mrp, 'line_total', v_price * v_item.quantity
    );
  end loop;

  -- Fees
  v_base_delivery := case when v_subtotal >= v_store.free_delivery_above then 0 else v_store.delivery_fee end;
  v_small_order := case when v_subtotal < v_store.min_order_amount then 2000 else 0 end;

  -- Coupon
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons where upper(code) = upper(trim(p_coupon_code)) and is_active
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()) for update;
    if not found then
      raise exception 'COUPON_INVALID' using errcode = 'P0001';
    end if;
    if v_subtotal < v_coupon.min_order_amount then
      raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order_amount using errcode = 'P0001';
    end if;
    if v_coupon.total_limit is not null and v_coupon.used_count >= v_coupon.total_limit then
      raise exception 'COUPON_EXHAUSTED' using errcode = 'P0001';
    end if;
    select count(*) into v_redeemed from public.coupon_redemptions where coupon_id = v_coupon.id and user_id = p_user_id;
    if v_redeemed >= v_coupon.per_user_limit then
      raise exception 'COUPON_ALREADY_USED' using errcode = 'P0001';
    end if;
    if v_coupon.first_order_only and exists (select 1 from public.orders where user_id = p_user_id and status not in ('cancelled', 'pending_payment')) then
      raise exception 'COUPON_FIRST_ORDER_ONLY' using errcode = 'P0001';
    end if;
    if v_coupon.discount_type = 'free_delivery' then
      v_free_delivery := true;
      v_discount := v_base_delivery;
    elsif v_coupon.discount_type = 'flat' then
      v_discount := least(v_coupon.discount_value, v_subtotal);
    else
      v_discount := least(floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint, coalesce(v_coupon.max_discount, v_subtotal), v_subtotal);
    end if;
  end if;

  v_delivery := case when v_free_delivery then 0 else v_base_delivery end;
  v_total := greatest(0, v_subtotal - (case when v_free_delivery then 0 else v_discount end)) + v_delivery + v_small_order + v_handling + v_tip;

  -- The customer confirmed a total; if prices, fees or the coupon changed since, show them the new one.
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;

  -- The wallet pays what it can (the balance as it is now, the profile locked until the order is
  -- saved); when it covers everything this is a wallet order.
  if coalesce(p_use_wallet, false) and v_method <> 'ration_wallet' then
    select wallet_balance into v_balance from public.profiles where id = p_user_id for update;
    v_wallet := least(greatest(coalesce(v_balance, 0), 0), v_total);
    if v_wallet >= v_total then
      v_method := 'ration_wallet';
      v_wallet := 0;
    end if;
  end if;

  insert into public.orders (
    user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee,
    handling_fee, tip, total, coupon_code, promised_at, customer_note, slot_start, slot_end
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when v_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    v_method, v_subtotal, v_discount, v_delivery, v_handling + v_small_order, v_tip, v_total,
    case when v_coupon.id is not null then v_coupon.code else null end,
    coalesce(v_slot_end, now() + make_interval(mins => v_store.promised_minutes)), p_customer_note,
    case when v_slot_end is not null then p_slot_start end, v_slot_end
  ) returning id into v_order_id;

  insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
  select v_order_id, (l->>'product_id')::uuid, l->>'name', l->>'unit_label', l->>'image_url',
         (l->>'quantity')::int, (l->>'unit_price')::bigint, (l->>'mrp')::bigint, (l->>'line_total')::bigint
  from jsonb_array_elements(v_lines) l;

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, p_user_id, v_order_id);
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

  if v_method = 'ration_wallet' then
    update public.profiles set wallet_balance = wallet_balance - v_total where id = p_user_id and wallet_balance >= v_total;
    if not found then
      raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
    end if;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_total, 'order_debit', v_order_id, 'Order payment');
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_total, 'captured');
  else
    -- The wallet's part first, so the open payment below is the rest.
    if v_wallet > 0 then
      update public.profiles set wallet_balance = wallet_balance - v_wallet where id = p_user_id and wallet_balance >= v_wallet;
      if not found then
        raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
      end if;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_wallet, 'order_debit', v_order_id, 'Order payment (part)');
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_wallet, 'captured');
    end if;
    if v_method = 'cod' then
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'cod', 'cod', v_total - v_wallet, 'created');
    else
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'razorpay', v_method, v_total - v_wallet, 'created');
    end if;
  end if;

  perform public.append_order_event(v_order_id, (select status from public.orders where id = v_order_id),
    case when v_wallet > 0 then format('Order created: ₹%s from the RATION wallet, ₹%s %s', public.rupees_text(v_wallet), public.rupees_text(v_total - v_wallet),
                                       case when v_method = 'cod' then 'on delivery' else 'online' end)
         else 'Order created' end, p_user_id);
  -- clear the server-side cart mirror if any
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', (select order_number from public.orders where id = v_order_id),
    'status', (select status from public.orders where id = v_order_id),
    'total', v_total,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_delivery,
    'handling_fee', v_handling + v_small_order,
    'tip', v_tip,
    'payment_method', v_method,
    'wallet_paid', case when v_method = 'ration_wallet' then v_total else v_wallet end,
    'to_pay', case when v_method = 'ration_wallet' then 0 else v_total - v_wallet end
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.opening_soon_hides(uuid), core.is_reviewer_user(uuid), core.demo_order_ensure(uuid) from public, anon, authenticated, service_role;

-- Open without a login (no-login.sql lists them): what visitors read, and the serving answers.
revoke execute on function public.opening_soon(), public.is_reviewer(), public.find_serving_location(text, double precision, double precision) from public;
grant execute on function public.opening_soon(), public.is_reviewer(), public.find_serving_location(text, double precision, double precision) to anon, authenticated, service_role;

-- The Console (each checks for an admin itself).
revoke execute on function public.admin_opening_soon(), public.admin_set_opening_soon(boolean, text, text[]),
  public.admin_reviewer_logins(), public.admin_set_reviewer_logins_on(boolean),
  public.admin_save_reviewer_login(uuid, text, text, text, text, boolean), public.admin_remove_reviewer_login(uuid),
  public.admin_demo_store_stock(uuid, integer) from public, anon, service_role;
grant execute on function public.admin_opening_soon(), public.admin_set_opening_soon(boolean, text, text[]),
  public.admin_reviewer_logins(), public.admin_set_reviewer_logins_on(boolean),
  public.admin_save_reviewer_login(uuid, text, text, text, text, boolean), public.admin_remove_reviewer_login(uuid),
  public.admin_demo_store_stock(uuid, integer) to authenticated;

-- The edge functions only (service key).
revoke execute on function public.reviewer_login_check(text, text, text), public.reviewer_login_ready(uuid, uuid),
  public.reviewer_login_skips_sms(text), public.reviewer_user(uuid), public.payment_test_mode(uuid), public.store_test_mode(uuid),
  public.refund_test_mode(uuid, text)
  from public, anon, authenticated;
grant execute on function public.reviewer_login_check(text, text, text), public.reviewer_login_ready(uuid, uuid),
  public.reviewer_login_skips_sms(text), public.reviewer_user(uuid), public.payment_test_mode(uuid), public.store_test_mode(uuid),
  public.refund_test_mode(uuid, text)
  to service_role;
