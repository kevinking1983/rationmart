-- 0185: build "leftovers" (pause of 6 Dec 2026; docs/TODO.md "Unfinished parts of approved points, and the referral
-- text"). The small parts the 4 Dec 2026 builds left of approved points. Fixed rules the owner controls; nothing here
-- is AI.
--
-- 1. Heavy items (point 82, heavy build 0150):
--    a. The floor and the lift on "Ask them for their location": the receiver gives them with the point
--       (location_requests.floor, .lift); the requester's checkout copies them onto the address.
--    b. The rider pool uses the heavy rule: a heavy order (above Delivery rules' heavy weight) shows its weight in
--       the pool, and a rider on a bike cannot take it from the pool while a rider with an auto or a van is free
--       nearby (as auto-assignment, 0150); when none is, the bike rider may take it and the order gets the same
--       note for the Console ("check the rider can carry it").
--    c. The re-trip check uses the heavy rule: the same weight (core.order_load), and for a rider on a bike (or no
--       rider yet) the limit is the bike's limit or the heavy weight, whichever is lower; the margin stays.
-- 2. B2B ordering (point 15, 0151):
--    a. The server shows the wholesale shops only to a business with a type (the apps already asked for it):
--       public.b2b_access() needs business_profiles.business_type as well as a GSTIN that passes.
--    b. A prepaid standing order's online checkout is closed at the delivery-day switch to pay at the door: the
--       switch (core.standing_to_door, 0157) already marks the open payment failed; now it also queues the
--       gateway's checkout to be closed there (standing_checkouts_to_close), which the payments worker does
--       within 5 minutes (a payment that still slips through goes back, as confirm_payment does today).
-- 3. Business Home (0154): Account > Notifications gets a "Business messages" switch: the Business reminders (the
--    b2b_ topics) on or off, a business's own choice (notification_prefs.business_messages; null follows Offers as
--    before, so nobody's messages change until they choose). The standing order's evening message and order
--    updates always come.
-- 4. Speed (points 21, 22): a price or stock change saved while a store's Home package is being built reaches Home:
--    a change always marks the package (even one already marked), and a build holds the package's row while it
--    reads, so a change during the build marks it again once the build is saved (and a build that finds the row
--    held by a change being saved leaves it for the next minute). The late catalogue-purge alert is one of the
--    Console's alerts (kind catalog_purge, Dashboard > Alerts) instead of its own banner: opened and closed by the
--    minute job.
-- 5. First monthly list (0149): the three spice lines are named Tamarind, Chilli powder and Turmeric (a "Left out"
--    line names the spice).
--
-- New: tables standing_checkouts_to_close; functions core.bigger_rider_free, public.standing_checkouts_to_close,
-- public.standing_checkout_closed, public.notification_business_set, core.catalog_purge_alert_sync.
-- Altered: location_requests (floor, lift), notification_prefs (business_messages), console_alerts (kind check:
-- + catalog_purge; close reason check: + purge_caught_up; index console_alerts_open_catalog_purge), ration_staples
-- (labels of the three spice lines).
-- Replaced (latest definitions in brackets): public.rider_pool (0145), public.rider_claim_order (0145),
-- core.retrip_check (0085), public.b2b_access (0099), core.standing_to_door (0157), public.notification_prefs_get
-- (0133), core.notify_b2b_audience (0154), core.home_mark_all (0148), core.home_mark_stores (0148),
-- core.home_store_build (0148), public.run_catalog_purge (0152), public.answer_location_request (0127; dropped and
-- made again with p_floor and p_lift), public.my_location_request (0127), public.location_request_by_token (0127).

-- ---------------------------------------------------------------------------------------------
-- 1a. The floor and the lift on "Ask them for their location"
-- ---------------------------------------------------------------------------------------------
alter table public.location_requests
  add column floor smallint check (floor between 0 and 30),
  add column lift boolean,
  add constraint location_requests_floor_lift check (coalesce(floor, 0) = 0 or lift is not null);
comment on column public.location_requests.floor is 'leftovers (0185): the receiver''s floor (0 ground, 1 to 30); null from apps before 0185.';
comment on column public.location_requests.lift is 'leftovers (0185): whether the building has a lift (only above the ground floor).';

-- As 0127, with the receiver's floor and lift.
create or replace function public.my_location_request(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token_hash = core.token_hash(p_token) and user_id = auth.uid();
  if not found then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_status := core.location_request_status(r);
  return jsonb_build_object('id', r.id, 'token', btrim(p_token), 'receiver_name', r.receiver_name, 'status', v_status,
                            'created_at', r.created_at, 'expires_at', r.expires_at)
         || case when v_status = 'answered' then
              jsonb_build_object('answered_at', r.answered_at, 'lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark,
                                 'area', r.area, 'city', r.city, 'state', r.state, 'pincode', r.pincode,
                                 'phone', case when r.share_phone then r.phone end,
                                 -- leftovers (0185)
                                 'floor', r.floor, 'lift', r.lift)
            else '{}'::jsonb end;
end;
$$;

-- As 0127, with the receiver's own floor and lift shown again to them.
create or replace function public.location_request_by_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token_hash = core.token_hash(p_token);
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
    'answered_by_other', r.answered_by is not null and r.answered_by <> auth.uid())
    || case when r.answered_by = auth.uid() then
         jsonb_build_object('lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark, 'share_phone', r.share_phone,
                            'floor', r.floor, 'lift', r.lift)
       else '{}'::jsonb end;
end;
$$;

-- As 0127, with the floor (0 to 30) and, above the ground floor, the lift. Both optional for apps before 0185 (the
-- requester's checkout then asks); a floor above the ground needs the lift answered.
drop function public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text);
create function public.answer_location_request(p_token text, p_lat double precision, p_lng double precision,
                                               p_line1 text, p_landmark text, p_share_phone boolean,
                                               p_area text default null, p_city text default null,
                                               p_state text default null, p_pincode text default null,
                                               p_floor integer default null, p_lift boolean default null)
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
  select * into r from public.location_requests where token_hash = core.token_hash(p_token) for update;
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
     or (v_pincode is not null and v_pincode !~ '^[1-9][0-9]{5}$')
     -- leftovers (0185)
     or (p_floor is not null and p_floor not between 0 and 30) or (coalesce(p_floor, 0) > 0 and p_lift is null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.location_requests
     set answered_by = auth.uid(), answered_at = now(), lat = p_lat, lng = p_lng, line1 = v_line1, landmark = v_landmark,
         area = v_area, city = v_city, state = v_state, pincode = v_pincode,
         share_phone = coalesce(p_share_phone, false),
         phone = case when coalesce(p_share_phone, false) then (select p.phone from public.profiles p where p.id = auth.uid()) end,
         floor = p_floor, lift = case when coalesce(p_floor, 0) > 0 then p_lift end
   where id = r.id;
  return public.location_request_by_token(p_token);
end;
$$;
revoke execute on function public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text, integer, boolean) from public, anon;
grant execute on function public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text, integer, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 1b. The rider pool uses the heavy rule
-- ---------------------------------------------------------------------------------------------
-- Whether a rider with an auto or a van is free near the order's store (core.free_rider_near's choice, 0150),
-- without locking anyone: the pool's claim only asks.
create or replace function core.bigger_rider_free(p_order public.orders, p_store public.stores)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.rider_locations rl
      join public.profiles p on p.id = rl.rider_id
       and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
     where rl.is_online
       and rl.updated_at > now() - interval '10 minutes'
       and extensions.st_dwithin(rl.location, p_store.location, greatest(p_store.assign_radius_m, p_store.service_radius_m))
       and public.rider_serves_store(rl.rider_id, p_store.id)
       and (p_order.channel <> 'ten_min' or (core.rider_work(rl.rider_id)).ten_min)
       and (core.rider_work(rl.rider_id)).vehicle_type in ('auto', 'van')
       and not exists (select 1 from public.orders o where o.rider_id = rl.rider_id and o.status = any (public.rider_busy_statuses()) and o.channel <> 'two_day')
       and not exists (select 1 from public.order_rider_declines d where d.order_id = p_order.id and d.rider_id = rl.rider_id));
$$;
revoke execute on function core.bigger_rider_free(public.orders, public.stores) from public, anon, authenticated;

-- As 0145, with (leftovers, 0185) each order's weight and the heavy rule: kg, about, heavy; and the rider's vehicle.
create or replace function public.rider_pool()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_rules public.rider_rules%rowtype := core.rider_rules();
  l public.rider_locations%rowtype;
  v_fresh boolean;
  v_shop boolean := core.rider_is_shop_rider(auth.uid());
  v_heavy_kg numeric := (select r.heavy_order_kg from public.delivery_rules r where r.id);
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
         and o.channel <> 'morning'
    ), near as (
      select p.*, ld.kg as load_kg, ld.about as load_about
        from pool p cross join lateral core.order_load(p.id) ld
       where v_shop or (p.rider_m is not null and p.rider_m <= v_rules.pool_radius_m)
    )
    select jsonb_build_object(
      'radius_m', v_rules.pool_radius_m,
      'online', coalesce(l.is_online, false),
      'has_position', v_fresh,
      'shop_rider', v_shop,
      -- leftovers (0185): the rider's vehicle and the heavy weight (Delivery rules).
      'vehicle_type', (core.rider_work(auth.uid())).vehicle_type,
      'heavy_kg', v_heavy_kg,
      'farther', (select count(*) from pool) - (select count(*) from near),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'id', n.id, 'order_number', n.order_number, 'status', n.status, 'channel', n.channel, 'payment_method', n.payment_method,
          'total', n.total, 'tip', n.tip, 'cash_to_collect', public.order_cash_to_collect(n.id),
          'promised_at', n.promised_at, 'slot_start', n.slot_start, 'slot_end', n.slot_end, 'created_at', n.created_at,
          'store', jsonb_build_object('id', n.store_id, 'name', n.store_name, 'kind', n.store_kind, 'lat', n.store_lat, 'lng', n.store_lng),
          'store_m', n.rider_m,
          'drop_m', core.door_distance_m(n.store_lat, n.store_lng, n.drop_lat, n.drop_lng),
          'pincode', n.address_snapshot->>'pincode',
          'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = n.id and i.quantity > 0),
          'kg', n.load_kg, 'about', n.load_about, 'heavy', n.load_kg > v_heavy_kg)
        order by n.rider_m nulls last, n.created_at) from near n), '[]'::jsonb)));
end;
$$;

-- As 0145, with (leftovers, 0185) the heavy rule: a rider on a bike cannot take a heavy order from the pool while a
-- rider with an auto or a van is free nearby (HEAVY_ORDER_FOR_BIGGER); with none, they may, and the order gets the
-- Console's note as auto-assignment leaves it (0150).
create or replace function public.rider_claim_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  l public.rider_locations%rowtype;
  v_load record;
  v_heavy_kg numeric := (select r.heavy_order_kg from public.delivery_rules r where r.id);
  v_bike boolean;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.channel = 'morning' or not public.rider_serves_store(auth.uid(), v_order.store_id) then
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
  -- leftovers (0185): the heavy rule (Delivery rules), as auto-assignment.
  v_load := core.order_load(p_order_id);
  v_bike := (core.rider_work(auth.uid())).vehicle_type not in ('auto', 'van');
  if v_load.kg > v_heavy_kg and v_bike and core.bigger_rider_free(v_order, v_store) then
    raise exception 'HEAVY_ORDER_FOR_BIGGER' using errcode = 'P0001';
  end if;
  update public.orders set rider_id = auth.uid() where id = p_order_id and rider_id is null and status = 'ready';
  if not found then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, 'ready', 'Rider accepted', auth.uid());
  if v_load.kg > v_heavy_kg and v_bike
     and not exists (select 1 from public.order_notes n where n.order_id = p_order_id and n.author_id is null and n.body like 'Heavy order%') then
    insert into public.order_notes (order_id, author_id, body, show_to_rider)
    values (p_order_id, null,
            format('Heavy order (%s): taken from the pool by a rider on a bike, as no rider with an auto or a van was free nearby. Check the rider can carry it (Delivery rules: heavy above %s kg).',
                   case when v_load.about then 'about ' else '' end || round(v_load.kg)::text || ' kg',
                   trim(to_char(v_heavy_kg, 'FM9999990.0'))),
            false);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1c. The re-trip check uses the heavy rule
-- ---------------------------------------------------------------------------------------------
-- As 0085, with (leftovers, 0185): the heavy rule's weight (core.order_load, the same as the delivery partner's line
-- and auto-assignment), and for a bike (or no rider yet) the limit is the bike's limit or the heavy weight, whichever
-- is lower: an order the heavy rule calls heavy for a bike is judged against that weight. The margin stays.
create or replace function core.retrip_check(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_type text;
  v_limit numeric;
  v_load record;
  v_low numeric;
  v_margin integer := (core.rider_rules()).retrip_margin_pct;
  v_heavy_kg numeric := (select r.heavy_order_kg from public.delivery_rules r where r.id);
  v_threshold numeric;
begin
  select * into o from public.orders where id = p_order_id;
  v_type := case when o.rider_id is null then 'bike' else (core.rider_work(o.rider_id)).vehicle_type end;
  v_limit := core.vehicle_max_kg(v_type);
  if v_type not in ('auto', 'van') then
    v_limit := least(v_limit, v_heavy_kg);
  end if;
  v_load := core.order_load(p_order_id);
  v_low := v_load.kg;
  v_threshold := round(v_limit * (100 + v_margin) / 100.0, 2);
  return jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'rider_id', o.rider_id, 'vehicle_type', v_type,
    'low_kg', v_low, 'limit_kg', v_limit, 'margin_pct', v_margin, 'threshold_kg', v_threshold, 'heavy', v_low > v_threshold,
    -- leftovers (0185): the heavy rule's answer, shown beside the re-trip.
    'about', v_load.about, 'heavy_kg', v_heavy_kg, 'heavy_order', v_low > v_heavy_kg,
    'retrip', (select jsonb_build_object('id', t.id, 'status', t.status, 'requested_at', t.requested_at, 'amount', t.amount, 'decided_at', t.decided_at,
                                         'decision_note', t.decision_note)
                 from public.order_retrips t where t.order_id = o.id order by t.requested_at desc limit 1));
end;
$$;
revoke execute on function core.retrip_check(uuid) from public;

-- ---------------------------------------------------------------------------------------------
-- 2a. Wholesale shops only for a business with a type
-- ---------------------------------------------------------------------------------------------
-- As 0099, with (leftovers, 0185) the type of business (0151) required as well: the apps ask for it before the shops,
-- and now the server agrees. A business saved before 0151 fills in its type once (the form opens by itself).
create or replace function public.b2b_access()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role()::text not in ('customer', 'partner'), true)
      or (auth.uid() is not null
          and exists (select 1 from public.business_profiles b
                       where b.user_id = auth.uid() and public.gstin_valid(b.gstin) and b.business_type is not null));
$$;
comment on function public.b2b_access() is 'Whether the caller may see B2B shops, their items and prices: a login with a GSTIN that passes and a type of business (0185), or RATION''s people. 0099.';

-- ---------------------------------------------------------------------------------------------
-- 2b. A prepaid standing order's online checkout closed at the delivery-day switch
-- ---------------------------------------------------------------------------------------------
-- The gateway checkouts to close: one row per payment the switch closed. No foreign keys (a voided order's rows go;
-- the worker then finds nothing to close and marks it done).
create table public.standing_checkouts_to_close (
  payment_id uuid primary key,
  order_id uuid not null,
  provider text not null,
  provider_order_id text,
  queued_at timestamptz not null default now(),
  closed_at timestamptz,
  -- closed: the gateway closed it; paid: it was paid before it closed (confirm_payment handled it); gone: nothing to
  -- close (no gateway order yet, or Razorpay, whose orders cannot be closed: a late payment there goes back).
  outcome text check (outcome in ('closed', 'paid', 'gone')),
  tries integer not null default 0,
  last_error text
);
create index standing_checkouts_open on public.standing_checkouts_to_close (queued_at) where closed_at is null;
alter table public.standing_checkouts_to_close enable row level security;  -- no policies: the functions below
revoke all on table public.standing_checkouts_to_close from public, anon, authenticated;
grant select on table public.standing_checkouts_to_close to service_role;
comment on table public.standing_checkouts_to_close is 'leftovers (0185): online checkouts of prepaid standing orders closed at the delivery-day switch (core.standing_to_door), closed at the gateway by the payments worker.';

-- As 0157, with (leftovers, 0185) the gateway's checkout queued to be closed there too.
create or replace function core.standing_to_door(p_order_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_due bigint;
begin
  with closed as (
    update public.payments set status = 'failed'
     where order_id = p_order_id and public.is_gateway(provider) and status = 'created'
    returning id, order_id, provider, provider_order_id
  )
  insert into public.standing_checkouts_to_close (payment_id, order_id, provider, provider_order_id)
  select id, order_id, provider, provider_order_id from closed
  on conflict (payment_id) do nothing;
  v_due := public.order_amount_due(p_order_id);
  update public.orders set payment_method = 'cod', status = 'placed', respond_by = null where id = p_order_id;
  if v_due > 0 and not exists (select 1 from public.payments where order_id = p_order_id and provider = 'cod' and status = 'created') then
    insert into public.payments (order_id, provider, method, amount, status) values (p_order_id, 'cod', 'cod', v_due, 'created');
  end if;
  perform public.append_order_event(p_order_id, 'placed', p_note, null);
end;
$$;

-- The payments worker: checkouts still to close (oldest first; each tried at most every 5 minutes, for a day).
create or replace function public.standing_checkouts_to_close(p_limit integer default 20)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('payment_id', c.payment_id, 'order_id', c.order_id, 'provider', c.provider,
                                               'provider_order_id', c.provider_order_id, 'tries', c.tries) order by c.queued_at), '[]'::jsonb)
    from (select * from public.standing_checkouts_to_close
           where closed_at is null and queued_at > now() - interval '1 day'
           order by queued_at limit greatest(1, least(coalesce(p_limit, 20), 100))) c;
$$;

-- The worker's answer for one checkout: closed, paid, gone, or an error (tried again on the next run).
create or replace function public.standing_checkout_closed(p_payment_id uuid, p_outcome text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_outcome is not null and p_outcome not in ('closed', 'paid', 'gone') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.standing_checkouts_to_close
     set closed_at = case when p_outcome is not null then now() end, outcome = p_outcome,
         tries = tries + 1, last_error = case when p_outcome is null then left(coalesce(p_error, 'failed'), 300) end
   where payment_id = p_payment_id and closed_at is null;
end;
$$;
revoke execute on function public.standing_checkouts_to_close(integer), public.standing_checkout_closed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.standing_checkouts_to_close(integer), public.standing_checkout_closed(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Account > Notifications: Business messages
-- ---------------------------------------------------------------------------------------------
alter table public.notification_prefs add column business_messages boolean;
comment on column public.notification_prefs.business_messages is 'leftovers (0185): the Business reminders (b2b_ topics) on or off; null follows Offers as before 0185. The standing order''s evening message and order updates always come.';

-- As 0133, with (leftovers, 0185) business_messages: whether Business reminders may reach this customer (their own
-- choice, else as Offers decides it today).
create or replace function public.notification_prefs_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  n public.notification_prefs%rowtype;
  v_skip boolean := coalesce((select s.skip_offers_off from public.notify_settings s where s.id), false);
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into n from public.notification_prefs where user_id = auth.uid();
  return jsonb_build_object('order_updates', coalesce(n.order_updates, true), 'offers', coalesce(n.offers, 'off'), 'updated_at', n.updated_at,
                            'business_messages', coalesce(n.business_messages, not v_skip or coalesce(n.offers, 'off') <> 'off'));
end;
$$;

-- The customer's own choice for Business reminders.
create or replace function public.notification_business_set(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.notification_prefs (user_id, business_messages) values (auth.uid(), p_on)
  on conflict (user_id) do update set business_messages = p_on, updated_at = now();
  return public.notification_prefs_get();
end;
$$;
revoke execute on function public.notification_business_set(boolean) from public, anon;
grant execute on function public.notification_business_set(boolean) to authenticated, service_role;

-- As 0154, with (leftovers, 0185) the business's own choice: Business messages Off leaves it out always; On counts
-- as Offers being on for the "leave out customers who set Offers to Off" rule; no choice: as before.
create or replace function core.notify_b2b_audience()
returns table (user_id uuid, store_id uuid) language sql stable security definer set search_path = public as $$
  select pr.id, (select o.store_id from public.orders o
                  where o.user_id = pr.id and o.channel = 'b2b' and o.status not in ('pending_payment', 'cancelled')
                  order by o.created_at desc limit 1)
    from public.profiles pr
    join public.business_profiles bz on bz.user_id = pr.id and public.gstin_valid(bz.gstin)
    left join public.notification_prefs np on np.user_id = pr.id
   where pr.role = 'customer' and exists (select 1 from public.push_tokens t where t.user_id = pr.id)
     and exists (select 1 from public.orders o where o.user_id = pr.id and o.channel = 'b2b' and o.status not in ('pending_payment', 'cancelled'))
     and coalesce(np.business_messages, true)
     and (not (select s.skip_offers_off from public.notify_settings s where s.id)
          or coalesce(np.business_messages, coalesce(np.offers, 'off') <> 'off'));
$$;

-- ---------------------------------------------------------------------------------------------
-- 4a. A price change during a Home package build reaches Home
-- ---------------------------------------------------------------------------------------------
-- As 0148, except that a change always marks (keeping the first mark's time): a change saved while a package is
-- being built waits for the build's row and then marks it again, so the build's "clean" never hides it.
create or replace function core.home_mark_all()
returns void language sql security definer set search_path = public as $$
  update public.home_store_packages set dirty_at = coalesce(dirty_at, now());
$$;

create or replace function core.home_mark_stores(p_stores uuid[])
returns void language sql security definer set search_path = public as $$
  update public.home_store_packages set dirty_at = coalesce(dirty_at, now())
   where source in (select distinct x::text from unnest(coalesce(p_stores, '{}')) x);
$$;

-- As 0148, holding the package's row from before the build reads anything (leftovers, 0185): a change committed
-- before is in the build; one saved during it marks the package again once the build is saved. A row held by a
-- change being saved right now is left for the next minute (that change marks it), so nobody waits here.
create or replace function core.home_store_build(p_source text)
returns public.home_store_packages language plpgsql security definer set search_path = public as $$
declare
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_claims text := current_setting('request.jwt.claims', true);
  v_start timestamptz := clock_timestamp();
  v_body jsonb;
  v_row public.home_store_packages;
begin
  if exists (select 1 from public.home_store_packages where source = p_source) then
    perform 1 from public.home_store_packages where source = p_source for update skip locked;
    if not found then
      return null;
    end if;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  begin
    v_body := core.home_store_body(p_source);
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if v_body is null then
    return null;
  end if;
  insert into public.home_store_packages as h (source, body, version, built_at, dirty_at, build_ms)
  values (p_source, v_body, left(md5(v_body::text), 16), now(), null, (extract(epoch from clock_timestamp() - v_start) * 1000)::integer)
  on conflict (source) do update set body = excluded.body, version = excluded.version, built_at = excluded.built_at,
                                     dirty_at = null, build_ms = excluded.build_ms
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function core.home_store_build(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4b. The late catalogue purge as one of the Console's alerts
-- ---------------------------------------------------------------------------------------------
-- leftovers (0185): + catalog_purge and its close reason purge_caught_up. Keeps every kind and reason up to 0181 (other
-- builds of this pause may add theirs: reconciled at merge).
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues', 'cash', 'transfer_gap',
                  'speed_signal', 'catalog_purge'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done', 'cash_settled', 'gap_settled', 'signal_back', 'purge_caught_up'));
create unique index console_alerts_open_catalog_purge on public.console_alerts (kind) where kind = 'catalog_purge' and closed_at is null;

-- Opens the alert (or brings its figures up to date) while purges are late; closes it once none is. Quiet: no ring
-- (console_alerts_to_ring lists its own kinds); admins only (console_alerts_open shows other kinds to admins only).
create or replace function core.catalog_purge_alert_sync()
returns void language plpgsql security definer set search_path = public as $$
declare
  a jsonb := core.catalog_purge_alert_json();
  v_details jsonb;
begin
  if (a->>'alert')::boolean then
    v_details := jsonb_build_object('late', a->'late', 'minutes', a->'minutes', 'oldest_at', a->'oldest_at', 'last_error', a->'last_error');
    update public.console_alerts set details = v_details, updated_at = now()
     where kind = 'catalog_purge' and closed_at is null and details is distinct from v_details;
    if not exists (select 1 from public.console_alerts where kind = 'catalog_purge' and closed_at is null) then
      insert into public.console_alerts (kind, details) values ('catalog_purge', v_details) on conflict do nothing;
    end if;
  else
    update public.console_alerts set closed_at = now(), close_reason = 'purge_caught_up', updated_at = now()
     where kind = 'catalog_purge' and closed_at is null;
  end if;
end;
$$;
revoke execute on function core.catalog_purge_alert_sync() from public, anon, authenticated;

-- As 0152, with (leftovers, 0185) the Console's alert kept in step every minute.
create or replace function public.run_catalog_purge()
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.catalog_purges where status in ('waiting', 'settling') and next_try_at <= now()) then
    perform core.kick_catalog_purge();
  end if;
  perform core.catalog_purge_alert_sync();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The first monthly list's three spice lines, named
-- ---------------------------------------------------------------------------------------------
update public.ration_staples set label = 'Tamarind' where label = 'Spices' and name_like = 'tamarind';
update public.ration_staples set label = 'Chilli powder' where label = 'Spices' and name_like = 'chilli';
update public.ration_staples set label = 'Turmeric' where label = 'Spices' and name_like = 'turmeric';
