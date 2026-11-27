-- 0120: Orders for family or someone else, sharing an order, asking for a location, and what the
-- rider sees (forothers build, decided 28 Nov 2026; mockup screens 6 "Who is this order for?" and
-- 11 "Rider delivering to someone else"). docs/for-others.md explains the flow for the apps.
--
-- 1. Who an address is for: addresses.kind ('mine', 'family', 'someone_else') and for_name (a
--    family address's name, e.g. "Amma & Nanna"). addresses.saved = false is a one-time address for
--    someone else ("Save Ravi for next time" off): hidden from the address lists, and removed as soon
--    as an order is placed with it (the order keeps it in address_snapshot, as every order does).
--    orders.for_whom ('me', 'family', 'someone_else') follows the address's kind when the order is
--    saved (a trigger, so every way of placing an order carries it; place_order is not replaced).
-- 2. "Is this order for someone else?" address_is_new(lat, lng): true when the point is farther than
--    Settings > Order for someone else (default 300 m) from every saved address of the customer's
--    own. A fixed rule the team sets, not AI. With no saved address of their own yet it is false
--    (the first address a customer adds is almost always theirs; we never ask without a reason).
-- 3. Sharing an order (no SMS): create_order_share gives a private token for
--    https://rationmart.in/track/<token>, shared through WhatsApp or any app. order_by_share_token
--    needs a login (the receiver has the app) and shows only the status timeline, the promise, the
--    store's name, the rider's first name, the item count, the area and who sent it: no prices, no
--    phone numbers, no street address. The link stops working when the customer turns sharing off,
--    or a set time (default 24 hours) after the order is delivered or cancelled.
-- 4. Asking for a location (no SMS): create_location_request(receiver name) gives a token for
--    https://rationmart.in/where/<token>. The receiver (logged in, in the app) picks the point and may
--    share their phone number for this delivery (answer_location_request); the requester reads it
--    back in checkout (my_location_request, polled). Expires after a set time (default 24 hours);
--    answers are deleted two days after they expire.
-- 5. The rider: rider_order_contacts gives, for the rider's own open order, who receives it and, only
--    for orders for family or someone else, the first name and phone of the person who ordered (to
--    call only if the receiver doesn't pick up). No phone number once the order is delivered or
--    cancelled (DPDP: shown only while needed). rider_log_call_orderer logs a call to the person who
--    ordered beside the usual call log (rider_log_call, unchanged).
--
-- Tables altered: addresses (kind, for_name, saved, location_request_id; two checks; trigger
-- addresses_location_request), orders (for_whom; triggers orders_for_whom, orders_one_time_address).
-- New tables: for_others_settings, order_shares, location_requests.
-- New functions: address_is_new, create_order_share, my_order_share, stop_order_share,
-- order_by_share_token, create_location_request, my_location_request, cancel_location_request,
-- location_request_by_token, answer_location_request, rider_order_contacts, rider_log_call_orderer,
-- my_family_addresses, admin_for_others_settings, admin_set_for_others_settings;
-- core.for_others_settings, core.first_name, core.order_for_whom, core.order_one_time_address,
-- core.address_location_request_check, core.share_closes_at.
-- Nothing existing is replaced. Nothing here runs without a login (0062).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings > Order for someone else (one row; a fixed rule the team controls, logged)
-- ---------------------------------------------------------------------------------------------
create table public.for_others_settings (
  id boolean primary key default true check (id),
  -- A new address farther than this from every saved address of the customer's own asks
  -- "Is this order for someone else?".
  new_address_m integer not null default 300 check (new_address_m between 50 and 5000),
  -- A shared order's link keeps working this long after delivery (or cancelling).
  share_hours integer not null default 24 check (share_hours between 1 and 168),
  -- "Ask them for their location" links work this long.
  location_request_hours integer not null default 24 check (location_request_hours between 1 and 168),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.for_others_settings (id) values (true) on conflict do nothing;
alter table public.for_others_settings enable row level security;  -- no policies: the functions below
revoke all on table public.for_others_settings from public, anon, authenticated;
grant select on table public.for_others_settings to service_role;
create trigger log_setting_change after update on public.for_others_settings
  for each row execute function core.log_setting_change('for_others');

create or replace function core.for_others_settings()
returns public.for_others_settings language sql stable security definer set search_path = public as $$
  select coalesce((select s from public.for_others_settings s where s.id),
                  row(true, 300, 24, 24, null, now())::public.for_others_settings);
$$;

create or replace function public.admin_for_others_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('new_address_m', s.new_address_m, 'share_hours', s.share_hours,
                                    'location_request_hours', s.location_request_hours, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by))
            from core.for_others_settings() s);
end;
$$;

create or replace function public.admin_set_for_others_settings(p_new_address_m integer, p_share_hours integer, p_location_request_hours integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_new_address_m is null or p_new_address_m not between 50 and 5000
     or p_share_hours is null or p_share_hours not between 1 and 168
     or p_location_request_hours is null or p_location_request_hours not between 1 and 168 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.for_others_settings
     set new_address_m = p_new_address_m, share_hours = p_share_hours, location_request_hours = p_location_request_hours,
         updated_by = auth.uid(), updated_at = now()
   where id and (new_address_m, share_hours, location_request_hours) is distinct from (p_new_address_m, p_share_hours, p_location_request_hours);
  return public.admin_for_others_settings();
end;
$$;

-- "Lakshmi" from "Lakshmi Devi"; null when there is no name.
create or replace function core.first_name(p_full_name text)
returns text language sql immutable set search_path = public as $$
  select nullif(split_part(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g'), ' ', 1), '');
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Asking for a location (created before the addresses change: an address can point to one)
-- ---------------------------------------------------------------------------------------------
-- user_id is who asks (named user_id so deleting an account removes them with the rest, 0112).
create table public.location_requests (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null references public.profiles (id) on delete cascade,
  receiver_name text not null check (char_length(receiver_name) between 1 and 60),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  -- The answer: the receiver who opened the link, the point and the words they gave.
  answered_by uuid references public.profiles (id) on delete set null,
  answered_at timestamptz,
  lat double precision,
  lng double precision,
  line1 text check (line1 is null or char_length(line1) between 1 and 200),
  landmark text check (landmark is null or char_length(landmark) <= 200),
  area text check (area is null or char_length(area) <= 200),
  city text check (city is null or char_length(city) <= 80),
  state text check (state is null or char_length(state) <= 80),
  pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  share_phone boolean not null default false,
  -- The receiver's own number, only when they ticked "Share my phone number".
  phone text,
  check (answered_at is null or (lat is not null and lng is not null and line1 is not null)),
  check (share_phone or phone is null)
);
create index location_requests_user_idx on public.location_requests (user_id, created_at desc);
create index location_requests_expiry_idx on public.location_requests (expires_at);
alter table public.location_requests enable row level security;  -- no policies: the functions below
revoke all on table public.location_requests from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Who an address and an order are for
-- ---------------------------------------------------------------------------------------------
alter table public.addresses
  add column kind text not null default 'mine' check (kind in ('mine', 'family', 'someone_else')),
  add column for_name text check (for_name is null or char_length(for_name) between 1 and 60),
  add column saved boolean not null default true,
  add column location_request_id uuid references public.location_requests (id) on delete set null;
-- Someone else's address names who receives it and their phone (the rider calls them); a family
-- address has a name; only an address for someone else can be one-time, and never the default.
alter table public.addresses
  add constraint addresses_for_others_receiver check (
    kind <> 'someone_else' or (nullif(trim(recipient_name), '') is not null and nullif(trim(recipient_phone), '') is not null)),
  add constraint addresses_family_name check (
    kind <> 'family' or coalesce(nullif(trim(for_name), ''), nullif(trim(recipient_name), '')) is not null),
  add constraint addresses_one_time check (saved or (kind = 'someone_else' and not is_default));
comment on column public.addresses.kind is 'Who it is for (0120): mine, family (for_name, e.g. "Amma & Nanna") or someone_else.';
comment on column public.addresses.saved is 'False: a one-time address for someone else, kept only on the order it is placed with (0120).';
comment on column public.addresses.location_request_id is 'The point came from the receiver through "Ask them for their location" (0120).';

-- A point from a location request only on the requester's own address, once it is answered.
create or replace function core.address_location_request_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_request_id is not null and (tg_op = 'INSERT' or new.location_request_id is distinct from old.location_request_id)
     and not exists (select 1 from public.location_requests r
                      where r.id = new.location_request_id and r.user_id = new.user_id and r.answered_at is not null) then
    raise exception 'LOCATION_REQUEST_NOT_ANSWERED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger addresses_location_request before insert or update of location_request_id, user_id on public.addresses
  for each row execute function core.address_location_request_check();

alter table public.orders
  add column for_whom text not null default 'me' check (for_whom in ('me', 'family', 'someone_else'));
comment on column public.orders.for_whom is 'Who the order is for (0120), from the address''s kind when the order is saved.';

-- The order follows the kind of the address it is saved with (place_order, B2B orders, the
-- Console's orders and address changes all copy the address into address_snapshot). A snapshot
-- without a kind (orders before 0120, an erased address) keeps what the order says.
create or replace function core.order_for_whom()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.address_snapshot ? 'kind' and (tg_op = 'INSERT' or new.address_snapshot->>'kind' is distinct from old.address_snapshot->>'kind') then
    new.for_whom := case new.address_snapshot->>'kind' when 'family' then 'family' when 'someone_else' then 'someone_else' else 'me' end;
  end if;
  return new;
end;
$$;
create trigger orders_for_whom before insert or update of address_snapshot on public.orders
  for each row execute function core.order_for_whom();

-- A one-time address lives on the order only: once the order is saved it leaves the address book
-- (if the order is not saved, nothing changes). The checkout makes a fresh one for each try.
create or replace function core.order_one_time_address()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.address_snapshot->>'saved' = 'false' and new.address_snapshot->>'id' ~ '^[0-9a-f-]{36}$' then
    delete from public.addresses a where a.id = (new.address_snapshot->>'id')::uuid and a.user_id = new.user_id and not a.saved;
  end if;
  return null;
end;
$$;
create trigger orders_one_time_address after insert on public.orders
  for each row execute function core.order_one_time_address();

-- "Is this order for someone else?": a new point far from every saved address of the customer's own.
create or replace function public.address_is_new(p_lat double precision, p_lng double precision)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_m integer := (core.for_others_settings()).new_address_m;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.addresses a where a.user_id = auth.uid() and a.kind = 'mine' and a.saved) then
    return false;
  end if;
  return not exists (select 1 from public.addresses a
                      where a.user_id = auth.uid() and a.kind = 'mine' and a.saved
                        and core.door_distance_m(a.lat, a.lng, p_lat, p_lng) <= v_m);
end;
$$;

-- Account > For your family: the saved family addresses, newest first.
create or replace function public.my_family_addresses()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'for_name', coalesce(nullif(trim(a.for_name), ''), a.recipient_name),
                                                       'recipient_name', a.recipient_name, 'recipient_phone', a.recipient_phone,
                                                       'line1', a.line1, 'line2', a.line2, 'landmark', a.landmark, 'city', a.city,
                                                       'pincode', a.pincode, 'lat', a.lat, 'lng', a.lng) order by a.created_at desc)
                     from public.addresses a where a.user_id = auth.uid() and a.kind = 'family' and a.saved), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Sharing an order
-- ---------------------------------------------------------------------------------------------
create table public.order_shares (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  -- The customer who shared it (named user_id so deleting the account stops the link, 0112).
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  stopped_at timestamptz
);
create unique index order_shares_one_on on public.order_shares (order_id) where stopped_at is null;
alter table public.order_shares enable row level security;  -- no policies: the functions below
revoke all on table public.order_shares from public, anon, authenticated, service_role;

-- When a shared link stops working by itself: a set time after the order is delivered or cancelled.
create or replace function core.share_closes_at(o public.orders)
returns timestamptz language sql stable security definer set search_path = public as $$
  select case when o.status in ('delivered', 'cancelled', 'refunded')
              then coalesce(o.delivered_at, o.cancelled_at, o.updated_at) + make_interval(hours => (core.for_others_settings()).share_hours) end;
$$;

-- The customer's own order: its share (the same link each time while it is on).
create or replace function public.create_order_share(p_order_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_token text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status in ('cancelled', 'refunded') or core.share_closes_at(o) <= now() then
    raise exception 'ORDER_CLOSED' using errcode = 'P0001';
  end if;
  select token into v_token from public.order_shares where order_id = o.id and stopped_at is null;
  if v_token is null then
    insert into public.order_shares (order_id, user_id) values (o.id, auth.uid()) returning token into v_token;
  end if;
  return v_token;
end;
$$;

-- The customer's order page: is sharing on, and until when it works.
create or replace function public.my_order_share(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('token', s.token, 'created_at', s.created_at, 'closes_at', core.share_closes_at(o),
                                    'working', core.share_closes_at(o) is null or core.share_closes_at(o) > now())
            from public.order_shares s where s.order_id = o.id and s.stopped_at is null);
end;
$$;

-- "Stop sharing": the link stops working at once (sharing again makes a new link).
create or replace function public.stop_order_share(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id and user_id = auth.uid()) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.order_shares set stopped_at = now() where order_id = p_order_id and stopped_at is null;
end;
$$;

-- What the receiver sees: only the order's progress. No prices, no phone numbers, no street.
create or replace function public.order_by_share_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.order_shares%rowtype;
  o public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into s from public.order_shares where token = p_token;
  if not found or p_token is null then
    raise exception 'SHARE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if s.stopped_at is not null then
    raise exception 'SHARE_OFF' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = s.order_id;
  if core.share_closes_at(o) <= now() then
    raise exception 'SHARE_EXPIRED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'status', o.status,
    'channel', o.channel,
    'for_whom', o.for_whom,
    'placed_at', o.created_at,
    'promised_at', o.promised_at,
    'slot_start', o.slot_start,
    'slot_end', o.slot_end,
    'delivered_at', o.delivered_at,
    -- Each step once, when it first happened.
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.at)
                            from (select ev.status, min(ev.created_at) as at from public.order_events ev
                                   where ev.order_id = o.id and ev.status <> 'pending_payment' group by ev.status) e), '[]'::jsonb),
    'store_name', (select st.name from public.stores st where st.id = o.store_id),
    'rider_first_name', case when o.rider_id is not null then (select core.first_name(p.full_name) from public.profiles p where p.id = o.rider_id) end,
    'items', (select count(*) from public.order_items i where i.order_id = o.id),
    'units', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id),
    'area', nullif(concat_ws(' ', nullif(trim(o.address_snapshot->>'city'), ''), nullif(trim(o.address_snapshot->>'pincode'), '')), ''),
    'receiver_first_name', core.first_name(o.address_snapshot->>'recipient_name'),
    'from_first_name', (select core.first_name(p.full_name) from public.profiles p where p.id = o.user_id),
    'closes_at', core.share_closes_at(o),
    -- The customer opening their own link: the app can show the full order instead.
    'is_mine', o.user_id = auth.uid(),
    'order_id', case when o.user_id = auth.uid() then o.id end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Asking for a location
-- ---------------------------------------------------------------------------------------------
-- What the requester reads back (my_location_request) and what the receiver sees (by token).
create or replace function core.location_request_status(r public.location_requests)
returns text language sql stable set search_path = public as $$
  select case when r.cancelled_at is not null then 'cancelled'
              when r.answered_at is not null and r.expires_at > now() then 'answered'
              when r.expires_at <= now() then 'expired'
              else 'waiting' end;
$$;

create or replace function public.create_location_request(p_receiver_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(regexp_replace(trim(coalesce(p_receiver_name, '')), '\s+', ' ', 'g'), '');
  r public.location_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) > 60 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A link per receiver, not a stream of them.
  if (select count(*) from public.location_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = 'P0001';
  end if;
  -- Answers are personal data: kept two days past their expiry, then deleted.
  delete from public.location_requests where expires_at < now() - interval '2 days';
  insert into public.location_requests (user_id, receiver_name, expires_at)
  values (auth.uid(), v_name, now() + make_interval(hours => (core.for_others_settings()).location_request_hours))
  returning * into r;
  return jsonb_build_object('id', r.id, 'token', r.token, 'expires_at', r.expires_at);
end;
$$;

-- The requester's checkout: waiting, answered (with the point and, when shared, the phone),
-- expired or cancelled.
create or replace function public.my_location_request(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token = p_token and user_id = auth.uid();
  if not found then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_status := core.location_request_status(r);
  return jsonb_build_object('id', r.id, 'token', r.token, 'receiver_name', r.receiver_name, 'status', v_status,
                            'created_at', r.created_at, 'expires_at', r.expires_at)
         || case when v_status = 'answered' then
              jsonb_build_object('answered_at', r.answered_at, 'lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark,
                                 'area', r.area, 'city', r.city, 'state', r.state, 'pincode', r.pincode,
                                 'phone', case when r.share_phone then r.phone end)
            else '{}'::jsonb end;
end;
$$;

create or replace function public.cancel_location_request(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  update public.location_requests set cancelled_at = coalesce(cancelled_at, now()) where token = p_token and user_id = auth.uid();
  if not found then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- The receiver's screen: "<first name> wants to send you something. Where should it go?"
create or replace function public.location_request_by_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token = p_token;
  if not found or p_token is null then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'from_first_name', coalesce((select core.first_name(p.full_name) from public.profiles p where p.id = r.user_id), 'Someone'),
    'receiver_name', r.receiver_name,
    'status', core.location_request_status(r),
    'expires_at', r.expires_at,
    'is_mine', r.user_id = auth.uid(),
    'answered_by_me', r.answered_by = auth.uid(),
    -- Someone else has answered: this person cannot change it.
    'answered_by_other', r.answered_by is not null and r.answered_by <> auth.uid())
    -- The receiver sees their own answer again (to change it while the link works).
    || case when r.answered_by = auth.uid() then
         jsonb_build_object('lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark, 'share_phone', r.share_phone)
       else '{}'::jsonb end;
end;
$$;

-- The receiver answers (and may change their answer while the link works).
create or replace function public.answer_location_request(p_token text, p_lat double precision, p_lng double precision,
                                                          p_line1 text, p_landmark text, p_share_phone boolean,
                                                          p_area text default null, p_city text default null,
                                                          p_state text default null, p_pincode text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
  v_line1 text := nullif(regexp_replace(trim(coalesce(p_line1, '')), '\s+', ' ', 'g'), '');
  v_landmark text := nullif(regexp_replace(trim(coalesce(p_landmark, '')), '\s+', ' ', 'g'), '');
  v_area text := nullif(trim(coalesce(p_area, '')), '');
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_state text := nullif(trim(coalesce(p_state, '')), '');
  v_pincode text := nullif(regexp_replace(coalesce(p_pincode, ''), '\s', '', 'g'), '');
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token = p_token for update;
  if not found or p_token is null then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.user_id = auth.uid() then
    raise exception 'OWN_REQUEST' using errcode = 'P0001';
  end if;
  if r.cancelled_at is not null then
    raise exception 'REQUEST_CANCELLED' using errcode = 'P0001';
  end if;
  if r.expires_at <= now() then
    raise exception 'REQUEST_EXPIRED' using errcode = 'P0001';
  end if;
  if r.answered_by is not null and r.answered_by <> auth.uid() then
    raise exception 'ALREADY_ANSWERED' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or v_line1 is null or char_length(v_line1) > 200 or char_length(coalesce(v_landmark, '')) > 200
     or char_length(coalesce(v_area, '')) > 200 or char_length(coalesce(v_city, '')) > 80 or char_length(coalesce(v_state, '')) > 80
     or (v_pincode is not null and v_pincode !~ '^[1-9][0-9]{5}$') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.location_requests
     set answered_by = auth.uid(), answered_at = now(), lat = p_lat, lng = p_lng, line1 = v_line1, landmark = v_landmark,
         area = v_area, city = v_city, state = v_state, pincode = v_pincode,
         share_phone = coalesce(p_share_phone, false),
         phone = case when coalesce(p_share_phone, false) then (select p.phone from public.profiles p where p.id = auth.uid()) end
   where id = r.id;
  return public.location_request_by_token(p_token);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The rider: who receives the order and, for family or someone else, who ordered it
-- ---------------------------------------------------------------------------------------------
create or replace function public.rider_order_contacts(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_open boolean;
  v_other boolean;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  -- Numbers only while the delivery is open (DPDP: shown only while needed).
  v_open := o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  v_other := o.for_whom <> 'me';
  return jsonb_build_object(
    'for_whom', o.for_whom,
    'for_name', nullif(trim(o.address_snapshot->>'for_name'), ''),
    'receiver_name', nullif(trim(o.address_snapshot->>'recipient_name'), ''),
    'receiver_phone', case when v_open then nullif(trim(o.address_snapshot->>'recipient_phone'), '') end,
    'orderer_first_name', case when v_other then (select coalesce(core.first_name(p.full_name), 'the customer') from public.profiles p where p.id = o.user_id) end,
    'orderer_phone', case when v_other and v_open then (select p.phone from public.profiles p where p.id = o.user_id) end,
    'location_shared', coalesce(o.address_snapshot->>'location_request_id', '') <> '');
end;
$$;

-- A call to the person who ordered, logged with the calls at the door (the receiver's calls stay
-- on rider_log_call). The note says who was called.
create or replace function public.rider_log_call_orderer(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.rider_order(p_order_id);
  a record;
begin
  if o.for_whom = 'me' then
    raise exception 'NOT_FOR_SOMEONE_ELSE' using errcode = 'P0001';
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m, note)
  values (o.id, 'call', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m, 'Called the person who ordered');
  return core.door_state(o.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Grants (0062: nothing callable without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.for_others_settings(), core.first_name(text), core.address_location_request_check(),
  core.order_for_whom(), core.order_one_time_address(), core.share_closes_at(public.orders),
  core.location_request_status(public.location_requests) from public, anon, authenticated, service_role;

-- Customers and riders (each function checks the login and whose row it is).
revoke execute on function public.address_is_new(double precision, double precision), public.my_family_addresses(),
  public.create_order_share(uuid), public.my_order_share(uuid), public.stop_order_share(uuid), public.order_by_share_token(text),
  public.create_location_request(text), public.my_location_request(text), public.cancel_location_request(text),
  public.location_request_by_token(text),
  public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text),
  public.rider_order_contacts(uuid), public.rider_log_call_orderer(uuid) from public, anon;
grant execute on function public.address_is_new(double precision, double precision), public.my_family_addresses(),
  public.create_order_share(uuid), public.my_order_share(uuid), public.stop_order_share(uuid), public.order_by_share_token(text),
  public.create_location_request(text), public.my_location_request(text), public.cancel_location_request(text),
  public.location_request_by_token(text),
  public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text),
  public.rider_order_contacts(uuid), public.rider_log_call_orderer(uuid) to authenticated;

-- The Console (each checks for an admin itself).
revoke execute on function public.admin_for_others_settings(), public.admin_set_for_others_settings(integer, integer, integer) from public, anon, service_role;
grant execute on function public.admin_for_others_settings(), public.admin_set_for_others_settings(integer, integer, integer) to authenticated;
