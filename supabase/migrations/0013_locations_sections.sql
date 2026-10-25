-- Locations, sections, invite-only access, 2-day delivery slots and the stock register.
--
-- One app, three sections:
--   ten_min   10-minute delivery from RATION dark stores (nearest store, automatic)
--   two_day   delivery in a chosen slot from RATION godowns (nearest godown, automatic), own vans
--   b2b       marketplace of third-party retailers selling to businesses (ordering comes next)
--
-- Every location in public.stores now has a kind: dark_store, godown or retailer. Each section
-- can be switched off (customers see "coming soon" and can join the waitlist) and made
-- invite-only (only approved phone numbers can order). Every change to stock is written to
-- public.stock_movements, so listings follow each location's register of intake and outtake.

-- ---------------------------------------------------------------------------
-- Location kinds and channels
-- ---------------------------------------------------------------------------
alter table public.stores
  add column kind text not null default 'dark_store' check (kind in ('dark_store', 'godown', 'retailer')),
  add column slot_lead_days integer not null default 1 check (slot_lead_days between 0 and 7),
  add column slot_days integer not null default 3 check (slot_days between 1 and 14);

create or replace function public.channel_of(p_kind text)
returns text language sql immutable as $$
  select case p_kind when 'dark_store' then 'ten_min' when 'godown' then 'two_day' when 'retailer' then 'b2b' end;
$$;

-- Riders are assigned automatically only for 10-minute orders; godown vans are dispatched on routes.
create or replace function public.stores_kind_defaults()
returns trigger language plpgsql as $$
begin
  if new.kind <> 'dark_store' then
    new.auto_assign_riders := false;
  end if;
  return new;
end;
$$;
create trigger stores_kind_defaults before insert or update of kind, auto_assign_riders on public.stores
  for each row execute function public.stores_kind_defaults();

alter table public.orders add column channel text check (channel in ('ten_min', 'two_day', 'b2b'));
update public.orders o set channel = public.channel_of(s.kind) from public.stores s where s.id = o.store_id;
alter table public.orders alter column channel set not null;
alter table public.orders add column slot_start timestamptz, add column slot_end timestamptz;
create index orders_slot_idx on public.orders (store_id, slot_start) where slot_start is not null;

-- orders_stamp_entity (0012) also stamps the channel now.
create or replace function public.orders_stamp_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select s.brand_id, b.legal_entity_id, public.channel_of(s.kind) into new.brand_id, new.legal_entity_id, new.channel
    from public.stores s join core.brands b on b.id = s.brand_id
   where s.id = new.store_id;
  if new.order_number is null then
    new.order_number := core.next_document_number(new.brand_id, 'order', coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;

-- Does a location deliver to this point?
create or replace function public.location_serves(p_store public.stores, p_lat double precision, p_lng double precision)
returns boolean language sql stable as $$
  select p_store.is_open and (
    (p_store.service_area is not null and extensions.st_covers(p_store.service_area, extensions.st_point(p_lng, p_lat)::extensions.geography))
    or (p_store.service_area is null and extensions.st_dwithin(p_store.location, extensions.st_point(p_lng, p_lat)::extensions.geography, p_store.service_radius_m))
  );
$$;

-- The nearest open location of a kind that delivers to a point.
create or replace function public.find_serving_location(p_kind text, p_lat double precision, p_lng double precision)
returns public.stores
language sql
stable
as $$
  select s.* from public.stores s
   where s.kind = p_kind and public.location_serves(s, p_lat, p_lng)
   order by extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;

-- 10-minute serviceability (unchanged contract): dark stores only.
create or replace function public.find_serving_store(lat double precision, lng double precision)
returns public.stores
language sql
stable
as $$
  select * from public.find_serving_location('dark_store', find_serving_store.lat, find_serving_store.lng);
$$;

-- The location serving each B2C section at a point: the nearest dark store and the nearest
-- godown. Safe to return to clients (no geography columns).
create or replace function public.serving_locations(p_lat double precision, p_lng double precision)
returns table (
  channel text, id uuid, name text, code text, kind text, is_open boolean, promised_minutes integer,
  min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint,
  opens_at time, closes_at time, distance_m double precision
)
language sql stable
as $$
  select public.channel_of(s.kind), s.id, s.name, s.code, s.kind, s.is_open, s.promised_minutes,
         s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.opens_at, s.closes_at,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from unnest(array['dark_store', 'godown']) k
    cross join lateral public.find_serving_location(k, p_lat, p_lng) s
   where s.id is not null;
$$;

-- ---------------------------------------------------------------------------
-- Sections: on/off switches and invite-only access
-- ---------------------------------------------------------------------------
create table public.sections (
  channel text primary key check (channel in ('ten_min', 'two_day', 'b2b')),
  name text not null,
  tagline text,
  is_enabled boolean not null default false,
  invite_only boolean not null default true,
  closed_message text,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);
create trigger sections_set_updated_at before update on public.sections for each row execute function public.set_updated_at();
alter table public.sections enable row level security;
create policy "sections public read" on public.sections for select using (true);
create policy "sections admin write" on public.sections for all using (public.is_admin()) with check (public.is_admin());

-- Production starts invite-only for the soft launch; B2B opens when its ordering flow ships.
insert into public.sections (channel, name, tagline, is_enabled, invite_only, closed_message, sort_order) values
  ('ten_min', '10 min', 'Groceries in 10 minutes', true, true, 'RATION 10-minute delivery is coming to your area soon.', 1),
  ('two_day', '2 day', 'Bigger shops, delivered in your slot', true, true, 'RATION 2-day delivery is coming to your area soon.', 2),
  ('b2b', 'B2B', 'Wholesale for shops and businesses', false, true, 'RATION B2B is opening soon.', 3);

-- Approved phone numbers. channels null = every section.
create table public.invites (
  phone text primary key check (phone ~ '^91[6-9][0-9]{9}$'),
  channels text[] check (channels is null or channels <@ array['ten_min', 'two_day', 'b2b']),
  note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.invites enable row level security;
create policy "invites admin" on public.invites for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.section_access(p_user_id uuid, p_channel text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case
      when (select role from public.profiles where id = p_user_id) in ('store_staff', 'admin') then true
      when not s.is_enabled then false
      when not s.invite_only then true
      else exists (
        select 1 from public.invites i join public.profiles p on p.phone = i.phone
         where p.id = p_user_id and (i.channels is null or p_channel = any (i.channels)))
    end
    from public.sections s where s.channel = p_channel), false);
$$;

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  channel text not null check (channel in ('ten_min', 'two_day', 'b2b')),
  lat double precision,
  lng double precision,
  pincode text,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (user_id, channel)
);
alter table public.waitlist enable row level security;
create policy "waitlist self read" on public.waitlist for select using (user_id = auth.uid() or public.is_staff());
create policy "waitlist admin write" on public.waitlist for update using (public.is_admin()) with check (public.is_admin());

create or replace function public.join_waitlist(p_channel text, p_lat double precision default null, p_lng double precision default null, p_pincode text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_channel not in ('ten_min', 'two_day', 'b2b') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.waitlist (user_id, channel, lat, lng, pincode)
  values (auth.uid(), p_channel, p_lat, p_lng, nullif(trim(p_pincode), ''))
  on conflict (user_id, channel) do update set lat = excluded.lat, lng = excluded.lng, pincode = coalesce(excluded.pincode, waitlist.pincode);
end;
$$;

-- What the apps show for each section, for the signed-in user (or a visitor).
create or replace function public.section_status()
returns table (channel text, name text, tagline text, is_enabled boolean, invite_only boolean, has_access boolean, on_waitlist boolean, closed_message text)
language sql
stable
security definer
set search_path = public
as $$
  select s.channel, s.name, s.tagline, s.is_enabled, s.invite_only,
         case when auth.uid() is null then s.is_enabled and not s.invite_only else public.section_access(auth.uid(), s.channel) end,
         exists (select 1 from public.waitlist w where w.user_id = auth.uid() and w.channel = s.channel),
         s.closed_message
    from public.sections s
   order by s.sort_order;
$$;

-- ---------------------------------------------------------------------------
-- 2-day delivery slots
-- ---------------------------------------------------------------------------
create table public.delivery_slot_windows (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  start_time time not null,
  end_time time not null,
  capacity integer not null default 20 check (capacity > 0),
  is_active boolean not null default true,
  check (end_time > start_time),
  unique (store_id, start_time)
);
alter table public.delivery_slot_windows enable row level security;
create policy "slot windows public read" on public.delivery_slot_windows for select using (true);
create policy "slot windows admin write" on public.delivery_slot_windows for all using (public.is_admin()) with check (public.is_admin());

-- Bookable slots: from slot_lead_days after today (India time) for slot_days days, each active
-- window, with what is left of its capacity. Slots starting within 2 hours are not offered.
create or replace function public.available_slots(p_store_id uuid)
returns table (slot_start timestamptz, slot_end timestamptz, remaining integer)
language sql
stable
security definer
set search_path = public
as $$
  select x.slot_start, x.slot_end,
         greatest(0, x.capacity - (select count(*)::integer from public.orders o
                                    where o.store_id = p_store_id and o.slot_start = x.slot_start
                                      and o.status not in ('cancelled', 'refunded')))
    from (
      select ((d + w.start_time) at time zone 'Asia/Kolkata') as slot_start,
             ((d + w.end_time) at time zone 'Asia/Kolkata') as slot_end,
             w.capacity
        from public.stores s
        join public.delivery_slot_windows w on w.store_id = s.id and w.is_active
        cross join lateral generate_series(
          (now() at time zone 'Asia/Kolkata')::date + s.slot_lead_days,
          (now() at time zone 'Asia/Kolkata')::date + s.slot_lead_days + s.slot_days - 1,
          interval '1 day') d
       where s.id = p_store_id and s.kind = 'godown'
    ) x
   where x.slot_start > now() + interval '2 hours'
   order by x.slot_start;
$$;

-- ---------------------------------------------------------------------------
-- Stock register
-- ---------------------------------------------------------------------------
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  kind text not null check (kind in ('opening', 'intake', 'outtake', 'sale', 'return', 'damage', 'transfer_in', 'transfer_out', 'count', 'adjustment')),
  quantity integer not null check (quantity <> 0),  -- signed change: + in, - out
  quantity_after integer not null,
  unit_cost bigint,                                 -- paise, for intake
  reference text,                                   -- supplier bill, order number, transfer id
  note text,
  actor_id uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp()
);
create index stock_movements_store_idx on public.stock_movements (store_id, created_at desc);
create index stock_movements_product_idx on public.stock_movements (store_id, product_id, created_at desc);
alter table public.stock_movements enable row level security;
create policy "stock_movements staff read" on public.stock_movements for select using (public.is_staff());

-- Every change to inventory.quantity, by any path, is logged. Callers describe the change with
-- transaction-local settings (ration.stock_kind / _ref / _note / _cost); otherwise a new row is
-- an opening balance and an update is an adjustment.
create or replace function public.inventory_log_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delta integer := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
begin
  if v_delta = 0 then
    return null;
  end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, unit_cost, reference, note, actor_id)
  values (new.store_id, new.product_id,
          coalesce(nullif(current_setting('ration.stock_kind', true), ''), case when tg_op = 'INSERT' then 'opening' else 'adjustment' end),
          v_delta, new.quantity,
          nullif(current_setting('ration.stock_cost', true), '')::bigint,
          nullif(current_setting('ration.stock_ref', true), ''),
          nullif(current_setting('ration.stock_note', true), ''),
          auth.uid());
  return null;
end;
$$;
create trigger inventory_log_movement after insert or update of quantity on public.inventory
  for each row execute function public.inventory_log_movement();

create or replace function public.set_stock_context(p_kind text, p_ref text default null, p_note text default null, p_cost bigint default null)
returns void language sql as $$
  select set_config('ration.stock_kind', coalesce(p_kind, ''), true),
         set_config('ration.stock_ref', coalesce(p_ref, ''), true),
         set_config('ration.stock_note', coalesce(p_note, ''), true),
         set_config('ration.stock_cost', coalesce(p_cost::text, ''), true);
$$;

-- Applies one signed change to a location's stock, never below what open orders hold.
create or replace function public.apply_stock_change(p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text, p_cost bigint default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.inventory%rowtype;
begin
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, p_product_id, 0) on conflict do nothing;
  select * into v_inv from public.inventory where store_id = p_store_id and product_id = p_product_id for update;
  if v_inv.quantity + p_delta < v_inv.reserved then
    raise exception 'STOCK_BELOW_RESERVED:%', v_inv.reserved using errcode = 'P0001';
  end if;
  perform public.set_stock_context(p_kind, p_ref, p_note, p_cost);
  update public.inventory set quantity = quantity + p_delta, updated_at = now() where store_id = p_store_id and product_id = p_product_id;
  perform public.set_stock_context(null);
  return v_inv.quantity + p_delta;
end;
$$;

-- Staff: goods received, sent back or written off. p_quantity is always positive.
create or replace function public.staff_record_stock(p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null, p_reference text default null, p_unit_cost bigint default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  return public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end);
end;
$$;

-- Staff: move stock between RATION locations (e.g. godown to dark store).
create or replace function public.staff_transfer_stock(p_from_store uuid, p_to_store uuid, p_product_id uuid, p_quantity integer, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref uuid := gen_random_uuid();
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from_store = p_to_store or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stores where id in (p_from_store, p_to_store) and kind in ('dark_store', 'godown')) <> 2 then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  perform public.apply_stock_change(p_from_store, p_product_id, -p_quantity, 'transfer_out', v_ref::text, p_note);
  perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref::text, p_note);
  return v_ref;
end;
$$;

-- Staff: physical count. The register records the difference.
create or replace function public.staff_count_stock(p_store_id uuid, p_product_id uuid, p_counted integer, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current integer;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  return public.apply_stock_change(p_store_id, p_product_id, p_counted - coalesce(v_current, 0), 'count', null, coalesce(p_note, 'Stock count'));
end;
$$;

-- advance_order (0011): delivered orders are logged as sales against the order number.
create or replace function public.advance_order(p_order_id uuid, p_status public.order_status, p_actor uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if public.order_status_step(v_order.status) is null or public.order_status_step(p_status) is null
     or public.order_status_step(p_status) <= public.order_status_step(v_order.status)
     or v_order.status = 'delivered' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    perform public.set_stock_context('sale', v_order.order_number, null);
    update public.inventory i
       set quantity = greatest(0, i.quantity - oi.quantity), reserved = greatest(0, i.reserved - oi.quantity)
      from public.order_items oi
     where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;
    perform public.set_stock_context(null);
    update public.payments set status = 'captured' where order_id = p_order_id and provider = 'cod';
    update public.orders set status = p_status, delivered_at = now() where id = p_order_id;
  else
    update public.orders set status = p_status where id = p_order_id;
  end if;
  perform public.append_order_event(p_order_id, p_status, p_note, p_actor);
end;
$$;

-- ---------------------------------------------------------------------------
-- place_order: section access, location kind and the 2-day slot (body as in 0011 otherwise)
-- ---------------------------------------------------------------------------
drop function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint);
create function public.place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_coupon_code text default null,
  p_tip bigint default 0,
  p_customer_note text default null,
  p_expected_total bigint default null,
  p_slot_start timestamptz default null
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
begin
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
  if (select id from public.find_serving_location(v_store.kind, v_address.lat, v_address.lng)) is distinct from p_store_id then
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

  insert into public.orders (
    user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee,
    handling_fee, tip, total, coupon_code, promised_at, customer_note, slot_start, slot_end
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when p_payment_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    p_payment_method, v_subtotal, v_discount, v_delivery, v_handling + v_small_order, v_tip, v_total,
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

  if p_payment_method = 'ration_wallet' then
    update public.profiles set wallet_balance = wallet_balance - v_total where id = p_user_id and wallet_balance >= v_total;
    if not found then
      raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
    end if;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_total, 'order_debit', v_order_id, 'Order payment');
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_total, 'captured');
  elsif p_payment_method = 'cod' then
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'cod', 'cod', v_total, 'created');
  else
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'razorpay', p_payment_method, v_total, 'created');
  end if;

  perform public.append_order_event(v_order_id, (select status from public.orders where id = v_order_id), 'Order created', p_user_id);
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
    'tip', v_tip
  );
end;
$$;

revoke execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz) from public, anon, authenticated;
revoke execute on function public.apply_stock_change(uuid, uuid, integer, text, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.set_stock_context(text, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.inventory_log_movement() from public, anon, authenticated;
revoke execute on function public.section_access(uuid, text) from public, anon, authenticated;
revoke execute on function public.advance_order(uuid, public.order_status, uuid, text) from public, anon, authenticated;
revoke execute on function public.join_waitlist(text, double precision, double precision, text) from public, anon;
grant execute on function public.join_waitlist(text, double precision, double precision, text) to authenticated;
