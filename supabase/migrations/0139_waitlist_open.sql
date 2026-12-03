-- 0139 (waitlist build): the waitlist without a login, decided by the owner on 30 Nov 2026 (option B:
-- while Opening soon is on nobody can log in without real SMS, and real SMS waits for DLT, Stage 2).
--
-- "Join the list" on the website and in the app asks a name, an Indian mobile number (10 digits from 6
-- to 9) and an area; no login and no SMS. The rules:
--   * each number once per area (again: "You're already on the list");
--   * at most N numbers a day from one phone or computer (Console > Main > Area waitlist > Daily
--     limit, 4 to start), and at most M a day from one internet address (20 to start: Indian mobile
--     networks put many people behind one address, so this one is wider). "A day" is the India day.
--     The phone or computer is the app's install id, or the website's browser id; the address is the
--     one the request came from. Both arrive only as one-way hashes (the waitlist-join function makes
--     them), and the record of tries is deleted after two days;
--   * on the website the "are you human?" check (Cloudflare Turnstile, checked by the waitlist-join
--     function exactly as login-code does) before anything is saved.
-- Nobody calls the database for this directly: the waitlist-join function (no login needed) checks the
-- human check and calls waitlist_join_open with the service key; anon and logged-in callers are
-- refused here (supabase/tests/no-login.sql says so).
--
-- When an area opens, an admin presses "Queue We're now open" for it in Console > Main > Area waitlist: each number
-- waiting there gets one message, queued now and sent once SMS works (Stage 2); the Console shows how
-- many are queued and sent. A sign-up that is not real can be deleted (Joined today > Delete). A number
-- is deleted when its person asks (an admin's "Remove a number"),
-- once its message is sent, and in any case after the area waitlist's months (catalog_settings, 0084).
-- Logged-in customers keep the existing "Tell me when you deliver here" (join_area_waitlist, 0084).
--
-- New: waitlist_settings, open_waitlist, open_waitlist_tries, open_waitlist_log; waitlist_join_open
-- (service key only), admin_open_waitlist, admin_set_waitlist_limits, admin_open_waitlist_queue,
-- admin_open_waitlist_remove, admin_open_waitlist_delete, core.open_waitlist_area_key, purge_open_waitlist.
-- Replaced: purge_housekeeping (latest 0127; now also purges this waitlist).

-- ---------------------------------------------------------------------------------------------
-- 1. The daily limits (Console > Main > Area waitlist > Daily limit)
-- ---------------------------------------------------------------------------------------------
create table public.waitlist_settings (
  id boolean primary key default true check (id),
  -- Different numbers a day from one phone (the app's install id) or computer (the browser's id).
  per_device_day integer not null default 4 check (per_device_day between 1 and 50),
  -- Different numbers a day from one internet address (shared by many on mobile networks).
  per_network_day integer not null default 20 check (per_network_day between 1 and 1000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.waitlist_settings (id) values (true) on conflict do nothing;
alter table public.waitlist_settings enable row level security;  -- no policies: the functions below
revoke all on table public.waitlist_settings from public, anon, authenticated;
grant select on table public.waitlist_settings to service_role;
create trigger log_setting_change after update on public.waitlist_settings
  for each row execute function core.log_setting_change('waitlist_open');
comment on table public.waitlist_settings is 'The waitlist without a login (0139): how many different numbers a day one phone or computer, and one internet address, may put on the list.';

-- ---------------------------------------------------------------------------------------------
-- 2. The sign-ups
-- ---------------------------------------------------------------------------------------------
-- The area as the list compares it: lower case, spaces trimmed and single.
create or replace function core.open_waitlist_area_key(p_area text)
returns text language sql immutable set search_path = pg_catalog as $$
  select lower(regexp_replace(btrim(coalesce(p_area, '')), '\s+', ' ', 'g'));
$$;
revoke execute on function core.open_waitlist_area_key(text) from public, anon, authenticated, service_role;

create table public.open_waitlist (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  -- As every RATION phone is kept: 91 and the 10 digits.
  phone text not null check (phone ~ '^91[6-9][0-9]{9}$'),
  area text not null check (char_length(area) between 1 and 60),
  area_key text generated always as (core.open_waitlist_area_key(area)) stored,
  -- The place the visitor had chosen, when they had (for the map of where to open next).
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  source text not null check (source in ('web', 'app')),
  -- The visitor's "yes" to one "We're now open" message (the tick on the form).
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- "We're now open": queued by an admin when the area opens; sent once SMS works (Stage 2).
  open_message text check (open_message in ('queued', 'sent')),
  open_queued_at timestamptz,
  open_queued_by uuid references public.profiles (id) on delete set null,
  open_sent_at timestamptz,
  constraint open_waitlist_once_per_area unique (phone, area_key),
  constraint open_waitlist_message_times check ((open_message is null) = (open_queued_at is null) and (open_sent_at is null or open_message = 'sent'))
);
create index open_waitlist_area_idx on public.open_waitlist (area_key);
alter table public.open_waitlist enable row level security;  -- no policies: the functions below
revoke all on table public.open_waitlist from public, anon, authenticated;
grant select on table public.open_waitlist to service_role;
comment on table public.open_waitlist is 'The waitlist without a login (0139): name, phone and area, with consent for one "We''re now open" message. Deleted on request, once the message is sent, or after catalog_settings.area_waitlist_months.';

-- Every accepted try (joined, or already on the list) and every one the limits turned away, for the
-- daily limits and the Console's "turned away today". Only hashes; deleted after two days.
create table public.open_waitlist_tries (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  device text not null check (char_length(device) between 8 and 128),
  network text check (network is null or char_length(network) between 8 and 128),
  phone_hash text not null,
  outcome text not null check (outcome in ('joined', 'already', 'limited'))
);
create index open_waitlist_tries_device_idx on public.open_waitlist_tries (device, at);
create index open_waitlist_tries_network_idx on public.open_waitlist_tries (network, at) where network is not null;
alter table public.open_waitlist_tries enable row level security;
revoke all on table public.open_waitlist_tries from public, anon, authenticated;
grant select on table public.open_waitlist_tries to service_role;

-- What admins did with the list, under their name: an area's messages queued, a number removed on
-- request, a sign-up deleted (numbers kept only as their last 4 digits).
create table public.open_waitlist_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid references public.profiles (id) on delete set null,
  action text not null check (action in ('queued', 'removed', 'deleted')),
  area text,
  phone_end text check (phone_end is null or phone_end ~ '^[0-9]{4}$'),
  count integer not null
);
alter table public.open_waitlist_log enable row level security;
revoke all on table public.open_waitlist_log from public, anon, authenticated;
grant select on table public.open_waitlist_log to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Joining (the waitlist-join function, with the service key)
-- ---------------------------------------------------------------------------------------------
-- Answers {"status": "joined"} or {"status": "already"}. Refusals: CONSENT_REQUIRED, NAME_REQUIRED,
-- INVALID_PHONE, AREA_REQUIRED, ALREADY_SERVED (the chosen place is served now), DAILY_LIMIT (this phone
-- or computer, or this internet address, has put its numbers on the list today), BAD_REQUEST.
create or replace function public.waitlist_join_open(p_name text, p_phone text, p_area text, p_lat double precision, p_lng double precision,
                                                     p_pincode text, p_source text, p_device text, p_network text, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_area text := regexp_replace(btrim(coalesce(p_area, '')), '\s+', ' ', 'g');
  v_pin text := nullif(regexp_replace(coalesce(p_pincode, ''), '\D', '', 'g'), '');
  v_device text := nullif(btrim(coalesce(p_device, '')), '');
  v_network text := nullif(btrim(coalesce(p_network, '')), '');
  v_phone text;
  v_hash text;
  v_settings public.waitlist_settings;
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
begin
  if p_source is null or p_source not in ('web', 'app') or v_device is null or char_length(v_device) not between 8 and 128
     or (v_network is not null and char_length(v_network) not between 8 and 128) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_name = '' then
    raise exception 'NAME_REQUIRED' using errcode = 'P0001';
  end if;
  -- 10 digits, or with 91 or 0 in front; the first of the 10 from 6 to 9 (real Indian mobiles).
  if length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  if v_digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  v_phone := '91' || v_digits;
  if v_area = '' or char_length(v_area) > 60 then
    raise exception 'AREA_REQUIRED' using errcode = 'P0001';
  end if;
  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    v_lat := null;
    v_lng := null;
  end if;
  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    v_pin := null;
  end if;
  -- A chosen place a store already serves needs no list (never while Opening soon is on).
  if v_lat is not null and ((public.find_serving_location('dark_store', v_lat, v_lng)).id is not null
                            or (public.find_serving_location('godown', v_lat, v_lng)).id is not null) then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;

  -- One at a time per phone or computer and per address, so two quick tries cannot both slip under.
  perform pg_advisory_xact_lock(hashtextextended('open_waitlist:device:' || v_device, 0));
  if v_network is not null then
    perform pg_advisory_xact_lock(hashtextextended('open_waitlist:network:' || v_network, 0));
  end if;
  select * into v_settings from public.waitlist_settings where id;
  v_hash := core.phone_one_way(v_phone);
  -- A number tried before today from here does not count twice.
  if (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.device = v_device and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_device_day, 4)
     or (v_network is not null and (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.network = v_network and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_network_day, 20)) then
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'limited');
    -- Raised after the insert would undo it; the refusal is answered instead (the function says DAILY_LIMIT).
    return jsonb_build_object('status', 'limited');
  end if;

  if exists (select 1 from public.open_waitlist w where w.phone = v_phone and w.area_key = core.open_waitlist_area_key(v_area)) then
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'already');
    return jsonb_build_object('status', 'already');
  end if;
  insert into public.open_waitlist (name, phone, area, lat, lng, pincode, source)
  values (v_name, v_phone, v_area, v_lat, v_lng, v_pin, p_source);
  insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'joined');
  return jsonb_build_object('status', 'joined');
end;
$$;
-- Only the waitlist-join function (the service key) calls it: never without a login, never a customer.
revoke execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. The Console (admins; Console 1, so Console 2 has it too)
-- ---------------------------------------------------------------------------------------------
-- The limits, each area with its counts (the planned areas too, at 0), every sign-up for the
-- download, what was turned away today, and the last things admins did.
create or replace function public.admin_open_waitlist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'per_device_day', (select per_device_day from public.waitlist_settings where id),
    'per_network_day', (select per_network_day from public.waitlist_settings where id),
    'months', (select area_waitlist_months from public.catalog_settings),
    'areas', coalesce((
      select jsonb_agg(jsonb_build_object('area', a.area, 'total', a.total, 'waiting', a.waiting, 'queued', a.queued, 'sent', a.sent,
                                          'planned', a.planned, 'last_at', a.last_at) order by a.total desc, lower(a.area))
        from (
          select coalesce(min(w.area), min(p.area)) as area,
                 count(w.id) as total,
                 count(w.id) filter (where w.open_message is null) as waiting,
                 count(w.id) filter (where w.open_message = 'queued') as queued,
                 count(w.id) filter (where w.open_message = 'sent') as sent,
                 bool_or(p.area is not null) as planned,
                 max(w.created_at) as last_at
            from public.open_waitlist w
            full join (select distinct on (core.open_waitlist_area_key(x)) x as area, core.open_waitlist_area_key(x) as area_key
                         from public.opening_soon_settings s, unnest(s.planned_areas) x where s.id) p on p.area_key = w.area_key
           group by coalesce(w.area_key, p.area_key)) a), '[]'::jsonb),
    'signups', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'phone', w.phone, 'area', w.area, 'pincode', w.pincode, 'lat', w.lat, 'lng', w.lng,
                                          'source', w.source, 'created_at', w.created_at, 'open_message', w.open_message,
                                          'open_queued_at', w.open_queued_at, 'open_sent_at', w.open_sent_at) order by w.created_at desc)
        from public.open_waitlist w), '[]'::jsonb),
    'today', jsonb_build_object(
      'joined', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'joined'),
      'already', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'already'),
      'limited', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'limited')),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'area', l.area, 'phone_end', l.phone_end, 'count', l.count,
                                          'admin_name', (select p.full_name from public.profiles p where p.id = l.admin_id)) order by l.at desc)
        from (select * from public.open_waitlist_log order by at desc limit 20) l), '[]'::jsonb));
end;
$$;

-- Console > Main > Area waitlist > Daily limit: the two daily limits (logged as every setting).
create or replace function public.admin_set_waitlist_limits(p_per_device_day integer, p_per_network_day integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_per_device_day is null or p_per_device_day not between 1 and 50 or p_per_network_day is null or p_per_network_day not between 1 and 1000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.waitlist_settings set per_device_day = p_per_device_day, per_network_day = p_per_network_day, updated_by = auth.uid(), updated_at = now()
   where id and (per_device_day, per_network_day) is distinct from (p_per_device_day, p_per_network_day);
  return (select jsonb_build_object('per_device_day', s.per_device_day, 'per_network_day', s.per_network_day, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by))
            from public.waitlist_settings s where s.id);
end;
$$;

-- The area has opened: one "We're now open" for each number waiting there, queued (sent once SMS
-- works, Stage 2). Never automatic: an admin presses it. Answers how many were queued.
create or replace function public.admin_open_waitlist_queue(p_area text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_key text := core.open_waitlist_area_key(p_area);
  n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_key = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.open_waitlist set open_message = 'queued', open_queued_at = now(), open_queued_by = auth.uid()
   where area_key = v_key and open_message is null;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.open_waitlist_log (admin_id, action, area, count)
    values (auth.uid(), 'queued', (select min(area) from public.open_waitlist where area_key = v_key), n);
  end if;
  return n;
end;
$$;

-- The person asked for their number to go: every area it waits for, and its tries, deleted.
-- Answers how many sign-ups went (INVALID_PHONE for a number that is not a 10-digit Indian mobile).
create or replace function public.admin_open_waitlist_remove(p_phone text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  if v_digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  delete from public.open_waitlist where phone = '91' || v_digits;
  get diagnostics n = row_count;
  delete from public.open_waitlist_tries where phone_hash = core.phone_one_way('91' || v_digits);
  insert into public.open_waitlist_log (admin_id, action, phone_end, count) values (auth.uid(), 'removed', right(v_digits, 4), n);
  return n;
end;
$$;

-- Joined today > Delete: one sign-up that is not real. Answers 1, or 0 when it was gone already.
create or replace function public.admin_open_waitlist_delete(p_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  w public.open_waitlist;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.open_waitlist where id = p_id returning * into w;
  if w.id is null then
    return 0;
  end if;
  insert into public.open_waitlist_log (admin_id, action, area, phone_end, count) values (auth.uid(), 'deleted', w.area, right(w.phone, 4), 1);
  return 1;
end;
$$;

revoke execute on function public.admin_open_waitlist(), public.admin_set_waitlist_limits(integer, integer),
  public.admin_open_waitlist_queue(text), public.admin_open_waitlist_remove(text), public.admin_open_waitlist_delete(uuid) from public, anon;
grant execute on function public.admin_open_waitlist(), public.admin_set_waitlist_limits(integer, integer),
  public.admin_open_waitlist_queue(text), public.admin_open_waitlist_remove(text), public.admin_open_waitlist_delete(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. Deleting: tries after two days; a sign-up once its message is sent, or after the months
-- ---------------------------------------------------------------------------------------------
create or replace function public.purge_open_waitlist()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from public.open_waitlist_tries where at < now() - interval '2 days';
  delete from public.open_waitlist
   where open_message = 'sent'
      or created_at < now() - make_interval(months => (select area_waitlist_months from public.catalog_settings));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.purge_open_waitlist() from public, anon, authenticated;

-- The nightly housekeeping (latest: 0127) also purges the waitlist without a login.
create or replace function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
  perform public.purge_area_waitlist();
  perform core.purge_location_requests();
  perform public.purge_open_waitlist();
end;
$$;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;
