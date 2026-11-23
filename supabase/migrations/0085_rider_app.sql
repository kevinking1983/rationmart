-- 0085: the delivery app for RATION's riders. Fixed rules the team sets in Console 1 (Delivery
-- rules > Riders); nothing here is AI.
--
-- * Settings (public.rider_rules, one row; admins change them): how far from the rider the pool
--   reaches (2 km), the seconds a rider has to accept an order given automatically (60), the
--   margin over a vehicle's weight limit before a re-trip for a heavy load can be asked (20%), and
--   the days a customer may rate a delivery (7).
-- * "Today" starts at midnight India time (core.ist_day_start), as rider_cash_today (0058) already
--   did: the delivery app's "Delivered today", the location dashboard, the auto-assign tie-break and
--   the admin assistant's rider list counted from midnight UTC (05:30 in India).
-- * Riders cannot go offline while they hold orders (rider_set_online: HOLDING_ORDERS); the app also
--   keeps them from logging out. A 2-day order held for a later slot does not count until it is
--   picked up.
-- * Less customer data for riders: a rider reads an order (and its lines) only while it is theirs
--   and open; after delivery it is gone from their app. Their history comes from rider_history
--   (store, order number, distance, pay; no address, name or phone). The pool comes from
--   rider_pool (store, distance, items, cash; the drop's pincode only), no longer from the table.
--   The app shows the customer's phone masked while the order is open (a masked call needs a
--   calling provider: audit 157).
-- * The pool by where the rider is (audit 155): ready orders from stores within pool_radius_m of
--   the rider's latest position (fresh: 10 minutes), with a count of those farther away. Taking one
--   (rider_claim_order) needs the rider online, with a fresh position, within that distance. A B2B
--   shop's own riders keep seeing all of their shop's orders. Auto-assign is unchanged.
-- * Accept timer: an order given automatically (auto_assign_rider) is an offer the rider accepts
--   within offer_accept_s (rider_accept_order). Not accepted in time, it goes to the next rider (as a
--   decline, "did not accept in time"), by a job every minute (run_rider_offer_jobs). Orders a rider
--   takes from the pool, and riders an admin chooses, need no accepting.
-- * Fake GPS at the door (audit 109): the app sends Android's mock-location flag with each position
--   (rider_update_location p_mocked). A door step (arrived, delivered, not answering, refused) taken
--   on a faked position is marked on its record and the order is flagged for an admin
--   (order_door.mock_at; Console 1: Orders > At the door). Its penalty waits for an admin's check
--   (core.door_penalty holds it); an admin who finds the step genuine lets the penalty apply, also
--   after the failed delivery was approved (as dues).
-- * Report a problem after pickup (rider_report_problem): a plain button (no AI) that opens the
--   urgent "delivery not reached" ticket for support, with the rider's words.
-- * Ratings (audit 162): customers rate a delivered order (1 to 5 stars, quick tags polite, on time,
--   careful) for rating_days; riders see only their own average (rider_summary), admins each
--   rider's. Full history with totals per day and week (rider_history, admin_rider_history).
-- * Re-trip for a heavy load (point 82): products get a weight (weight_g, grams, optional). The
--   location's staff may ask for a re-trip only when a low estimate of the order's weight (the
--   product's weight, else the weight its unit gives, else nothing) is above the rider's vehicle
--   limit plus the margin; an admin approves, and the rider's tab gets a bonus of the order's first
--   trip pay (under the admin).
-- * The rider's notice (privacy and background location): the version each rider accepted.
--
-- Replaced: rider_summary (0024), rider_set_online (0024), rider_claim_order (0071),
-- auto_assign_rider (0071), report_staff_dashboard_core (0052), ai_admin_rider_options (0055),
-- core.door_penalty (0073), admin_order_door (0073), schedule_background_jobs (0015).
-- Dropped and made again with a new argument: rider_update_location (0049; p_mocked).
-- Altered: rider_locations (mocked, mocked_at), order_door (mock columns), order_door_events (mocked;
-- kinds 'problem' and 'mock_checked'), products (weight_g). Policies: "orders read" (0020) and
-- "order_items read" (0020) narrowed for riders; "orders rider pool read" and "order_items rider pool
-- read" (0023) dropped. New triggers: order_door_events_mock (before insert on order_door_events),
-- orders_close_offers (after update of rider_id on orders).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings and India's day
-- ---------------------------------------------------------------------------------------------
create table public.rider_rules (
  id boolean primary key default true check (id),
  pool_radius_m integer not null default 2000 check (pool_radius_m between 200 and 50000),
  offer_accept_s integer not null default 60 check (offer_accept_s between 15 and 600),
  retrip_margin_pct integer not null default 20 check (retrip_margin_pct between 0 and 300),
  rating_days integer not null default 7 check (rating_days between 1 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.rider_rules (id) values (true);
alter table public.rider_rules enable row level security;  -- read through the functions below
revoke all on table public.rider_rules from public, anon, authenticated, service_role;

create or replace function core.rider_rules()
returns public.rider_rules language sql stable security definer set search_path = public as $$
  select r from public.rider_rules r where r.id;
$$;

-- Today in India, and when it started (midnight India time).
create or replace function core.ist_today()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;
create or replace function core.ist_day_start(p_day date default null)
returns timestamptz language sql stable as $$
  select (coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date))::timestamp at time zone 'Asia/Kolkata';
$$;
revoke execute on function core.rider_rules(), core.ist_today(), core.ist_day_start(date) from public;

create or replace function public.admin_rider_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(r) - 'id' || jsonb_build_object('updated_by_name', coalesce(p.full_name, p.phone))
            from public.rider_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

create or replace function public.admin_set_rider_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.rider_rules%rowtype := core.rider_rules();
begin
  perform core.require_admin();
  begin
    v.pool_radius_m := coalesce((p_rules->>'pool_radius_m')::integer, v.pool_radius_m);
    v.offer_accept_s := coalesce((p_rules->>'offer_accept_s')::integer, v.offer_accept_s);
    v.retrip_margin_pct := coalesce((p_rules->>'retrip_margin_pct')::integer, v.retrip_margin_pct);
    v.rating_days := coalesce((p_rules->>'rating_days')::integer, v.rating_days);
    update public.rider_rules set pool_radius_m = v.pool_radius_m, offer_accept_s = v.offer_accept_s, retrip_margin_pct = v.retrip_margin_pct,
                                  rating_days = v.rating_days, updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_rider_rules();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------------------------
-- Android's "mock location" flag on the latest position (a fake-GPS app), and when one was last seen.
alter table public.rider_locations
  add column mocked boolean not null default false,
  add column mocked_at timestamptz;

-- A door step on a faked position: flagged for an admin, whose check decides the penalty.
alter table public.order_door
  add column mock_at timestamptz,              -- the first door step on a faked position
  add column mock_checked_at timestamptz,
  add column mock_checked_by uuid references public.profiles (id) on delete set null,
  add column mock_genuine boolean,             -- the admin found the rider was really there
  add column mock_note text;
create index order_door_mock_idx on public.order_door (mock_at desc) where mock_at is not null;

alter table public.order_door_events add column mocked boolean not null default false;
alter table public.order_door_events drop constraint order_door_events_kind_check;
alter table public.order_door_events add constraint order_door_events_kind_check
  check (kind in ('arrived', 'call', 'not_answering', 'refused', 'delivered', 'delivered_away', 'wrong_code', 'code_override',
                  'flag_cleared', 'problem', 'mock_checked'));

-- An order given to a rider automatically, waiting for the rider to accept it.
create table public.rider_offers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'offered' check (status in ('offered', 'accepted', 'missed', 'cancelled')),
  closed_at timestamptz
);
create unique index rider_offers_open_idx on public.rider_offers (order_id) where status = 'offered';
create index rider_offers_rider_idx on public.rider_offers (rider_id, offered_at desc);
alter table public.rider_offers enable row level security;  -- read through the functions below
revoke all on table public.rider_offers from public, anon, authenticated, service_role;

-- A customer's rating of a delivery: one per order.
create table public.delivery_ratings (
  order_id uuid primary key references public.orders (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  tags text[] not null default '{}' check (tags <@ array['polite', 'on_time', 'careful']::text[]),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index delivery_ratings_rider_idx on public.delivery_ratings (rider_id, created_at desc);
alter table public.delivery_ratings enable row level security;
create policy "delivery_ratings own read" on public.delivery_ratings for select using (user_id = auth.uid());
revoke all on table public.delivery_ratings from public, anon, authenticated, service_role;
grant select on table public.delivery_ratings to authenticated, service_role;

-- The rider's notice (privacy and background location) each rider accepted, by version.
create table public.rider_notice_acks (
  rider_id uuid not null references public.profiles (id) on delete cascade,
  version text not null check (version ~ '^[0-9A-Za-z._-]{1,40}$'),
  accepted_at timestamptz not null default now(),
  primary key (rider_id, version)
);
alter table public.rider_notice_acks enable row level security;  -- read through the functions below
revoke all on table public.rider_notice_acks from public, anon, authenticated, service_role;

-- A product's weight in grams, when known (the product form sets it). Optional: without it the
-- weight comes from the unit ("5 kg").
alter table public.products add column if not exists weight_g integer check (weight_g is null or (weight_g > 0 and weight_g <= 1000000));

-- A re-trip because the load is too heavy for one trip: asked by the location's staff, decided by an admin.
create table public.order_retrips (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  rider_id uuid references public.profiles (id) on delete set null,
  vehicle_type text not null check (vehicle_type in ('bike', 'auto', 'van')),
  low_kg numeric(8, 2) not null,       -- the low estimate of the order's weight when asked
  limit_kg numeric(8, 1) not null,     -- the vehicle's limit then
  margin_pct integer not null,         -- the margin then
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text check (char_length(note) <= 300),
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 300),
  amount bigint not null default 0 check (amount >= 0),   -- paise: the bonus on the rider's tab
  tab_entry_id uuid
);
create unique index order_retrips_live_idx on public.order_retrips (order_id) where status in ('pending', 'approved');
create index order_retrips_pending_idx on public.order_retrips (requested_at desc) where status = 'pending';
alter table public.order_retrips enable row level security;  -- read through the functions below
revoke all on table public.order_retrips from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Positions with the mock flag, and door steps on a faked position
-- ---------------------------------------------------------------------------------------------
drop function public.rider_update_location(double precision, double precision, real);
create or replace function public.rider_update_location(p_lat double precision, p_lng double precision, p_heading real default null,
                                                        p_mocked boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.rider_locations (rider_id, lat, lng, heading, mocked, mocked_at)
  values (auth.uid(), p_lat, p_lng, p_heading, coalesce(p_mocked, false), case when p_mocked then now() end)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now(),
                                       mocked = excluded.mocked, mocked_at = coalesce(excluded.mocked_at, rider_locations.mocked_at)
   where rider_locations.hold_until is null or rider_locations.hold_until < now();
end;
$$;
revoke execute on function public.rider_update_location(double precision, double precision, real, boolean) from public, anon, service_role;
grant execute on function public.rider_update_location(double precision, double precision, real, boolean) to authenticated;

-- A door step records whether the rider's position was faked; the first one flags the order.
create or replace function public.order_door_events_mock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('arrived', 'delivered', 'delivered_away', 'not_answering', 'refused') and new.rider_id is not null then
    new.mocked := coalesce((select l.mocked from public.rider_locations l where l.rider_id = new.rider_id), false);
    if new.mocked then
      insert into public.order_door (order_id, rider_id, mock_at) values (new.order_id, new.rider_id, new.created_at)
      on conflict (order_id) do update set mock_at = coalesce(order_door.mock_at, excluded.mock_at), updated_at = now();
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.order_door_events_mock() from public, anon, authenticated, service_role;
create trigger order_door_events_mock before insert on public.order_door_events
  for each row execute function public.order_door_events_mock();

-- The penalty (0073), held while a door step on a faked position waits for an admin's check, and
-- not applied when the admin did not find the rider was really there.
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
  if d.mock_at is not null and coalesce(d.mock_genuine, false) is false then
    -- held: waits for the check (or the admin did not find it genuine)
    return jsonb_build_object('applies', false, 'why', case when d.mock_checked_at is null then 'mock_location' else 'mock_not_genuine' end,
      'held_total', v_total, 'total', 0, 'prepaid', v_prepaid, 'from_refund', 0, 'owed', 0);
  end if;
  return jsonb_build_object('applies', true, 'proof', v_proof,
    'delivery_fee', o.delivery_fee, 'handling_fee', o.handling_fee, 'rider_pay', v_rider, 'packing', r.packing_cost,
    'gateway_fee', v_fee, 'gateway_fee_pct', r.gateway_fee_pct, 'total', v_total,
    'prepaid', v_prepaid, 'from_refund', least(v_total, v_prepaid), 'owed', v_total - least(v_total, v_prepaid));
end;
$$;

-- The record at the door (0073) with whether each step was on a faked position.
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
    'record', (select to_jsonb(d) || jsonb_build_object('rider_name', pr.full_name, 'override_by_name', po.full_name, 'cleared_by_name', pc.full_name,
                                                        'mock_checked_by_name', pm.full_name)
                 from public.order_door d left join public.profiles pr on pr.id = d.rider_id left join public.profiles po on po.id = d.code_override_by
                 left join public.profiles pc on pc.id = d.flag_cleared_by left join public.profiles pm on pm.id = d.mock_checked_by where d.order_id = o.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'distance_m', e.distance_m, 'note', e.note,
                                                            'lat', e.lat, 'lng', e.lng, 'by', coalesce(pa.full_name, pa.phone), 'mocked', e.mocked) order by e.created_at)
                          from public.order_door_events e left join public.profiles pa on pa.id = e.actor_id where e.order_id = o.id), '[]'::jsonb),
    'dues', (select to_jsonb(d) from public.customer_dues d where d.order_id = o.id),
    'cod_blocked', core.cod_blocked(o.user_id));
end;
$$;

-- Admins: orders with a door step on a faked position (waiting for a check first).
create or replace function public.admin_door_mock_flags(p_open_only boolean default true, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return coalesce((select jsonb_agg(x order by x.checked, x.mock_at desc) from (
    select d.order_id, o.order_number, o.status, s.name as store, d.mock_at, d.rider_id, coalesce(pr.full_name, pr.phone) as rider,
           (select array_agg(distinct e.kind) from public.order_door_events e where e.order_id = d.order_id and e.mocked) as steps,
           d.gave_up_kind, d.mock_checked_at is not null as checked, d.mock_checked_at, d.mock_genuine, d.mock_note,
           coalesce(pc.full_name, pc.phone) as checked_by,
           (select f.penalty from public.failed_deliveries f where f.order_id = d.order_id) as penalty,
           exists (select 1 from public.failed_deliveries f where f.order_id = d.order_id) as failed
      from public.order_door d join public.orders o on o.id = d.order_id join public.stores s on s.id = o.store_id
      left join public.profiles pr on pr.id = d.rider_id left join public.profiles pc on pc.id = d.mock_checked_by
     where d.mock_at is not null and (not p_open_only or d.mock_checked_at is null)
     order by d.mock_checked_at is not null, d.mock_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))) x), '[]'::jsonb);
end;
$$;

-- Admin: checked the door steps on a faked position (calls, the customer, the map). Genuine: the
-- penalty applies as the rules say; if the failed delivery was already approved without it, the
-- penalty is owed now as dues. Not genuine: no penalty. Logged under the admin.
create or replace function public.admin_check_door_mock(p_order_id uuid, p_genuine boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.order_door%rowtype;
  f public.failed_deliveries%rowtype;
  o public.orders%rowtype;
  v_pen jsonb;
  v_total bigint;
begin
  perform core.require_admin();
  if nullif(trim(p_note), '') is null or p_genuine is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into d from public.order_door where order_id = p_order_id for update;
  if not found or d.mock_at is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if d.mock_checked_at is not null then
    raise exception 'ALREADY_CHECKED' using errcode = 'P0001';
  end if;
  update public.order_door set mock_checked_at = now(), mock_checked_by = auth.uid(), mock_genuine = p_genuine, mock_note = left(trim(p_note), 300),
                               updated_at = now()
   where order_id = p_order_id;
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, note)
  values (p_order_id, 'mock_checked', d.rider_id, auth.uid(), (case when p_genuine then 'Genuine: ' else 'Not confirmed: ' end) || left(trim(p_note), 280));

  -- Already approved without the penalty (it was held): owed now.
  select * into f from public.failed_deliveries where order_id = p_order_id for update;
  if p_genuine and f.order_id is not null and f.penalty = 0 and f.reason in ('customer_not_responding', 'refused')
     and not exists (select 1 from public.customer_dues where order_id = p_order_id) then
    v_pen := core.door_penalty(p_order_id, f.reason);
    v_total := coalesce((v_pen->>'total')::bigint, 0);
    if (v_pen->>'applies')::boolean and v_total > 0 then
      select * into o from public.orders where id = p_order_id;
      insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status, approval_id)
      values (o.user_id, o.id, o.order_number, f.reason, v_total, v_pen - 'applies' - 'prepaid' - 'from_refund' - 'owed' - 'total', 0, v_total, 'open', f.approval_id);
      update public.failed_deliveries set penalty = v_total where order_id = p_order_id;
      if f.ticket_id is not null then
        insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
        values (f.ticket_id, auth.uid(), 'system',
                format('Your order %s could not be delivered (%s). After checking the delivery partner''s visit, a penalty of ₹%s applies (delivery fee, handling fee, the delivery partner''s trip and packing%s). It is due: cash on delivery is off until it is paid (Account > Dues).',
                       o.order_number, lower(public.failed_delivery_reason_label(f.reason)), public.rupees_text(v_total),
                       case when coalesce((v_pen->>'gateway_fee')::bigint, 0) > 0 then ', and the payment gateway fee' else '' end),
                false);
        perform public.support_log(f.ticket_id, 'failed_delivery_penalty', jsonb_build_object('order_id', o.id, 'penalty', v_total, 'after_mock_check', true));
      end if;
    end if;
  end if;
  return public.admin_order_door(p_order_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The rider: summary, going offline, notice, problems after pickup
-- ---------------------------------------------------------------------------------------------
-- Orders a rider holds: open ones, but a 2-day order for a later slot only once picked up.
create or replace function core.rider_holding(p_rider_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.orders o
   where o.rider_id = p_rider_id and o.status = any (public.rider_busy_statuses())
     and (o.channel <> 'two_day' or o.status in ('picked_up', 'out_for_delivery'));
$$;
revoke execute on function core.rider_holding(uuid) from public;

create or replace function public.rider_summary()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.current_role() in ('rider', 'admin') then jsonb_build_object(
    'delivered_today', (select count(*) from public.orders where rider_id = auth.uid() and delivered_at >= core.ist_day_start()),
    'tips_today', (select coalesce(sum(tip), 0) from public.orders where rider_id = auth.uid() and delivered_at >= core.ist_day_start()),
    'cod_collected_today', (select coalesce(sum(total), 0) from public.orders where rider_id = auth.uid() and payment_method = 'cod' and delivered_at >= core.ist_day_start()),
    'delivered_total', (select count(*) from public.orders where rider_id = auth.uid() and status = 'delivered'),
    'is_online', coalesce((select is_online from public.rider_locations where rider_id = auth.uid()), false),
    -- Orders that keep the rider online and logged in.
    'holding', core.rider_holding(auth.uid()),
    -- Only the rider's own average, never single ratings.
    'rating_avg', (select round(avg(stars), 2) from public.delivery_ratings where rider_id = auth.uid()),
    'rating_count', (select count(*) from public.delivery_ratings where rider_id = auth.uid()),
    'notice_version', (select version from public.rider_notice_acks where rider_id = auth.uid() order by accepted_at desc limit 1)
  ) else null end;
$$;

-- Online and offline (0024). Not offline while holding orders: finish or hand them back first.
create or replace function public.rider_set_online(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not p_online and core.rider_holding(auth.uid()) > 0 then
    raise exception 'HOLDING_ORDERS' using errcode = 'P0001';
  end if;
  if p_lat is not null and p_lng is not null then
    insert into public.rider_locations (rider_id, lat, lng, is_online)
    values (auth.uid(), p_lat, p_lng, p_online)
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, is_online = excluded.is_online, updated_at = now();
  else
    update public.rider_locations set is_online = p_online, updated_at = now() where rider_id = auth.uid();
    if not found and p_online then
      raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
    end if;
  end if;
  if p_online then
    perform public.assign_waiting_orders();
  end if;
end;
$$;

create or replace function public.rider_accept_notice(p_version text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_version is null or p_version !~ '^[0-9A-Za-z._-]{1,40}$' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.rider_notice_acks (rider_id, version) values (auth.uid(), p_version) on conflict do nothing;
end;
$$;

-- A problem after pickup (no AI needed): the urgent "delivery not reached" ticket for support with
-- the rider's words, and a line on the record. Support decides what happens to the order.
create or replace function public.rider_report_problem(p_order_id uuid, p_kind text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.rider_order(p_order_id);
  a record;
  v_label text;
  v_note text := left(nullif(trim(p_note), ''), 500);
begin
  v_label := case p_kind
    when 'vehicle' then 'vehicle broke down'
    when 'accident' then 'accident on the way'
    when 'damaged' then 'items damaged or spilled'
    when 'wrong_items' then 'items missing or wrong in the bag'
    when 'address' then 'cannot find the address'
    when 'cash_refused' then 'customer will not pay cash'
    when 'other' then 'other problem' end;
  if v_label is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_kind = 'other' and v_note is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into a from core.rider_at(auth.uid(), o.id);
  insert into public.order_door_events (order_id, kind, rider_id, actor_id, lat, lng, distance_m, note)
  values (o.id, 'problem', auth.uid(), auth.uid(), a.lat, a.lng, a.distance_m, v_label || coalesce(': ' || v_note, ''));
  return core.door_ticket(o,
    'Rider reports a problem after pickup: ' || v_label || coalesce('. Note: ' || v_note, '') || '.',
    'Your delivery partner reported a problem on the way. Our support team is on it and will update you here.',
    jsonb_build_object('kind', 'problem', 'problem', p_kind));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The pool by where the rider is, and taking an order from it
-- ---------------------------------------------------------------------------------------------
-- A B2B shop's own delivery partner (store_members role 'delivery'): their pool is their shop's.
create or replace function core.rider_is_shop_rider(p_rider_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery');
$$;
revoke execute on function core.rider_is_shop_rider(uuid) from public;

-- Ready orders nobody has, from stores near the rider: what the Available tab lists. No customer
-- name, phone or address: the drop's pincode and its distance from the store only.
create or replace function public.rider_pool()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_rules public.rider_rules%rowtype := core.rider_rules();
  l public.rider_locations%rowtype;
  v_fresh boolean;
  v_shop boolean := core.rider_is_shop_rider(auth.uid());
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into l from public.rider_locations where rider_id = auth.uid();
  v_fresh := l.rider_id is not null and l.updated_at > now() - interval '10 minutes';
  return (
    with pool as (
      select o.*, s.name as store_name, s.kind as store_kind, s.lat as store_lat, s.lng as store_lng,
             core.order_lat(o) as drop_lat, core.order_lng(o) as drop_lng,
             case when v_fresh then core.door_distance_m(l.lat, l.lng, s.lat, s.lng) end as rider_m
        from public.orders o join public.stores s on s.id = o.store_id
       where o.rider_id is null and o.status = 'ready' and public.rider_serves_store(auth.uid(), o.store_id)
    ), near as (
      select * from pool p where v_shop or (p.rider_m is not null and p.rider_m <= v_rules.pool_radius_m)
    )
    select jsonb_build_object(
      'radius_m', v_rules.pool_radius_m,
      'online', coalesce(l.is_online, false),
      'has_position', v_fresh,
      'shop_rider', v_shop,
      'farther', (select count(*) from pool) - (select count(*) from near),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'id', n.id, 'order_number', n.order_number, 'status', n.status, 'channel', n.channel, 'payment_method', n.payment_method,
          'total', n.total, 'tip', n.tip, 'cash_to_collect', public.order_cash_to_collect(n.id),
          'promised_at', n.promised_at, 'slot_start', n.slot_start, 'slot_end', n.slot_end, 'created_at', n.created_at,
          'store', jsonb_build_object('id', n.store_id, 'name', n.store_name, 'kind', n.store_kind, 'lat', n.store_lat, 'lng', n.store_lng),
          'store_m', n.rider_m,
          'drop_m', core.door_distance_m(n.store_lat, n.store_lng, n.drop_lat, n.drop_lng),
          'pincode', n.address_snapshot->>'pincode',
          'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = n.id and i.quantity > 0))
        order by n.rider_m nulls last, n.created_at) from near n), '[]'::jsonb)));
end;
$$;

-- A rider takes an order from the pool (0071), now only online, with a fresh position, within the
-- pool distance of the order's store (a B2B shop's own riders: their shop's orders, as before).
create or replace function public.rider_claim_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  l public.rider_locations%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found or not public.rider_serves_store(auth.uid(), v_order.store_id) then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  select count(*) into v_active from public.orders
   where rider_id = auth.uid() and status = any (public.rider_busy_statuses()) and channel <> 'two_day';
  if v_active >= 3 then
    raise exception 'TOO_MANY_ACTIVE' using errcode = 'P0001';
  end if;
  if v_order.channel = 'ten_min' then
    if not (core.rider_work(auth.uid())).ten_min then
      raise exception 'NOT_TEN_MIN_RIDER' using errcode = 'P0001';
    end if;
    if not core.rider_two_day_allows(auth.uid(),
             now() + make_interval(secs => coalesce((select core.travel_s(rl.lat, rl.lng, v_store.lat, v_store.lng) from public.rider_locations rl where rl.rider_id = auth.uid()), 0)
                                           + core.travel_s(v_store.lat, v_store.lng, coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng))),
             coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng)) then
      raise exception 'TWO_DAY_SOON' using errcode = 'P0001';
    end if;
  end if;
  -- Online, and near the store (the pool's distance), unless the shop's own rider.
  select * into l from public.rider_locations where rider_id = auth.uid();
  if not coalesce(l.is_online, false) then
    raise exception 'NOT_ONLINE' using errcode = 'P0001';
  end if;
  if not core.rider_is_shop_rider(auth.uid()) then
    if l.updated_at <= now() - interval '10 minutes' then
      raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
    end if;
    if core.door_distance_m(l.lat, l.lng, v_store.lat, v_store.lng) > (core.rider_rules()).pool_radius_m then
      raise exception 'TOO_FAR_FROM_STORE' using errcode = 'P0001';
    end if;
  end if;
  update public.orders set rider_id = auth.uid() where id = p_order_id and rider_id is null and status = 'ready';
  if not found then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, 'ready', 'Rider accepted', auth.uid());
end;
$$;

-- Riders read an order (and its lines) only while it is theirs and open: no address history.
drop policy "orders rider pool read" on public.orders;
drop policy "order_items rider pool read" on public.order_items;
drop policy "orders read" on public.orders;
create policy "orders read" on public.orders for select
  using (user_id = auth.uid() or (rider_id = auth.uid() and status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery'))
         or public.can_work_store(store_id));
drop policy "order_items read" on public.order_items;
create policy "order_items read" on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id
                   and (o.user_id = auth.uid() or (o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery'))
                        or public.can_work_store(o.store_id))));

-- ---------------------------------------------------------------------------------------------
-- 6. Offers with an accept timer
-- ---------------------------------------------------------------------------------------------
create or replace function core.rider_offer(p_order_id uuid, p_rider_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.rider_offers set status = 'cancelled', closed_at = now() where order_id = p_order_id and status = 'offered';
  insert into public.rider_offers (order_id, rider_id, expires_at)
  values (p_order_id, p_rider_id, now() + make_interval(secs => (core.rider_rules()).offer_accept_s));
end;
$$;
revoke execute on function core.rider_offer(uuid, uuid) from public;

-- Assigns the best rider to one order (0071), unchanged but for India's day in the tie-break and
-- the offer the rider accepts.
create or replace function public.auto_assign_rider(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_rider uuid;
  v_lat double precision;
  v_lng double precision;
  c record;
  v_trip uuid[];
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.rider_id is not null or v_order.status not in ('packing', 'ready') then
    return null;
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  if not v_store.auto_assign_riders then
    return null;
  end if;
  v_lat := coalesce(core.order_lat(v_order), v_store.lat);
  v_lng := coalesce(core.order_lng(v_order), v_store.lng);

  -- 5. Join a trip: riders with an open trip at this store, least extra time first.
  if v_order.channel = 'ten_min' and (select group_on from public.delivery_rules where id) then
    for c in
      select x.rider_id, x.cost from (
        select rl.rider_id, core.trip_join_cost(rl.rider_id, rl.lat, rl.lng, v_order, core.open_trip(rl.rider_id, v_store.id)) as cost
          from public.rider_locations rl
         where exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.store_id = v_store.id and o.channel = 'ten_min'
                          and o.status in ('accepted', 'packing', 'ready') and o.id <> p_order_id)
           and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
           and public.rider_serves_store(rl.rider_id, v_store.id)) x
       where x.cost is not null
       order by x.cost, x.rider_id
    loop
      -- Lock the rider (two orders at the same moment must not both count on them), then check
      -- again with what is committed now.
      perform 1 from public.rider_locations where rider_id = c.rider_id for update skip locked;
      if found then
        v_trip := core.open_trip(c.rider_id, v_store.id);
        if core.trip_join_cost(c.rider_id, (select lat from public.rider_locations where rider_id = c.rider_id),
                               (select lng from public.rider_locations where rider_id = c.rider_id), v_order, v_trip) is not null then
          update public.orders set rider_id = c.rider_id where id = p_order_id;
          perform public.append_order_event(p_order_id, v_order.status,
            format('Rider assigned automatically, on one trip with %s other order%s', cardinality(v_trip), case when cardinality(v_trip) = 1 then '' else 's' end), null);
          perform core.rider_offer(p_order_id, c.rider_id);
          return c.rider_id;
        end if;
      end if;
    end loop;
  end if;

  -- The nearest free rider.
  select rl.rider_id into v_rider
  from public.rider_locations rl
  join public.profiles p on p.id = rl.rider_id
   and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
  where rl.is_online
    and rl.updated_at > now() - interval '10 minutes'
    and extensions.st_dwithin(rl.location, v_store.location, greatest(v_store.assign_radius_m, v_store.service_radius_m))
    and public.rider_serves_store(rl.rider_id, v_store.id)
    and (v_order.channel <> 'ten_min' or (core.rider_work(rl.rider_id)).ten_min)
    and not exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.status = any (public.rider_busy_statuses()) and o.channel <> 'two_day')
    and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order_id and d.rider_id = rl.rider_id)
    and core.rider_two_day_allows(rl.rider_id,
          now() + make_interval(secs => core.travel_s(rl.lat, rl.lng, v_store.lat, v_store.lng) + core.travel_s(v_store.lat, v_store.lng, v_lat, v_lng)),
          v_lat, v_lng)
  order by extensions.st_distance(rl.location, v_store.location),
           (select count(*) from public.orders o where o.rider_id = rl.rider_id and o.delivered_at >= core.ist_day_start())
  limit 1
  -- Two orders assigned at the same moment must not pick the same rider.
  for update of rl skip locked;

  if v_rider is null then
    return null;
  end if;
  update public.orders set rider_id = v_rider where id = p_order_id;
  perform public.append_order_event(p_order_id, v_order.status, 'Rider assigned automatically', null);
  perform core.rider_offer(p_order_id, v_rider);
  return v_rider;
end;
$$;

-- The rider's open offers, with the seconds left (the app's accept timer).
create or replace function public.rider_my_offers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel,
      'offered_at', f.offered_at, 'expires_at', f.expires_at,
      'seconds_left', greatest(0, ceil(extract(epoch from (f.expires_at - now()))))::int,
      'store', s.name, 'store_kind', s.kind,
      'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id and i.quantity > 0),
      'cash_to_collect', public.order_cash_to_collect(o.id)) order by f.expires_at)
    from public.rider_offers f join public.orders o on o.id = f.order_id join public.stores s on s.id = o.store_id
   where f.rider_id = auth.uid() and f.status = 'offered' and o.rider_id = auth.uid()
     and o.status in ('accepted', 'packing', 'ready')), '[]'::jsonb);
end;
$$;

-- The rider accepts an order given to them. Late but still theirs (the job has not run): accepted.
create or replace function public.rider_accept_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id and rider_id = auth.uid() and status = any (public.rider_busy_statuses())) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.rider_offers set status = 'accepted', closed_at = now()
   where order_id = p_order_id and rider_id = auth.uid() and status = 'offered';
  if found then
    perform public.append_order_event(p_order_id, (select status from public.orders where id = p_order_id), 'Rider accepted', auth.uid());
  end if;
end;
$$;

-- Offers not accepted in time go to the next rider, as a decline (never offered to them again).
-- An offer whose order moved on (picked up, given to someone else, cancelled) just closes.
create or replace function public.run_rider_offer_jobs()
returns integer language plpgsql security definer set search_path = public as $$
declare
  f record;
  o public.orders%rowtype;
  v_n integer := 0;
begin
  for f in select * from public.rider_offers where status = 'offered' and expires_at <= now() order by expires_at for update skip locked loop
    select * into o from public.orders where id = f.order_id for update;
    if o.rider_id = f.rider_id and o.status in ('accepted', 'packing', 'ready') then
      update public.rider_offers set status = 'missed', closed_at = now() where id = f.id;
      insert into public.order_rider_declines (order_id, rider_id, reason) values (o.id, f.rider_id, 'Did not accept in time')
      on conflict (order_id, rider_id) do nothing;
      update public.orders set rider_id = null where id = o.id;
      perform public.append_order_event(o.id, o.status, 'Rider did not accept in time', null);
      perform public.auto_assign_rider(o.id);
      v_n := v_n + 1;
    else
      update public.rider_offers set status = case when o.rider_id = f.rider_id then 'accepted' else 'cancelled' end, closed_at = now() where id = f.id;
    end if;
  end loop;
  return v_n;
end;
$$;

-- Anyone else who sets the order's rider (an admin choosing one, a simulation, a decline) closes the
-- open offer: kept by the same rider means accepted, another (or none) means cancelled.
-- auto_assign_rider makes its offer after setting the rider, so its own offer is not touched.
create or replace function public.orders_close_offers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.rider_offers set status = case when rider_id = new.rider_id then 'accepted' else 'cancelled' end, closed_at = now()
   where order_id = new.id and status = 'offered';
  return null;
end;
$$;
revoke execute on function public.orders_close_offers() from public, anon, authenticated, service_role;
create trigger orders_close_offers after update of rider_id on public.orders
  for each row execute function public.orders_close_offers();

-- The database's timetable (0015) with the accept timer's job every minute.
create or replace function public.schedule_background_jobs()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-payments-worker', '*/5 * * * *', 'select public.kick_payments_worker()');
  perform cron.schedule('ration-expire-unpaid', '*/10 * * * *', 'select public.expire_unpaid_orders(30)');
  perform cron.schedule('ration-expire-proposals', '*/5 * * * *', 'select public.expire_proposals()');
  perform cron.schedule('ration-housekeeping', '17 3 * * *', 'select public.purge_housekeeping()');
  perform cron.schedule('ration-rider-offers', '* * * * *', 'select public.run_rider_offer_jobs()');
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-rider-offers', '* * * * *', 'select public.run_rider_offer_jobs()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7. "Today" from midnight India time
-- ---------------------------------------------------------------------------------------------
-- The dashboard (0052): today's figures from midnight India time.
create or replace function public.report_staff_dashboard_core(p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select id from public.stores
     where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)
  )
  select jsonb_build_object(
    'active_orders', (select count(*) from public.orders o where o.status in ('placed','accepted','packing','ready','picked_up','out_for_delivery') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'orders_today', (select count(*) from public.orders o where o.created_at >= core.ist_day_start() and o.status not in ('cancelled','pending_payment') and o.store_id in (select id from s)
                        and public.report_order_passes(o.id, p_exclude, p_only)),
    'revenue_today', (select coalesce(sum(o.total), 0) from public.orders o where o.created_at >= core.ist_day_start() and o.status not in ('cancelled','pending_payment','refunded') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'delivered_today', (select count(*) from public.orders o where o.delivered_at >= core.ist_day_start() and o.store_id in (select id from s)
                           and public.report_order_passes(o.id, p_exclude, p_only)),
    'failed_today', (select count(*) from public.failed_deliveries f where f.failed_at >= core.ist_day_start() and f.store_id in (select id from s)
                        and public.report_order_passes(f.order_id, p_exclude, p_only)),
    'failed_value_today', (select coalesce(sum(f.order_total), 0) from public.failed_deliveries f where f.failed_at >= core.ist_day_start() and f.store_id in (select id from s)
                              and public.report_order_passes(f.order_id, p_exclude, p_only)),
    -- Not about orders: none with p_only.
    'low_stock', case when p_only is null then (select count(*) from public.inventory where quantity - reserved <= 5 and store_id in (select id from s)) end,
    'customers', case when p_only is null and public.is_admin() then (select count(*) from public.profiles where role = 'customer') end
  );
$$;

-- The admin assistant's riders for an order (0055): delivered today from midnight India time.
create or replace function public.ai_admin_rider_options(p_order_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
begin
  select * into o from public.orders where order_number = upper(trim(coalesce(p_order_number, '')));
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.stores where id = o.store_id;
  return jsonb_build_object(
    'order', jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'store_id', s.id, 'store_code', s.code,
                                'has_rider', o.rider_id is not null, 'auto_assign', s.auto_assign_riders),
    'riders', coalesce((
      select jsonb_agg(x order by (x->>'active_orders')::int, (x->>'distance_m')::numeric, (x->>'delivered_today')::int)
        from (select jsonb_build_object(
                       'rider_id', rl.rider_id, 'name', coalesce(nullif(trim(p.full_name), ''), 'Rider ' || right(rl.rider_id::text, 4)),
                       'distance_m', round(extensions.st_distance(rl.location, s.location)),
                       'active_orders', (select count(*) from public.orders x where x.rider_id = rl.rider_id and x.status = any (public.rider_busy_statuses())),
                       'delivered_today', (select count(*) from public.orders x where x.rider_id = rl.rider_id and x.delivered_at >= core.ist_day_start()),
                       'failed_30d', (select count(*) from public.failed_deliveries f where f.rider_id = rl.rider_id and f.failed_at >= now() - interval '30 days'),
                       'declined', exists (select 1 from public.order_rider_declines d where d.order_id = o.id and d.rider_id = rl.rider_id)) as x
                from public.rider_locations rl
                join public.profiles p on p.id = rl.rider_id
                 and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
               where rl.is_online and rl.updated_at > now() - interval '10 minutes'
                 and extensions.st_dwithin(rl.location, s.location, greatest(s.assign_radius_m, s.service_radius_m))
                 and public.rider_serves_store(rl.rider_id, s.id)
               limit 20) y), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Ratings and the full history
-- ---------------------------------------------------------------------------------------------
-- The customer rates a delivered order (their own), within the rating days; again to change it.
create or replace function public.rate_delivery(p_order_id uuid, p_stars integer, p_tags text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_tags text[] := coalesce((select array_agg(distinct t order by t) from unnest(coalesce(p_tags, '{}')) t where t is not null), '{}');
begin
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status <> 'delivered' or o.rider_id is null or o.delivered_at is null then
    raise exception 'NOT_DELIVERED' using errcode = 'P0001';
  end if;
  if o.delivered_at < now() - make_interval(days => (core.rider_rules()).rating_days) then
    raise exception 'RATING_CLOSED' using errcode = 'P0001';
  end if;
  if p_stars is null or p_stars not between 1 and 5 or not (v_tags <@ array['polite', 'on_time', 'careful']::text[]) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.delivery_ratings (order_id, user_id, rider_id, stars, tags) values (o.id, o.user_id, o.rider_id, p_stars, v_tags)
  on conflict (order_id) do update set stars = excluded.stars, tags = excluded.tags, updated_at = now();
  return public.delivery_rating(o.id);
end;
$$;

-- The customer's rating of their order and whether they can still rate it.
create or replace function public.delivery_rating(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'can_rate', o.status = 'delivered' and o.rider_id is not null and o.delivered_at >= now() - make_interval(days => (core.rider_rules()).rating_days),
    'rating', (select jsonb_build_object('stars', r.stars, 'tags', to_jsonb(r.tags), 'at', r.updated_at) from public.delivery_ratings r where r.order_id = o.id));
end;
$$;

-- A rider's deliveries in a period (India dates, at most 93 days): each delivered or failed-at-the-door
-- order with the store, distance and pay from the tab (0060), and totals per day, per week (Monday
-- first) and for the period. With stars only for admins (riders see their average only).
create or replace function core.rider_history(p_rider_id uuid, p_from date, p_to date, p_admin boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_to date := coalesce(p_to, core.ist_today());
  v_from date := coalesce(p_from, coalesce(p_to, core.ist_today()) - 6);
begin
  if v_from > v_to or v_to - v_from > 92 then
    raise exception 'BAD_PERIOD' using errcode = 'P0001';
  end if;
  return (
    with x as (
      select o.id, o.order_number, o.channel, s.name as store, 'delivered' as outcome, o.delivered_at as at, o.tip
        from public.orders o join public.stores s on s.id = o.store_id
       where o.rider_id = p_rider_id and o.status = 'delivered'
         and o.delivered_at >= core.ist_day_start(v_from) and o.delivered_at < core.ist_day_start(v_to + 1)
      union all
      select o.id, o.order_number, o.channel, s.name, 'failed', f.failed_at, 0
        from public.failed_deliveries f join public.orders o on o.id = f.order_id join public.stores s on s.id = o.store_id
       where f.rider_id = p_rider_id and f.failed_at >= core.ist_day_start(v_from) and f.failed_at < core.ist_day_start(v_to + 1)
    ), r as (
      select x.*, (x.at at time zone 'Asia/Kolkata')::date as day,
             coalesce(l.km, 0) as km, coalesce(l.pay, 0) as pay, coalesce(l.tip, x.tip, 0) as tip_paid,
             (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = x.id and i.quantity > 0) as items,
             case when p_admin then (select jsonb_build_object('stars', dr.stars, 'tags', to_jsonb(dr.tags)) from public.delivery_ratings dr where dr.order_id = x.id) end as rating
        from x left join public.rider_tab_lines l on l.order_id = x.id and l.rider_id = p_rider_id and l.status = 'earned'
    )
    select jsonb_build_object(
      'from', v_from, 'to', v_to,
      'rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('order_id', r.id, 'order_number', r.order_number, 'channel', r.channel, 'store', r.store,
                                                          'outcome', r.outcome, 'at', r.at, 'day', r.day, 'km', r.km, 'pay', r.pay, 'tip', r.tip_paid,
                                                          'items', r.items, 'rating', r.rating)) order by r.at desc) from r), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'deliveries', d.n, 'failed', d.failed, 'km', d.km, 'pay', d.pay, 'tips', d.tips) order by d.day desc)
                          from (select r.day, count(*) filter (where r.outcome = 'delivered') as n, count(*) filter (where r.outcome = 'failed') as failed,
                                       sum(r.km) as km, sum(r.pay) as pay, sum(r.tip_paid) as tips from r group by r.day) d), '[]'::jsonb),
      'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'deliveries', w.n, 'failed', w.failed, 'km', w.km, 'pay', w.pay, 'tips', w.tips) order by w.week desc)
                           from (select date_trunc('week', r.day::timestamp)::date as week, count(*) filter (where r.outcome = 'delivered') as n,
                                        count(*) filter (where r.outcome = 'failed') as failed, sum(r.km) as km, sum(r.pay) as pay, sum(r.tip_paid) as tips
                                   from r group by 1) w), '[]'::jsonb),
      'totals', (select jsonb_build_object('deliveries', count(*) filter (where r.outcome = 'delivered'), 'failed', count(*) filter (where r.outcome = 'failed'),
                                           'km', coalesce(sum(r.km), 0), 'pay', coalesce(sum(r.pay), 0), 'tips', coalesce(sum(r.tip_paid), 0)) from r),
      'rating', case when p_admin then (select jsonb_build_object('avg', round(avg(dr.stars), 2), 'count', count(*)) from public.delivery_ratings dr
                                         where dr.rider_id = p_rider_id and dr.created_at >= core.ist_day_start(v_from) and dr.created_at < core.ist_day_start(v_to + 1)) end));
end;
$$;
revoke execute on function core.rider_history(uuid, date, date, boolean) from public;

create or replace function public.rider_history(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.rider_history(auth.uid(), p_from, p_to, false);
end;
$$;

create or replace function public.admin_rider_history(p_rider_id uuid, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  if not exists (select 1 from public.profiles where id = p_rider_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return core.rider_history(p_rider_id, p_from, p_to, true);
end;
$$;

-- Admins: each rider's ratings (average, count, tags) in a period, best first.
create or replace function public.admin_rider_ratings(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_to date := coalesce(p_to, core.ist_today());
  v_from date := coalesce(p_from, coalesce(p_to, core.ist_today()) - 29);
begin
  perform core.require_admin();
  return coalesce((select jsonb_agg(x order by x.avg desc nulls last, x.count desc) from (
    select r.rider_id, coalesce(p.full_name, p.phone) as name, round(avg(r.stars), 2) as avg, count(*) as count,
           count(*) filter (where 'polite' = any (r.tags)) as polite, count(*) filter (where 'on_time' = any (r.tags)) as on_time,
           count(*) filter (where 'careful' = any (r.tags)) as careful, count(*) filter (where r.stars <= 2) as low
      from public.delivery_ratings r join public.profiles p on p.id = r.rider_id
     where r.created_at >= core.ist_day_start(v_from) and r.created_at < core.ist_day_start(v_to + 1)
     group by r.rider_id, p.full_name, p.phone) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Re-trip for a heavy load
-- ---------------------------------------------------------------------------------------------
-- A low estimate of an order's weight in kg: the product's weight, else the weight its unit gives,
-- else nothing (never the fallback weight: the estimate must not overstate).
create or replace function core.order_weight_low_kg(p_order_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(i.quantity * coalesce(p.weight_g / 1000.0, public.unit_weight_kg(i.unit_label), 0)), 2), 0)
    from public.order_items i left join public.products p on p.id = i.product_id
   where i.order_id = p_order_id and i.quantity > 0;
$$;
revoke execute on function core.order_weight_low_kg(uuid) from public;

-- Whether a re-trip can be asked for an order: the low estimate against the rider's vehicle limit
-- plus the margin (a bike when no rider is on it yet).
create or replace function core.retrip_check(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_type text;
  v_limit numeric;
  v_low numeric;
  v_margin integer := (core.rider_rules()).retrip_margin_pct;
  v_threshold numeric;
begin
  select * into o from public.orders where id = p_order_id;
  v_type := case when o.rider_id is null then 'bike' else (core.rider_work(o.rider_id)).vehicle_type end;
  v_limit := core.vehicle_max_kg(v_type);
  v_low := core.order_weight_low_kg(p_order_id);
  v_threshold := round(v_limit * (100 + v_margin) / 100.0, 2);
  return jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'rider_id', o.rider_id, 'vehicle_type', v_type,
    'low_kg', v_low, 'limit_kg', v_limit, 'margin_pct', v_margin, 'threshold_kg', v_threshold, 'heavy', v_low > v_threshold,
    'retrip', (select jsonb_build_object('id', t.id, 'status', t.status, 'requested_at', t.requested_at, 'amount', t.amount, 'decided_at', t.decided_at,
                                         'decision_note', t.decision_note)
                 from public.order_retrips t where t.order_id = o.id order by t.requested_at desc limit 1));
end;
$$;
revoke execute on function core.retrip_check(uuid) from public;

create or replace function public.order_retrip_check(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid := (select store_id from public.orders where id = p_order_id);
begin
  if v_store is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or public.is_location_staff(v_store)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.retrip_check(p_order_id);
end;
$$;

-- The location's staff ask for a re-trip: only for an order with a rider whose load is too heavy
-- (the low estimate above the limit plus the margin), once per order.
create or replace function public.staff_request_retrip(p_order_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v jsonb;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or public.is_location_staff(o.store_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.rider_id is null or o.status in ('pending_payment', 'cancelled', 'refunded', 'placed', 'awaiting_confirmation', 'awaiting_customer') then
    raise exception 'NO_RIDER' using errcode = 'P0001';
  end if;
  v := core.retrip_check(o.id);
  if not (v->>'heavy')::boolean then
    raise exception 'LOAD_NOT_HEAVY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.order_retrips where order_id = o.id and status in ('pending', 'approved')) then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  insert into public.order_retrips (order_id, rider_id, vehicle_type, low_kg, limit_kg, margin_pct, note, requested_by)
  values (o.id, o.rider_id, v->>'vehicle_type', (v->>'low_kg')::numeric, (v->>'limit_kg')::numeric, (v->>'margin_pct')::integer,
          left(nullif(trim(p_note), ''), 300), auth.uid());
  perform public.append_order_event(o.id, o.status, 'Re-trip for a heavy load asked (waits for an admin)', auth.uid());
  return core.retrip_check(o.id);
end;
$$;

-- Admins: re-trips, waiting ones first.
create or replace function public.admin_retrips(p_status text default 'pending', p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return coalesce((select jsonb_agg(x order by x.requested_at desc) from (
    select t.id, t.order_id, o.order_number, o.status as order_status, s.name as store, t.rider_id, coalesce(pr.full_name, pr.phone) as rider,
           t.vehicle_type, t.low_kg, t.limit_kg, t.margin_pct, t.status, t.note, t.requested_at, coalesce(pq.full_name, pq.phone) as requested_by,
           t.decided_at, coalesce(pd.full_name, pd.phone) as decided_by, t.decision_note, t.amount,
           coalesce((select l.pay from public.rider_tab_lines l where l.order_id = t.order_id and l.rider_id = t.rider_id and l.status <> 'void'), 0) as trip_pay
      from public.order_retrips t join public.orders o on o.id = t.order_id join public.stores s on s.id = o.store_id
      left join public.profiles pr on pr.id = t.rider_id left join public.profiles pq on pq.id = t.requested_by
      left join public.profiles pd on pd.id = t.decided_by
     where p_status is null or t.status = p_status
     order by t.requested_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))) x), '[]'::jsonb);
end;
$$;

-- Admin: approve (the rider's tab gets a bonus of the order's first trip pay, under the admin) or
-- reject (with a reason).
create or replace function public.admin_decide_retrip(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t public.order_retrips%rowtype;
  v_pay bigint;
  v_entry uuid;
begin
  perform core.require_admin();
  select * into t from public.order_retrips where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if t.status <> 'pending' then
    raise exception 'ALREADY_DECIDED' using errcode = 'P0001';
  end if;
  if not coalesce(p_approve, false) then
    if nullif(trim(p_note), '') is null then
      raise exception 'REASON_REQUIRED' using errcode = 'P0001';
    end if;
    update public.order_retrips set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = left(trim(p_note), 300) where id = p_id;
  else
    -- The first trip's pay: the order's line on the rider's tab, else the tab rates.
    v_pay := coalesce((select l.pay from public.rider_tab_lines l where l.order_id = t.order_id and l.rider_id = t.rider_id and l.status <> 'void'),
                      core.door_rider_pay(t.order_id));
    if t.rider_id is not null and core.rider_has_tab(t.rider_id) and v_pay > 0 then
      insert into public.rider_tab_entries (rider_id, kind, amount, note, created_by)
      values (t.rider_id, 'bonus', v_pay, left('Re-trip for a heavy load, order ' || (select order_number from public.orders where id = t.order_id), 300), auth.uid())
      returning id into v_entry;
    else
      v_pay := 0;
    end if;
    update public.order_retrips set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = left(nullif(trim(p_note), ''), 300),
                                    amount = v_pay, tab_entry_id = v_entry
     where id = p_id;
  end if;
  perform public.append_order_event(t.order_id, (select status from public.orders where id = t.order_id),
    case when p_approve then 'Re-trip for a heavy load approved' else 'Re-trip for a heavy load rejected' end, auth.uid());
  return core.retrip_check(t.order_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Grants: nothing here runs without a login (0062)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.admin_rider_rules(), public.admin_set_rider_rules(jsonb), public.admin_door_mock_flags(boolean, integer),
  public.admin_check_door_mock(uuid, boolean, text), public.rider_accept_notice(text), public.rider_report_problem(uuid, text, text),
  public.rider_pool(), public.rider_my_offers(), public.rider_accept_order(uuid), public.rate_delivery(uuid, integer, text[]),
  public.delivery_rating(uuid), public.rider_history(date, date), public.admin_rider_history(uuid, date, date),
  public.admin_rider_ratings(date, date), public.order_retrip_check(uuid), public.staff_request_retrip(uuid, text),
  public.admin_retrips(text, integer), public.admin_decide_retrip(uuid, boolean, text)
  from public, anon, service_role;
grant execute on function public.admin_rider_rules(), public.admin_set_rider_rules(jsonb), public.admin_door_mock_flags(boolean, integer),
  public.admin_check_door_mock(uuid, boolean, text), public.rider_accept_notice(text), public.rider_report_problem(uuid, text, text),
  public.rider_pool(), public.rider_my_offers(), public.rider_accept_order(uuid), public.rate_delivery(uuid, integer, text[]),
  public.delivery_rating(uuid), public.rider_history(date, date), public.admin_rider_history(uuid, date, date),
  public.admin_rider_ratings(date, date), public.order_retrip_check(uuid), public.staff_request_retrip(uuid, text),
  public.admin_retrips(text, integer), public.admin_decide_retrip(uuid, boolean, text)
  to authenticated;
-- The job runs as the database owner (pg_cron); nobody calls it from outside.
revoke execute on function public.run_rider_offer_jobs() from public, anon, authenticated, service_role;
