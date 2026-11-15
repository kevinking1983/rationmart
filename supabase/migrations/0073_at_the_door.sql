-- 0073: at the door (owner's point 29) and rider help (point 77). Fixed rules the team sets in
-- Console 1 (Delivery rules > At the door); nothing here is AI.
--
-- * Settings (public.door_rules, one row; admins change them): the radius around the customer's
--   pin (200 m), the wait before "Customer not answering" unlocks (15 minutes and 7 calls for
--   10-minute and 2-day orders, 30 minutes and 10 calls for B2B), when a delivery code is needed
--   (cash orders over ₹1,000, every order over ₹2,000, every B2B order), the packing material
--   cost per order and the gateway fee % used in the penalty, the years a penalty keeps cash on
--   delivery off (5), and the support and emergency numbers the delivery app dials.
-- * Arrived (rider_arrived): only when the rider's latest reported location is within the radius
--   of the delivery pin (checked here, in metres). Records the arrival and tells the customer
--   "Your delivery partner is here" through the usual notification path (notify-order).
-- * Calls (rider_log_call): the app logs every call to the customer before it dials. "Customer
--   not answering" (rider_ask_failed_delivery, now with these rules) works only after the wait and
--   the calls since arrival, at the door. "Customer refused" (rider_customer_refused) records a
--   refusal at the door. The arrival, every call and the time the rider gave up are kept
--   (order_door, order_door_events) as proof, for support and admins on the order.
-- * Failed or refused delivery stays on the human path (0052): support files it, an admin
--   approves. New reason 'refused'. On approval the penalty is worked out by fixed rules
--   (core.door_penalty): delivery fee + handling fee + the rider's pay for the trip (the rider tab
--   line, else the rider tab rates) + packing material + the gateway fee (online payments only).
--   It applies only with the rider's record at the door: the wait and calls for "not responding",
--   the arrival for "refused". Prepaid: kept from the refund (online refunds first, then the
--   wallet). What the refund does not cover is owed as dues (customer_dues).
-- * Dues: an open penalty from the last 5 years turns cash on delivery off (a trigger on orders,
--   so every way of ordering refuses it: COD_BLOCKED_DUES). Paid online (pay-dues, Cashfree) or
--   from the RATION wallet, it comes back. An admin can waive dues or record them paid in cash.
-- * Delivery code: a 4-digit code for every order, shown on the customer's order page. The rider
--   must enter it for cash orders over ₹1,000, orders over ₹2,000 and B2B orders, and for any
--   delivery away from the pin. Wrong codes are refused and logged; after 5 the code locks. An
--   admin can let an order go without the code (logged under the admin).
-- * Delivered (rider_deliver; rider_complete_delivery and rider_advance_order go through it): at
--   the door, within the radius; away from it only with a reason and the code, and the order is
--   flagged for support (Console 1: Orders > At the door).
-- * Rider help: the order's store number, the support number and an emergency long press that
--   records an SOS alert (rider, current order, live location, time) for admins in Console 1.
--
-- Replaced: rider_ask_failed_delivery (0058), rider_complete_delivery (0015), rider_advance_order
-- (0015), support_request_failed_delivery (0070), apply_failed_delivery and
-- failed_delivery_reason_label (0052). Altered: failed_deliveries (reason check, penalty columns).
-- New triggers on orders: orders_cod_dues (before insert or update of payment_method) and
-- orders_delivery_code (after insert).
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.door_rules (
  id boolean primary key default true check (id),
  radius_m integer not null default 200 check (radius_m between 20 and 2000),
  location_fresh_min integer not null default 3 check (location_fresh_min between 1 and 30),   -- a reported location older than this does not count
  wait_min integer not null default 15 check (wait_min between 0 and 180),                     -- 10-minute and 2-day orders
  wait_calls integer not null default 7 check (wait_calls between 0 and 30),
  b2b_wait_min integer not null default 30 check (b2b_wait_min between 0 and 180),
  b2b_wait_calls integer not null default 10 check (b2b_wait_calls between 0 and 30),
  code_cash_above bigint not null default 100000 check (code_cash_above >= 0),                 -- paise: cash orders over ₹1,000
  code_any_above bigint not null default 200000 check (code_any_above >= 0),                   -- paise: every order over ₹2,000
  code_b2b boolean not null default true,
  code_tries integer not null default 5 check (code_tries between 3 and 20),
  packing_cost bigint not null default 1000 check (packing_cost between 0 and 100000),         -- paise per order
  gateway_fee_pct numeric(4, 2) not null default 2.00 check (gateway_fee_pct between 0 and 10),
  cod_off_years integer not null default 5 check (cod_off_years between 1 and 10),
  support_phone text check (support_phone is null or support_phone ~ '^[0-9]{3,15}$'),        -- empty: the brand's support number
  emergency_phone text not null default '112' check (emergency_phone ~ '^[0-9]{3,15}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.door_rules (id) values (true);
alter table public.door_rules enable row level security;  -- read through the functions below
revoke all on table public.door_rules from public, anon, authenticated, service_role;

create or replace function core.door_rules()
returns public.door_rules language sql stable security definer set search_path = public as $$
  select r from public.door_rules r where r.id;
$$;
revoke execute on function core.door_rules() from public;

-- ---------------------------------------------------------------------------------------------
-- 2. The record at the door, delivery codes, dues and SOS alerts
-- ---------------------------------------------------------------------------------------------
-- One row per order that reached the door: the proof support and admins read.
create table public.order_door (
  order_id uuid primary key references public.orders (id) on delete cascade,
  rider_id uuid references public.profiles (id) on delete set null,
  arrived_at timestamptz,
  arrived_m integer,
  gave_up_at timestamptz,
  gave_up_kind text check (gave_up_kind in ('not_answering', 'refused')),
  gave_up_m integer,
  wait_min integer,              -- the rule in force when the rider gave up
  calls_needed integer,
  calls_made integer,
  delivered_m integer,           -- null: delivered without a fresh location
  away_reason text,
  flagged_at timestamptz,        -- delivered away from the pin: for support
  flag_cleared_at timestamptz,
  flag_cleared_by uuid references public.profiles (id) on delete set null,
  flag_note text,
  code_override_at timestamptz,
  code_override_by uuid references public.profiles (id) on delete set null,
  code_override_note text,
  updated_at timestamptz not null default now()
);
create index order_door_flagged_idx on public.order_door (flagged_at desc) where flagged_at is not null;

create table public.order_door_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('arrived', 'call', 'not_answering', 'refused', 'delivered', 'delivered_away',
                                     'wrong_code', 'code_override', 'flag_cleared')),
  rider_id uuid references public.profiles (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  lat double precision,
  lng double precision,
  distance_m integer,
  note text,
  created_at timestamptz not null default clock_timestamp()
);
create index order_door_events_order_idx on public.order_door_events (order_id, created_at);

-- Whoever works the order's location, and support, read the record.
alter table public.order_door enable row level security;
alter table public.order_door_events enable row level security;
create policy "order_door read" on public.order_door for select
  using (public.is_support() or exists (select 1 from public.orders o where o.id = order_id and public.is_location_staff(o.store_id)));
create policy "order_door_events read" on public.order_door_events for select
  using (public.is_support() or exists (select 1 from public.orders o where o.id = order_id and public.is_location_staff(o.store_id)));
revoke all on table public.order_door, public.order_door_events from public, anon, authenticated, service_role;
grant select on table public.order_door, public.order_door_events to authenticated, service_role;

-- The code the customer gives at the door. Only the customer reads it (order_delivery_code);
-- riders and staff never do.
create table public.order_delivery_codes (
  order_id uuid primary key references public.orders (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now()
);
alter table public.order_delivery_codes enable row level security;  -- no policies
revoke all on table public.order_delivery_codes from public, anon, authenticated, service_role;

-- A penalty for a failed delivery (not reachable or refused), once per order.
create table public.customer_dues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete cascade,
  order_number text not null,
  reason text not null check (reason in ('customer_not_responding', 'refused')),
  amount bigint not null check (amount >= 0),          -- paise: the whole penalty
  breakdown jsonb not null,                            -- delivery_fee, handling_fee, rider_pay, packing, gateway_fee
  from_refund bigint not null default 0 check (from_refund >= 0),
  owed bigint not null check (owed >= 0),              -- what the refund did not cover
  status text not null check (status in ('open', 'paid', 'waived')),
  paid_via text check (paid_via in ('refund', 'online', 'wallet', 'cash')),
  settled_at timestamptz,
  settled_by uuid references public.profiles (id) on delete set null,
  settle_note text,
  approval_id uuid references public.support_approvals (id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_refund + owed = amount),
  check ((status = 'open') = (settled_at is null))
);
create index customer_dues_user_idx on public.customer_dues (user_id, created_at desc);
create index customer_dues_open_idx on public.customer_dues (created_at desc) where status = 'open';
alter table public.customer_dues enable row level security;
create policy "customer_dues read" on public.customer_dues for select using (user_id = auth.uid() or public.is_support());
revoke all on table public.customer_dues from public, anon, authenticated, service_role;
grant select on table public.customer_dues to authenticated, service_role;

-- Online payments of dues (Cashfree), one row per checkout opened.
create table public.customer_dues_payments (
  id uuid primary key default gen_random_uuid(),
  dues_id uuid not null references public.customer_dues (id) on delete cascade,
  provider text not null default 'cashfree' check (provider = 'cashfree'),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  amount bigint not null check (amount > 0),
  status text not null default 'created' check (status in ('created', 'captured')),
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_dues_payments_dues_idx on public.customer_dues_payments (dues_id);
alter table public.customer_dues_payments enable row level security;  -- no policies
revoke all on table public.customer_dues_payments from public, anon, authenticated, service_role;

-- The emergency long press in the delivery app.
create table public.rider_sos_alerts (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  lat double precision,
  lng double precision,
  location_at timestamptz,
  status text not null default 'open' check (status in ('open', 'handled')),
  handled_at timestamptz,
  handled_by uuid references public.profiles (id) on delete set null,
  handled_note text,
  created_at timestamptz not null default now()
);
create index rider_sos_alerts_open_idx on public.rider_sos_alerts (created_at desc) where status = 'open';
alter table public.rider_sos_alerts enable row level security;  -- read through admin_sos_alerts
revoke all on table public.rider_sos_alerts from public, anon, authenticated, service_role;

-- A refused delivery is the third reason.
alter table public.failed_deliveries drop constraint failed_deliveries_reason_check;
alter table public.failed_deliveries add constraint failed_deliveries_reason_check
  check (reason in ('customer_not_responding', 'problem_on_the_way', 'refused'));
alter table public.failed_deliveries
  add column penalty bigint not null default 0 check (penalty >= 0),               -- paise
  add column penalty_from_refund bigint not null default 0 check (penalty_from_refund >= 0);

create or replace function public.failed_delivery_reason_label(p_reason text)
returns text language sql immutable as $$
  select case p_reason when 'customer_not_responding' then 'Customer not responding' when 'problem_on_the_way' then 'Problem on the way'
                       when 'refused' then 'Refused at the door' else p_reason end;
$$;
revoke execute on function public.failed_delivery_reason_label(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------------------------
create or replace function core.door_distance_m(p_a_lat double precision, p_a_lng double precision, p_b_lat double precision, p_b_lng double precision)
returns integer language sql immutable set search_path = public as $$
  select case when p_a_lat is null or p_a_lng is null or p_b_lat is null or p_b_lng is null then null
              else round(extensions.st_distance(extensions.st_point(p_a_lng, p_a_lat)::extensions.geography,
                                                extensions.st_point(p_b_lng, p_b_lat)::extensions.geography))::integer end;
$$;

-- The rider's latest reported location if it is fresh, and how far it is from the order's pin.
create or replace function core.rider_at(p_rider_id uuid, p_order_id uuid, out lat double precision, out lng double precision, out distance_m integer)
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  select l.lat, l.lng into lat, lng from public.rider_locations l
   where l.rider_id = p_rider_id and l.updated_at > now() - make_interval(mins => (core.door_rules()).location_fresh_min);
  distance_m := core.door_distance_m(lat, lng, core.order_lat(o), core.order_lng(o));
end;
$$;

-- Does the rider need the customer's code at the door (without being away from the pin)?
create or replace function core.door_code_required(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select (r.code_b2b and o.channel = 'b2b') or o.total > r.code_any_above or (o.payment_method = 'cod' and o.total > r.code_cash_above)
    from public.door_rules r where r.id;
$$;

-- The order's code, made the first time it is asked for. Drawn from gen_random_uuid() (a strong random source),
-- not random(), so codes cannot be predicted from earlier ones.
create or replace function core.door_code(p_order_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v text;
begin
  select code into v from public.order_delivery_codes where order_id = p_order_id;
  if v is null then
    insert into public.order_delivery_codes (order_id, code) values (p_order_id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 10000)::text, 4, '0'))
    on conflict (order_id) do nothing;
    select code into v from public.order_delivery_codes where order_id = p_order_id;
  end if;
  return v;
end;
$$;

create or replace function public.orders_delivery_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.door_code(new.id);
  return null;
end;
$$;
revoke execute on function public.orders_delivery_code() from public, anon, authenticated, service_role;
create trigger orders_delivery_code after insert on public.orders for each row execute function public.orders_delivery_code();

-- The wait before "Customer not answering": B2B orders wait longer.
create or replace function core.door_wait(o public.orders, out wait_min integer, out calls integer)
language sql stable security definer set search_path = public as $$
  select case when o.channel = 'b2b' then r.b2b_wait_min else r.wait_min end,
         case when o.channel = 'b2b' then r.b2b_wait_calls else r.wait_calls end
    from public.door_rules r where r.id;
$$;

-- Wrong codes since the last admin override.
create or replace function core.door_wrong_codes(p_order_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.order_door_events e
   where e.order_id = p_order_id and e.kind = 'wrong_code'
     and e.created_at > coalesce((select d.code_override_at from public.order_door d where d.order_id = p_order_id), '-infinity');
$$;

-- What the rider app and the Console show about the door: arrival, calls, the wait, the code.
create or replace function core.door_state(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.door_rules%rowtype := core.door_rules();
  d public.order_door%rowtype;
  w record;
  v_calls integer;
  v_unlock timestamptz;
  v_wrong integer;
begin
  select * into o from public.orders where id = p_order_id;
  select * into d from public.order_door where order_id = p_order_id;
  select * into w from core.door_wait(o);
  v_calls := (select count(*) from public.order_door_events e where e.order_id = p_order_id and e.kind = 'call'
                and d.arrived_at is not null and e.created_at >= d.arrived_at);
  v_unlock := d.arrived_at + make_interval(mins => w.wait_min);
  v_wrong := core.door_wrong_codes(p_order_id);
  return jsonb_build_object(
    'order_id', o.id, 'status', o.status, 'channel', o.channel, 'radius_m', r.radius_m,
    'arrived_at', d.arrived_at, 'arrived_m', d.arrived_m,
    'calls', coalesce(v_calls, 0),
    'calls_total', (select count(*) from public.order_door_events e where e.order_id = p_order_id and e.kind = 'call'),
    'last_call_at', (select max(created_at) from public.order_door_events e where e.order_id = p_order_id and e.kind = 'call'),
    'wait_min', w.wait_min, 'calls_needed', w.calls, 'unlock_at', v_unlock,
    'can_give_up', d.arrived_at is not null and now() >= v_unlock and coalesce(v_calls, 0) >= w.calls,
    'gave_up_at', d.gave_up_at, 'gave_up_kind', d.gave_up_kind,
    'code_required', core.door_code_required(o), 'code_override', d.code_override_at is not null,
    'code_tries_left', greatest(0, r.code_tries - v_wrong), 'code_locked', v_wrong >= r.code_tries and d.code_override_at is null,
    'delivered_m', d.delivered_m, 'away_reason', d.away_reason, 'flagged_at', d.flagged_at, 'flag_cleared_at', d.flag_cleared_at);
end;
$$;

-- The rider of the order, at work on it (picked up or on the way).
create or replace function core.rider_order(p_order_id uuid, p_statuses public.order_status[] default array['picked_up', 'out_for_delivery']::public.order_status[])
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid() for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (o.status = any (p_statuses)) then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  return o;
end;
$$;

-- Posts to notify-order (as support_messages_notify does): the customer's push.
create or replace function core.notify_post(p_body jsonb)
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
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using v_url || '/notify-order', p_body, jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key);
end;
$$;

-- One urgent "delivery not reached" ticket per order (or a note on the open one): the rider's
-- words for agents, a line for the customer. As rider_ask_failed_delivery did in 0058.
create or replace function core.door_ticket(o public.orders, p_internal text, p_customer text, p_details jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_id uuid;
  v_number text;
begin
  select id, ticket_number into v_id, v_number from public.support_tickets
   where order_id = o.id and category = 'delivery_not_reached' and status not in ('resolved', 'closed')
   order by created_at desc limit 1;
  if v_id is not null then
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal) values (v_id, auth.uid(), 'system', p_internal, true);
    perform public.support_log(v_id, 'rider_report', p_details);
    return jsonb_build_object('ticket_id', v_id, 'ticket_number', v_number, 'existing', true);
  end if;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, priority, source, first_response_due, created_by)
  values (core.next_document_number(coalesce(o.brand_id, public.default_brand_id()), 'ticket'), o.user_id, o.id, 'delivery_not_reached', 'urgent', 'app',
          now() + make_interval(mins => least(coalesce(v_settings.first_response_minutes, 5), 5)), auth.uid())
  returning id, ticket_number into v_id, v_number;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (v_id, auth.uid(), 'system', p_customer, false),
         (v_id, auth.uid(), 'system', p_internal, true);
  perform public.support_log(v_id, 'opened', jsonb_build_object('source', 'rider', 'category', 'delivery_not_reached') || p_details);
  return jsonb_build_object('ticket_id', v_id, 'ticket_number', v_number, 'existing', false);
end;
$$;

-- "10:02" in India time.
create or replace function core.ist_time(p_at timestamptz)
returns text language sql immutable as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'HH24:MI');
$$;

-- The proof in one line: arrival, each call, when the rider gave up.
create or replace function core.door_proof_text(p_order_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select concat_ws('; ',
    case when d.arrived_at is not null then format('arrived %s (%s m from the pin)', core.ist_time(d.arrived_at), d.arrived_m) end,
    (select format('%s call%s since arriving (%s)', count(*), case when count(*) = 1 then '' else 's' end, string_agg(core.ist_time(e.created_at), ', ' order by e.created_at))
       from public.order_door_events e where e.order_id = p_order_id and e.kind = 'call' and e.created_at >= d.arrived_at having count(*) > 0),
    case when d.gave_up_at is not null then format('%s %s', case d.gave_up_kind when 'refused' then 'refused at' else 'gave up at' end, core.ist_time(d.gave_up_at)) end)
    from public.order_door d where d.order_id = p_order_id;
$$;

revoke execute on function core.door_distance_m(double precision, double precision, double precision, double precision),
  core.rider_at(uuid, uuid), core.door_code_required(public.orders), core.door_code(uuid), core.door_wait(public.orders),
  core.door_wrong_codes(uuid), core.door_state(uuid), core.rider_order(uuid, public.order_status[]), core.notify_post(jsonb),
  core.door_ticket(public.orders, text, text, jsonb), core.ist_time(timestamptz), core.door_proof_text(uuid) from public;

-- ---------------------------------------------------------------------------------------------
-- 4. The rider at the door
-- ---------------------------------------------------------------------------------------------
create or replace function public.rider_door_state(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id and rider_id = auth.uid()) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return core.door_state(p_order_id);
end;
$$;

-- Arrived: only within the radius of the pin (the latest reported location, fresh). The first
-- arrival is kept and the customer is told once.
create or replace function public.rider_arrived(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.rider_order(p_order_id, array['out_for_delivery']::public.order_status[]);
  r public.door_rules%rowtype := core.door_rules();
  a record;
begin
  if exists (select 1 from public.order_door where order_id = o.id and arrived_at is not null) then
    return core.door_state(o.id);
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  if a.lat is null then
    raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
  end if;
  if a.distance_m is null or a.distance_m > r.radius_m then
    raise exception 'TOO_FAR:%', coalesce(a.distance_m::text, '?') using errcode = 'P0001';
  end if;
  insert into public.order_door (order_id, rider_id, arrived_at, arrived_m) values (o.id, auth.uid(), now(), a.distance_m)
  on conflict (order_id) do update set rider_id = excluded.rider_id, arrived_at = excluded.arrived_at, arrived_m = excluded.arrived_m, updated_at = now();
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m)
  values (o.id, 'arrived', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m);
  perform core.notify_post(jsonb_build_object('type', 'ARRIVED', 'table', 'orders',
    'record', jsonb_build_object('id', o.id, 'user_id', o.user_id, 'order_number', o.order_number)));
  return core.door_state(o.id);
end;
$$;

-- A call to the customer, logged by the app before it dials.
create or replace function public.rider_log_call(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.rider_order(p_order_id);
  a record;
begin
  select * into a from core.rider_at(auth.uid(), o.id);
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m)
  values (o.id, 'call', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m);
  return core.door_state(o.id);
end;
$$;

-- The rider gives up at the door: the customer is not answering (after the wait and the calls)
-- or refused the order. Recorded once as proof; the ticket goes to support, who files the failed
-- delivery for an admin to approve. The order itself does not change here.
create or replace function core.door_give_up(o public.orders, p_kind text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.door_rules%rowtype := core.door_rules();
  d public.order_door%rowtype;
  w record;
  a record;
  v_calls integer;
  v_text text;
  v_res jsonb;
begin
  select * into d from public.order_door where order_id = o.id;
  if d.arrived_at is null then
    raise exception 'NOT_ARRIVED' using errcode = 'P0001';
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  if a.lat is null then
    raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
  end if;
  if a.distance_m is null or a.distance_m > r.radius_m then
    raise exception 'TOO_FAR:%', coalesce(a.distance_m::text, '?') using errcode = 'P0001';
  end if;
  select * into w from core.door_wait(o);
  v_calls := (select count(*) from public.order_door_events e where e.order_id = o.id and e.kind = 'call' and e.created_at >= d.arrived_at);
  if p_kind = 'not_answering' and (now() < d.arrived_at + make_interval(mins => w.wait_min) or v_calls < w.calls) then
    raise exception 'WAIT_NOT_OVER' using errcode = 'P0001';
  end if;
  -- The first time the rider gave up is the record; a second press only adds a note.
  if d.gave_up_at is null then
    update public.order_door
       set gave_up_at = now(), gave_up_kind = p_kind, gave_up_m = a.distance_m, wait_min = w.wait_min, calls_needed = w.calls,
           calls_made = v_calls, updated_at = now()
     where order_id = o.id;
  end if;
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m, note)
  values (o.id, p_kind, auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m, left(nullif(trim(p_note), ''), 500));
  v_text := case p_kind when 'refused' then 'Rider: the customer refused the order at the door' else 'Rider: the customer is not answering at the door' end
            || coalesce(' (' || core.door_proof_text(o.id) || ')', '')
            || coalesce('. Note: ' || left(nullif(trim(p_note), ''), 500), '') || '.';
  v_res := core.door_ticket(o, v_text,
    case p_kind when 'refused' then 'Your delivery partner says the order was refused at the door. Please reply here if that is not right.'
                else 'Your delivery partner is at your address and could not reach you. Please reply here or answer their call.' end,
    jsonb_build_object('kind', p_kind, 'calls', v_calls, 'arrived_at', d.arrived_at));
  return v_res || jsonb_build_object('state', core.door_state(o.id));
end;
$$;
revoke execute on function core.door_give_up(public.orders, text, text) from public;

-- "Customer not answering" (0058's button and voice command): now only after the wait and the
-- calls since arrival, at the door. p_calls is no longer used: the app logs each call.
create or replace function public.rider_ask_failed_delivery(p_order_id uuid, p_calls integer default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return core.door_give_up(core.rider_order(p_order_id), 'not_answering', p_note);
end;
$$;

create or replace function public.rider_customer_refused(p_order_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return core.door_give_up(core.rider_order(p_order_id), 'refused', p_note);
end;
$$;

-- Delivered: at the door (within the radius). Away from the pin, or with no fresh location,
-- only with a reason and the code, and the order is flagged for support. The code is also needed
-- for cash orders over ₹1,000, orders over ₹2,000 and B2B orders, unless an admin let the order
-- go without it. A wrong code is not an error (the attempt must be kept): the answer says so.
create or replace function public.rider_deliver(p_order_id uuid, p_collected_via text default null, p_note text default null,
                                                p_code text default null, p_away_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.door_rules%rowtype := core.door_rules();
  d public.order_door%rowtype;
  a record;
  v_away boolean;
  v_need_code boolean;
  v_wrong integer;
  v_reason text := left(nullif(trim(p_away_reason), ''), 300);
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid() and status = 'out_for_delivery' for update;
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  -- How the customer paid comes first (as before): nothing is recorded until every check passes.
  if exists (select 1 from public.payments where order_id = o.id and provider = 'cod' and amount > 0)
     and (p_collected_via is null or p_collected_via not in ('cash', 'upi')) then
    raise exception 'COLLECTION_REQUIRED' using errcode = 'P0001';
  end if;
  select * into d from public.order_door where order_id = o.id;
  select * into a from core.rider_at(auth.uid(), o.id);
  v_away := a.distance_m is null or a.distance_m > r.radius_m;
  if v_away and v_reason is null then
    raise exception 'AWAY_REASON_REQUIRED:%', coalesce(a.distance_m::text, '?') using errcode = 'P0001';
  end if;
  v_need_code := (v_away or core.door_code_required(o)) and d.code_override_at is null;
  if v_need_code then
    v_wrong := core.door_wrong_codes(o.id);
    if v_wrong >= r.code_tries then
      raise exception 'CODE_LOCKED' using errcode = 'P0001';
    end if;
    if nullif(trim(p_code), '') is null then
      raise exception 'CODE_REQUIRED' using errcode = 'P0001';
    end if;
    if trim(p_code) <> core.door_code(o.id) then
      insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m)
      values (o.id, 'wrong_code', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m);
      return jsonb_build_object('delivered', false, 'error', case when v_wrong + 1 >= r.code_tries then 'CODE_LOCKED' else 'WRONG_CODE' end,
                                'tries_left', greatest(0, r.code_tries - v_wrong - 1));
    end if;
  end if;

  perform public.record_collection(o.id, p_collected_via);
  perform public.advance_order(o.id, 'delivered', auth.uid(), p_note);
  insert into public.order_door (order_id, rider_id, delivered_m, away_reason, flagged_at)
  values (o.id, auth.uid(), a.distance_m, case when v_away then v_reason end, case when v_away then now() end)
  on conflict (order_id) do update set rider_id = excluded.rider_id, delivered_m = excluded.delivered_m, away_reason = excluded.away_reason,
                                       flagged_at = excluded.flagged_at, updated_at = now();
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m, note)
  values (o.id, case when v_away then 'delivered_away' else 'delivered' end, auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m,
          case when v_away then v_reason end);
  return jsonb_build_object('delivered', true, 'away', v_away, 'distance_m', a.distance_m);
end;
$$;

-- The old entry points keep their signatures and go through rider_deliver.
create or replace function public.rider_complete_delivery(p_order_id uuid, p_collected_via text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v jsonb := public.rider_deliver(p_order_id, p_collected_via, p_note, null, null);
begin
  if not (v->>'delivered')::boolean then
    raise exception '%', v->>'error' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.rider_advance_order(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current public.order_status;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select status into v_current from public.orders where id = p_order_id and rider_id = auth.uid() for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not ((v_current = 'ready' and p_status = 'picked_up')
       or (v_current = 'picked_up' and p_status = 'out_for_delivery')
       or (v_current = 'out_for_delivery' and p_status = 'delivered')) then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    -- The door rules (radius, code) apply to every delivery.
    perform public.rider_complete_delivery(p_order_id, null, p_note);
    return;
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Rider help: numbers and the emergency alert
-- ---------------------------------------------------------------------------------------------
-- The rider's open order (the one being delivered first), when the app does not say which.
create or replace function core.rider_current_order(p_rider_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.orders
   where rider_id = p_rider_id and status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
   order by case status when 'out_for_delivery' then 0 when 'picked_up' then 1 else 2 end, updated_at desc
   limit 1;
$$;
revoke execute on function core.rider_current_order(uuid) from public;

create or replace function public.rider_help(p_order_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.door_rules%rowtype := core.door_rules();
  v_order uuid;
  v_store public.stores%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_order := coalesce((select id from public.orders where id = p_order_id and rider_id = auth.uid()), core.rider_current_order(auth.uid()));
  select s.* into v_store from public.orders o join public.stores s on s.id = o.store_id where o.id = v_order;
  return jsonb_build_object(
    'order_id', v_order,
    'store_name', v_store.name,
    'store_phone', v_store.contact_phone,
    'support_phone', coalesce(r.support_phone, (select b.support_phone from core.brands b where b.id = public.default_brand_id())),
    'emergency_phone', r.emergency_phone);
end;
$$;

-- Emergency: the alert is recorded first (the app dials the emergency number at the same time).
-- The position the app sends also becomes the rider's live location.
create or replace function public.rider_sos(p_order_id uuid default null, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_order uuid;
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_at timestamptz := now();
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_lat is not null and v_lng is not null and v_lat between -90 and 90 and v_lng between -180 and 180 then
    insert into public.rider_locations (rider_id, lat, lng) values (auth.uid(), v_lat, v_lng)
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now()
     where rider_locations.hold_until is null or rider_locations.hold_until < now();
  else
    select l.lat, l.lng, l.updated_at into v_lat, v_lng, v_at from public.rider_locations l where l.rider_id = auth.uid();
  end if;
  v_order := coalesce((select id from public.orders where id = p_order_id and rider_id = auth.uid()), core.rider_current_order(auth.uid()));
  -- One open alert per rider: pressing again updates it.
  select id into v_id from public.rider_sos_alerts where rider_id = auth.uid() and status = 'open' and created_at > now() - interval '30 minutes'
   order by created_at desc limit 1;
  if v_id is null then
    insert into public.rider_sos_alerts (rider_id, order_id, lat, lng, location_at) values (auth.uid(), v_order, v_lat, v_lng, v_at) returning id into v_id;
  else
    update public.rider_sos_alerts set order_id = coalesce(v_order, order_id), lat = coalesce(v_lat, lat), lng = coalesce(v_lng, lng),
                                       location_at = coalesce(v_at, location_at)
     where id = v_id;
  end if;
  return jsonb_build_object('id', v_id, 'emergency_phone', (core.door_rules()).emergency_phone);
end;
$$;

revoke execute on function public.rider_door_state(uuid), public.rider_arrived(uuid), public.rider_log_call(uuid),
  public.rider_ask_failed_delivery(uuid, integer, text), public.rider_customer_refused(uuid, text),
  public.rider_deliver(uuid, text, text, text, text), public.rider_complete_delivery(uuid, text, text),
  public.rider_advance_order(uuid, public.order_status, text), public.rider_help(uuid), public.rider_sos(uuid, double precision, double precision)
  from public, anon, service_role;
grant execute on function public.rider_door_state(uuid), public.rider_arrived(uuid), public.rider_log_call(uuid),
  public.rider_ask_failed_delivery(uuid, integer, text), public.rider_customer_refused(uuid, text),
  public.rider_deliver(uuid, text, text, text, text), public.rider_complete_delivery(uuid, text, text),
  public.rider_advance_order(uuid, public.order_status, text), public.rider_help(uuid), public.rider_sos(uuid, double precision, double precision)
  to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. The penalty and the failed delivery (support files, an admin approves)
-- ---------------------------------------------------------------------------------------------
-- The rider's pay for the trip: their tab line for the order, else the tab rates (as
-- core.rider_tab_sync works it out) for the rider who took it.
create or replace function core.door_rider_pay(p_order_id uuid)
returns bigint language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_rider uuid;
  v_pay bigint;
  v_rates jsonb;
  v_km numeric;
  s public.stores%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  v_rider := coalesce(o.rider_id, (select rider_id from public.order_door where order_id = p_order_id));
  if v_rider is null then
    return 0;
  end if;
  select pay into v_pay from public.rider_tab_lines where order_id = p_order_id and rider_id = v_rider and status <> 'void'
   order by allotted_at desc limit 1;
  if v_pay is not null then
    return v_pay;
  end if;
  v_rates := core.rider_rates_for(core.rider_vehicle_of(v_rider));
  select * into s from public.stores where id = o.store_id;
  v_km := coalesce(round((core.door_distance_m(s.lat, s.lng, core.order_lat(o), core.order_lng(o)) / 1000.0
                          * (v_rates->>'road_factor')::numeric)::numeric, 1), 0);
  return greatest((v_rates->>'minimum')::bigint, (v_rates->>'per_drop')::bigint + round((v_rates->>'per_km')::numeric * v_km)::bigint);
end;
$$;

-- The penalty for a failed delivery, by fixed rules. It applies only for "not responding" with the
-- rider's record of the wait and calls, and for "refused" with the rider's record at the door.
-- prepaid: what would go back (online refundable + wallet); from_refund is kept from it, owed is
-- the rest.
create or replace function core.door_penalty(p_order_id uuid, p_reason text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.door_rules%rowtype := core.door_rules();
  d public.order_door%rowtype;
  v_online_paid bigint;
  v_online bigint;
  v_wallet bigint;
  v_rider bigint;
  v_fee bigint;
  v_total bigint;
  v_prepaid bigint;
  v_proof text;
begin
  select * into o from public.orders where id = p_order_id;
  select * into d from public.order_door where order_id = p_order_id;
  select coalesce(sum(amount) filter (where public.is_gateway(provider)), 0),
         coalesce(sum(public.refundable_amount(id)) filter (where public.is_gateway(provider)), 0),
         coalesce(sum(amount) filter (where provider = 'wallet'), 0)
    into v_online_paid, v_online, v_wallet
    from public.payments where order_id = p_order_id and status in ('captured', 'partially_refunded') and (provider = 'wallet' or public.is_gateway(provider));
  v_prepaid := v_online + v_wallet;
  v_proof := case when p_reason = 'customer_not_responding' and d.gave_up_kind = 'not_answering' then 'waited'
                  when p_reason = 'refused' and d.arrived_at is not null then 'at_the_door' end;
  if v_proof is null then
    return jsonb_build_object('applies', false,
      'why', case when p_reason not in ('customer_not_responding', 'refused') then 'reason'
                  when p_reason = 'refused' then 'no_arrival' else 'no_wait' end,
      'total', 0, 'prepaid', v_prepaid, 'from_refund', 0, 'owed', 0);
  end if;
  v_rider := core.door_rider_pay(p_order_id);
  v_fee := round(v_online_paid * r.gateway_fee_pct / 100)::bigint;
  v_total := o.delivery_fee + o.handling_fee + v_rider + r.packing_cost + v_fee;
  return jsonb_build_object('applies', true, 'proof', v_proof,
    'delivery_fee', o.delivery_fee, 'handling_fee', o.handling_fee, 'rider_pay', v_rider, 'packing', r.packing_cost,
    'gateway_fee', v_fee, 'gateway_fee_pct', r.gateway_fee_pct, 'total', v_total,
    'prepaid', v_prepaid, 'from_refund', least(v_total, v_prepaid), 'owed', v_total - least(v_total, v_prepaid));
end;
$$;
revoke execute on function core.door_rider_pay(uuid), core.door_penalty(uuid, text) from public;

-- Support: a delivery that failed (an order picked up or on its way). p_reason:
-- customer_not_responding | refused | problem_on_the_way; p_goods: back_in_stock | lost. The
-- request carries the penalty as it stands, for the admin to see.
create or replace function public.support_request_failed_delivery(p_ticket_id uuid, p_reason text, p_goods text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'failed_delivery');
  v_order public.orders%rowtype;
  v_prepaid bigint;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if p_reason not in ('customer_not_responding', 'problem_on_the_way', 'refused') or p_goods not in ('back_in_stock', 'lost') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
              where t.order_id = v_order.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  select coalesce(sum(case when public.is_gateway(provider) then public.refundable_amount(id) else amount end), 0) into v_prepaid
    from public.payments where order_id = v_order.id and (provider = 'wallet' or public.is_gateway(provider)) and status in ('captured', 'partially_refunded');
  return public.support_file_request(p_ticket_id, 'failed_delivery', v_prepaid, null, '[]', null,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'prepaid', v_prepaid,
                       'reason', p_reason, 'goods', p_goods, 'status', v_order.status, 'rider_id', v_order.rider_id,
                       'penalty', core.door_penalty(v_order.id, p_reason), 'door', core.door_proof_text(v_order.id)),
    p_note);
end;
$$;

-- Failed delivery, as approved (0052), now with the penalty: worked out before the cancellation
-- (the rider's tab line is still open then), then kept from what cancel_order gives back (the
-- online refunds it just queued first, then the wallet). What is not covered is owed as dues.
create or replace function public.apply_failed_delivery(p_approval_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ap public.support_approvals%rowtype;
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_reason text;
  v_goods text;
  v_note text;
  v_wallet bigint;
  v_res jsonb;
  v_ids jsonb := '[]'::jsonb;
  v_id uuid;
  v_have integer;
  v_size record;  -- a loose size draws on its basin (0072)
  v_rows jsonb;
  r record;
  v_pen jsonb;
  v_left bigint := 0;
  v_take bigint;
  v_from_online bigint := 0;
  v_from_wallet bigint := 0;
  v_before uuid[];
  v_total bigint := 0;
  v_owed bigint;
  v_dues uuid;
begin
  select * into v_ap from public.support_approvals where id = p_approval_id;
  select * into v_ticket from public.support_tickets where id = v_ap.ticket_id;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') or exists (select 1 from public.failed_deliveries where order_id = v_order.id) then
    raise exception 'ORDER_CHANGED' using errcode = 'P0001';  -- delivered, cancelled or recorded since
  end if;
  v_reason := v_ap.details->>'reason';
  v_goods := v_ap.details->>'goods';
  v_note := 'Failed delivery (' || lower(public.failed_delivery_reason_label(v_reason)) || ') · ticket ' || v_ticket.ticket_number;

  -- The penalty, by the rules as they stand now.
  v_pen := core.door_penalty(v_order.id, v_reason);
  if (v_pen->>'applies')::boolean then
    v_total := (v_pen->>'total')::bigint;
    v_left := v_total;
  end if;

  -- What has left stock already, before the cancellation releases the hold.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sold', x.sold, 'ordered', x.ordered) order by x.product_id), '[]'::jsonb)
    into v_rows
    from (select i.product_id, coalesce(max(s.quantity), 0) as sold, sum(i.quantity)::int as ordered
            from public.order_items i left join public.order_stock_out(v_order.id) s on s.product_id = i.product_id
           where i.order_id = v_order.id group by i.product_id) x;

  select coalesce(sum(amount), 0) into v_wallet from public.payments
   where order_id = v_order.id and provider = 'wallet' and status in ('captured', 'partially_refunded');
  select coalesce(array_agg(f.id), '{}') into v_before from public.refunds f join public.payments p on p.id = f.payment_id where p.order_id = v_order.id;
  v_res := public.cancel_order(v_order.id, auth.uid(), 'Delivery failed: ' || public.failed_delivery_reason_label(v_reason), false);

  -- The penalty is kept from the refunds just queued (largest first), then from the wallet.
  for r in select f.id, f.amount from public.refunds f join public.payments p on p.id = f.payment_id
            where p.order_id = v_order.id and f.status = 'pending' and not (f.id = any (v_before))
            order by f.amount desc, f.id
  loop
    exit when v_left <= 0;
    v_take := least(v_left, r.amount);
    if v_take = r.amount then
      delete from public.refunds where id = r.id;
    else
      update public.refunds set amount = amount - v_take, reason = coalesce(reason, 'Order cancelled') || ' (penalty kept)' where id = r.id;
    end if;
    v_left := v_left - v_take;
    v_from_online := v_from_online + v_take;
  end loop;
  if v_left > 0 and v_wallet > 0 then
    v_take := least(v_left, v_wallet);
    update public.profiles set wallet_balance = wallet_balance - v_take where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
    values (v_order.user_id, -v_take, 'penalty', v_order.id, 'Penalty for a failed delivery (' || lower(public.failed_delivery_reason_label(v_reason)) || ')');
    v_left := v_left - v_take;
    v_from_wallet := v_take;
  end if;
  v_owed := greatest(v_left, 0);

  for r in select (e->>'product_id')::uuid as product_id, (e->>'sold')::int as sold, (e->>'ordered')::int as ordered from jsonb_array_elements(v_rows) e loop
    if v_goods = 'back_in_stock' then
      if r.sold > 0 then
        v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, r.sold, 'failed_return', v_order.order_number, 'Back in stock · ' || v_note);
        v_ids := v_ids || to_jsonb(v_id::text);
      end if;
    else
      if r.sold > 0 then
        -- The goods left stock as sold; they were lost instead.
        update public.stock_movements set kind = 'delivery_lost', ticket_id = v_ticket.id, note = 'Lost · ' || v_note
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'sale';
        select v_ids || coalesce(jsonb_agg(to_jsonb(id::text)), '[]'::jsonb) into v_ids from public.stock_movements
         where reference = v_order.order_number and store_id = v_order.store_id
           and (product_id = r.product_id or size_product_id = r.product_id) and kind = 'delivery_lost';
      end if;
      if r.ordered > r.sold then
        -- Only held for the order: the goods leave stock now, as lost.
        select * into v_size from public.loose_size_of(r.product_id);
        if v_size.group_id is not null then
          select quantity / v_size.amount into v_have from public.inventory where store_id = v_order.store_id and product_id = v_size.basin_product_id;
        else
          select quantity into v_have from public.inventory where store_id = v_order.store_id and product_id = r.product_id;
        end if;
        if least(r.ordered - r.sold, coalesce(v_have, 0)) > 0 then
          v_id := public.ticket_stock_line(v_ticket.id, v_order.store_id, r.product_id, -least(r.ordered - r.sold, v_have), 'delivery_lost', v_order.order_number, 'Lost · ' || v_note);
          v_ids := v_ids || to_jsonb(v_id::text);
        end if;
      end if;
    end if;
  end loop;

  insert into public.failed_deliveries (order_id, ticket_id, approval_id, store_id, rider_id, reason, goods, note, order_total,
                                        refund_online, refund_wallet, requested_by, approved_by, penalty, penalty_from_refund)
  values (v_order.id, v_ticket.id, v_ap.id, v_order.store_id, v_order.rider_id, v_reason, v_goods, nullif(trim(v_ap.note), ''), v_order.total,
          coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online, v_wallet - v_from_wallet, v_ap.requested_by, auth.uid(),
          v_total, v_from_online + v_from_wallet);

  if v_total > 0 then
    insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status, paid_via, settled_at, approval_id)
    values (v_order.user_id, v_order.id, v_order.order_number, v_reason, v_total,
            v_pen - 'applies' - 'prepaid' - 'from_refund' - 'owed' - 'total',
            v_from_online + v_from_wallet, v_owed,
            case when v_owed > 0 then 'open' else 'paid' end, case when v_owed = 0 then 'refund' end, case when v_owed = 0 then now() end, v_ap.id)
    returning id into v_dues;
    -- The customer reads why on their ticket (the same words the app shows on the order).
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
    values (v_ticket.id, auth.uid(), 'system',
            format('Your order %s could not be delivered (%s). A penalty of ₹%s applies: delivery fee ₹%s, handling fee ₹%s, the delivery partner''s trip ₹%s, packing ₹%s%s.',
                   v_order.order_number, lower(public.failed_delivery_reason_label(v_reason)), public.rupees_text(v_total),
                   public.rupees_text((v_pen->>'delivery_fee')::bigint), public.rupees_text((v_pen->>'handling_fee')::bigint),
                   public.rupees_text((v_pen->>'rider_pay')::bigint), public.rupees_text((v_pen->>'packing')::bigint),
                   case when (v_pen->>'gateway_fee')::bigint > 0 then ', payment gateway fee ₹' || public.rupees_text((v_pen->>'gateway_fee')::bigint) else '' end)
            || case when v_from_online + v_from_wallet > 0 then format(' ₹%s was kept from your refund.', public.rupees_text(v_from_online + v_from_wallet)) else '' end
            || case when v_owed > 0 then format(' ₹%s is due: cash on delivery is off until it is paid (Account > Dues).', public.rupees_text(v_owed)) else '' end,
            false);
  end if;

  perform public.support_log(v_ticket.id, 'failed_delivery', jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
    'reason', v_reason, 'goods', v_goods, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online,
    'refund_wallet', v_wallet - v_from_wallet, 'lines', jsonb_array_length(v_ids), 'penalty', v_total, 'penalty_from_refund', v_from_online + v_from_wallet,
    'owed', v_owed));
  return jsonb_build_object('order_id', v_order.id, 'movement_ids', v_ids, 'refund_online', coalesce((v_res->>'refund_online')::bigint, 0) - v_from_online,
                            'refund_wallet', v_wallet - v_from_wallet, 'penalty', v_total, 'owed', v_owed, 'dues_id', v_dues);
end;
$$;
revoke execute on function public.apply_failed_delivery(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 7. Dues and cash on delivery
-- ---------------------------------------------------------------------------------------------
create or replace function core.cod_blocked(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.customer_dues d where d.user_id = p_user_id and d.status = 'open'
                   and d.created_at > now() - make_interval(years => (core.door_rules()).cod_off_years));
$$;
revoke execute on function core.cod_blocked(uuid) from public;

-- Every way of ordering (the app, the website, B2B, photo lists, accepting a bill, an admin's
-- order) refuses cash on delivery while dues are open. Restoring a voided order is not ordering.
create or replace function public.orders_cod_dues()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.payment_method = 'cod' and (tg_op = 'INSERT' or old.payment_method is distinct from 'cod')
     and coalesce(current_setting('ration.restoring', true), '') <> 'on' and core.cod_blocked(new.user_id) then
    raise exception 'COD_BLOCKED_DUES' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_cod_dues() from public, anon, authenticated, service_role;
create trigger orders_cod_dues before insert or update of payment_method on public.orders
  for each row execute function public.orders_cod_dues();

-- Marks dues paid (or waived) once.
create or replace function core.settle_dues(p_dues_id uuid, p_status text, p_via text, p_by uuid, p_note text)
returns void language sql security definer set search_path = public as $$
  update public.customer_dues set status = p_status, paid_via = p_via, settled_at = now(), settled_by = p_by, settle_note = nullif(trim(p_note), '')
   where id = p_dues_id and status = 'open';
$$;
revoke execute on function core.settle_dues(uuid, text, text, uuid, text) from public;

-- The customer: their dues and whether cash on delivery is off.
create or replace function public.my_dues()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'cod_blocked', core.cod_blocked(auth.uid()),
    'open_total', (select coalesce(sum(owed), 0) from public.customer_dues where user_id = auth.uid() and status = 'open'),
    'dues', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'order_id', d.order_id, 'order_number', d.order_number, 'reason', d.reason,
                                                         'amount', d.amount, 'breakdown', d.breakdown, 'from_refund', d.from_refund, 'owed', d.owed,
                                                         'status', d.status, 'paid_via', d.paid_via, 'settled_at', d.settled_at, 'created_at', d.created_at)
                                      order by d.created_at desc)
                        from public.customer_dues d where d.user_id = auth.uid()), '[]'::jsonb));
end;
$$;

-- The customer pays dues from their RATION wallet.
create or replace function public.pay_dues_from_wallet(p_dues_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.customer_dues%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into v from public.customer_dues where id = p_dues_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status <> 'open' then
    raise exception 'DUES_SETTLED' using errcode = 'P0001';
  end if;
  if (select wallet_balance from public.profiles where id = auth.uid() for update) < v.owed then
    raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
  end if;
  update public.profiles set wallet_balance = wallet_balance - v.owed where id = auth.uid();
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (auth.uid(), -v.owed, 'dues', v.order_id, 'Dues paid for order ' || v.order_number);
  perform core.settle_dues(v.id, 'paid', 'wallet', auth.uid(), null);
  return public.my_dues();
end;
$$;

-- pay-dues (the edge function, service key): what to charge, and the checkouts opened before.
create or replace function public.dues_checkout(p_dues_id uuid, p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.customer_dues%rowtype;
begin
  select * into v from public.customer_dues where id = p_dues_id and user_id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object('dues_id', v.id, 'order_number', v.order_number, 'owed', v.owed, 'status', v.status,
    'attempts', coalesce((select jsonb_agg(jsonb_build_object('provider_order_id', p.provider_order_id, 'amount', p.amount, 'status', p.status) order by p.created_at desc)
                            from public.customer_dues_payments p where p.dues_id = v.id), '[]'::jsonb));
end;
$$;

create or replace function public.attach_dues_payment(p_dues_id uuid, p_provider_order_id text, p_amount bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.customer_dues_payments (dues_id, provider_order_id, amount) values (p_dues_id, p_provider_order_id, p_amount)
  on conflict (provider_order_id) do nothing;
end;
$$;

-- A payment the gateway confirmed (pay-dues or the webhook): recorded once; the dues are paid
-- when what came in covers them. Answers the dues' status.
create or replace function public.confirm_dues_payment(p_provider_order_id text, p_provider_payment_id text, p_amount bigint, p_raw jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  p public.customer_dues_payments%rowtype;
  v public.customer_dues%rowtype;
begin
  select * into p from public.customer_dues_payments where provider_order_id = p_provider_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p.status <> 'captured' then
    update public.customer_dues_payments
       set status = 'captured', provider_payment_id = p_provider_payment_id, amount = coalesce(nullif(p_amount, 0), amount), raw = p_raw, updated_at = now()
     where id = p.id;
  end if;
  select * into v from public.customer_dues where id = p.dues_id for update;
  if v.status = 'open' and (select coalesce(sum(amount), 0) from public.customer_dues_payments where dues_id = v.id and status = 'captured') >= v.owed then
    perform core.settle_dues(v.id, 'paid', 'online', v.user_id, 'Paid online · ' || p_provider_payment_id);
  end if;
  return (select status from public.customer_dues where id = v.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. The customer's code
-- ---------------------------------------------------------------------------------------------
-- Shown on the customer's open order: the code, whether the rider will ask for it, and whether
-- the rider is at the door.
create or replace function public.order_delivery_code(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found or auth.uid() is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status in ('delivered', 'cancelled', 'refunded') then
    return null;
  end if;
  return jsonb_build_object('code', core.door_code(o.id), 'required', core.door_code_required(o),
                            'arrived_at', (select arrived_at from public.order_door where order_id = o.id));
end;
$$;

revoke execute on function public.my_dues(), public.pay_dues_from_wallet(uuid), public.order_delivery_code(uuid) from public, anon, service_role;
grant execute on function public.my_dues(), public.pay_dues_from_wallet(uuid), public.order_delivery_code(uuid) to authenticated;
revoke execute on function public.dues_checkout(uuid, uuid), public.attach_dues_payment(uuid, text, bigint),
  public.confirm_dues_payment(text, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.dues_checkout(uuid, uuid), public.attach_dues_payment(uuid, text, bigint),
  public.confirm_dues_payment(text, text, bigint, jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 9. Console 1: settings, the record on the order, flags, dues and SOS alerts
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_door_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.current_role() = 'store_staff' or public.is_support()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(r) - 'id' || jsonb_build_object('updated_by_name', p.full_name,
                   'brand_support_phone', (select b.support_phone from core.brands b where b.id = public.default_brand_id()))
            from public.door_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

create or replace function public.admin_set_door_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.door_rules%rowtype;
  k text;
begin
  perform core.require_admin();
  if jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_rules) loop
    if k in ('id', 'updated_at', 'updated_by') or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'door_rules' and column_name = k) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  begin
    select * into v from jsonb_populate_record((select r from public.door_rules r where r.id), p_rules);
    update public.door_rules set
      radius_m = v.radius_m, location_fresh_min = v.location_fresh_min, wait_min = v.wait_min, wait_calls = v.wait_calls,
      b2b_wait_min = v.b2b_wait_min, b2b_wait_calls = v.b2b_wait_calls, code_cash_above = v.code_cash_above,
      code_any_above = v.code_any_above, code_b2b = v.code_b2b, code_tries = v.code_tries, packing_cost = v.packing_cost,
      gateway_fee_pct = v.gateway_fee_pct, cod_off_years = v.cod_off_years,
      support_phone = nullif(regexp_replace(coalesce(v.support_phone, ''), '\D', '', 'g'), ''),
      emergency_phone = regexp_replace(coalesce(v.emergency_phone, ''), '\D', '', 'g'),
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_door_rules();
end;
$$;

-- Support, admins and the location's staff: what happened at the door, for one order.
create or replace function public.admin_order_door(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_support() or public.is_location_staff(o.store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.door_state(o.id) || jsonb_build_object(
    'proof', core.door_proof_text(o.id),
    'record', (select to_jsonb(d) || jsonb_build_object('rider_name', pr.full_name, 'override_by_name', po.full_name, 'cleared_by_name', pc.full_name)
                 from public.order_door d left join public.profiles pr on pr.id = d.rider_id left join public.profiles po on po.id = d.code_override_by
                 left join public.profiles pc on pc.id = d.flag_cleared_by where d.order_id = o.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'distance_m', e.distance_m, 'note', e.note,
                                                            'lat', e.lat, 'lng', e.lng, 'by', coalesce(pa.full_name, pa.phone)) order by e.created_at)
                          from public.order_door_events e left join public.profiles pa on pa.id = e.actor_id where e.order_id = o.id), '[]'::jsonb),
    'dues', (select to_jsonb(d) from public.customer_dues d where d.order_id = o.id),
    'cod_blocked', core.cod_blocked(o.user_id));
end;
$$;

-- Admin: the rider may deliver this order without the code (the customer lost it, the code is
-- locked after wrong tries). Logged under the admin.
create or replace function public.admin_door_code_override(p_order_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  perform core.require_admin();
  if nullif(trim(p_note), '') is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status in ('delivered', 'cancelled', 'refunded') then
    raise exception 'ORDER_CHANGED' using errcode = 'P0001';
  end if;
  insert into public.order_door (order_id, rider_id, code_override_at, code_override_by, code_override_note)
  values (o.id, o.rider_id, now(), auth.uid(), left(trim(p_note), 300))
  on conflict (order_id) do update set code_override_at = excluded.code_override_at, code_override_by = excluded.code_override_by,
                                       code_override_note = excluded.code_override_note, updated_at = now();
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, note) values (o.id, 'code_override', o.rider_id, auth.uid(), left(trim(p_note), 300));
  return public.admin_order_door(o.id);
end;
$$;

-- Support: deliveries made away from the pin (flagged), newest first; open ones only by default.
create or replace function public.admin_door_flags(p_open_only boolean default true, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_support();
  return coalesce((select jsonb_agg(x order by x.flagged_at desc) from (
    select d.order_id, o.order_number, o.total, o.payment_method, o.channel, s.name as store, d.flagged_at, d.delivered_m, d.away_reason,
           d.rider_id, coalesce(pr.full_name, pr.phone) as rider, d.flag_cleared_at, coalesce(pc.full_name, pc.phone) as cleared_by, d.flag_note,
           d.code_override_at is not null as code_override
      from public.order_door d join public.orders o on o.id = d.order_id join public.stores s on s.id = o.store_id
      left join public.profiles pr on pr.id = d.rider_id left join public.profiles pc on pc.id = d.flag_cleared_by
     where d.flagged_at is not null and (not p_open_only or d.flag_cleared_at is null)
     order by d.flagged_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))) x), '[]'::jsonb);
end;
$$;

create or replace function public.admin_clear_door_flag(p_order_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_support();
  if nullif(trim(p_note), '') is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  update public.order_door set flag_cleared_at = now(), flag_cleared_by = auth.uid(), flag_note = left(trim(p_note), 300), updated_at = now()
   where order_id = p_order_id and flagged_at is not null and flag_cleared_at is null;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into public.order_door_events (order_id, kind, actor_id, note) values (p_order_id, 'flag_cleared', auth.uid(), left(trim(p_note), 300));
end;
$$;

-- Support and admins: dues (open by default), newest first.
create or replace function public.admin_dues(p_status text default 'open', p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_support();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select d.*, coalesce(pu.full_name, pu.phone) as customer, pu.phone as customer_phone, coalesce(ps.full_name, ps.phone) as settled_by_name
      from public.customer_dues d left join public.profiles pu on pu.id = d.user_id left join public.profiles ps on ps.id = d.settled_by
     where p_status is null or d.status = p_status
     order by d.created_at desc limit greatest(1, least(coalesce(p_limit, 200), 1000))) x), '[]'::jsonb);
end;
$$;

-- Admin: waive dues, or record them paid in cash (at a store). Logged under the admin; cash on
-- delivery comes back when nothing else is open.
create or replace function public.admin_settle_dues(p_dues_id uuid, p_action text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  if p_action not in ('waive', 'cash') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  perform 1 from public.customer_dues where id = p_dues_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if (select status from public.customer_dues where id = p_dues_id) <> 'open' then
    raise exception 'DUES_SETTLED' using errcode = 'P0001';
  end if;
  perform core.settle_dues(p_dues_id, case when p_action = 'waive' then 'waived' else 'paid' end, case when p_action = 'cash' then 'cash' end,
                           auth.uid(), left(trim(p_note), 300));
end;
$$;

-- Admins: SOS alerts from riders, open first, with the rider, the order and both the alert's
-- position and the rider's live one.
create or replace function public.admin_sos_alerts(p_open_only boolean default true, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return coalesce((select jsonb_agg(x order by x.open desc, x.created_at desc) from (
    select a.id, a.status, a.status = 'open' as open, a.created_at, a.rider_id, coalesce(p.full_name, p.phone) as rider, p.phone as rider_phone,
           a.order_id, o.order_number, o.status as order_status, s.name as store, a.lat, a.lng, a.location_at,
           l.lat as live_lat, l.lng as live_lng, l.updated_at as live_at,
           a.handled_at, coalesce(h.full_name, h.phone) as handled_by, a.handled_note
      from public.rider_sos_alerts a join public.profiles p on p.id = a.rider_id
      left join public.orders o on o.id = a.order_id left join public.stores s on s.id = o.store_id
      left join public.rider_locations l on l.rider_id = a.rider_id left join public.profiles h on h.id = a.handled_by
     where not p_open_only or a.status = 'open'
     order by a.status = 'open' desc, a.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 500))) x), '[]'::jsonb);
end;
$$;

create or replace function public.admin_handle_sos(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  update public.rider_sos_alerts set status = 'handled', handled_at = now(), handled_by = auth.uid(), handled_note = left(nullif(trim(p_note), ''), 300)
   where id = p_id and status = 'open';
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.admin_door_rules(), public.admin_set_door_rules(jsonb), public.admin_order_door(uuid),
  public.admin_door_code_override(uuid, text), public.admin_door_flags(boolean, integer), public.admin_clear_door_flag(uuid, text),
  public.admin_dues(text, integer), public.admin_settle_dues(uuid, text, text), public.admin_sos_alerts(boolean, integer),
  public.admin_handle_sos(uuid, text)
  from public, anon, service_role;
grant execute on function public.admin_door_rules(), public.admin_set_door_rules(jsonb), public.admin_order_door(uuid),
  public.admin_door_code_override(uuid, text), public.admin_door_flags(boolean, integer), public.admin_clear_door_flag(uuid, text),
  public.admin_dues(text, integer), public.admin_settle_dues(uuid, text, text), public.admin_sos_alerts(boolean, integer),
  public.admin_handle_sos(uuid, text)
  to authenticated;

-- Orders placed before this migration get their codes now (open ones only).
select core.door_code(o.id) from public.orders o
 where o.status not in ('delivered', 'cancelled', 'refunded')
   and not exists (select 1 from public.order_delivery_codes c where c.order_id = o.id);
