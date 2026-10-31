-- 0051: the launch event and the ordering switch (stage E).
--
-- * Event codes: guests sign up without a phone number (anonymous sign-in) with the one shared
--   event code. A trigger on auth.users checks the code (only its salted hash is kept), takes a
--   seat, records who signed up with which code and takes the plain code out of the stored sign-up
--   data. Every other sign-up is untouched. A phone number verified later (a phone change) keeps
--   the same account and reaches profiles.phone.
-- * The ordering switch: while customer ordering is closed, every store reports offline to
--   everyone but the company owner, and place_order, b2b_place_order and create_photo_request
--   refuse (ORDERING_PAUSED) unless the customer is the owner. Customers still browse everything.
--   It starts open, so nothing changes until the owner closes it.
-- * app_status: the lowest and the newest version of the customer and delivery apps (the "please
--   update" screen), readable without login, changed by the owner only.
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------
-- Event codes
-- ---------------------------------------------------------------------------
-- Made by the runner on the PC (event-code <CODE>), as the database owner; no app role reads them.
-- code_hash is sha256 (hex) of code_salt followed by the code in capitals without spaces: the plain
-- code is never stored. One code is active at a time.
create table public.event_codes (
  id uuid primary key default gen_random_uuid(),
  code_salt text not null,
  code_hash text not null,
  seats integer not null default 100 check (seats > 0),
  seats_used integer not null default 0 check (seats_used >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);
create unique index event_codes_one_active on public.event_codes ((true)) where active;
alter table public.event_codes enable row level security;  -- no policies
revoke all on table public.event_codes from public, anon, authenticated, service_role;

-- Who signed up with which code. The account is checked when the sign-up commits (it is being
-- made while this row is written).
create table public.event_signups (
  user_id uuid primary key references auth.users (id) on delete cascade deferrable initially deferred,
  event_code_id uuid not null references public.event_codes (id),
  signed_up_at timestamptz not null default now()
);
create index event_signups_code_idx on public.event_signups (event_code_id);
alter table public.event_signups enable row level security;  -- no policies
revoke all on table public.event_signups from public, anon, authenticated, service_role;

-- Anonymous sign-ups only: the event code in the sign-up data (event_code) must match the active
-- code, inside its time window, with a seat left. The error says which (the login service shows
-- the person only that the sign-up failed; event_sign_up_state below tells the apps why).
create or replace function public.event_sign_up()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(regexp_replace(coalesce(new.raw_user_meta_data->>'event_code', ''), '\s', '', 'g'));
  v public.event_codes%rowtype;
begin
  -- The row lock makes sign-ups take seats one at a time.
  select * into v from public.event_codes where active for update;
  if not found or v_code = '' or encode(sha256(convert_to(v.code_salt || v_code, 'UTF8')), 'hex') <> v.code_hash then
    raise exception 'EVENT_CODE_INVALID' using errcode = 'P0001';
  end if;
  if (v.starts_at is not null and now() < v.starts_at) or (v.ends_at is not null and now() >= v.ends_at) then
    raise exception 'EVENT_CLOSED' using errcode = 'P0001';
  end if;
  if v.seats_used >= v.seats then
    raise exception 'EVENT_FULL' using errcode = 'P0001';
  end if;
  update public.event_codes set seats_used = seats_used + 1 where id = v.id;
  insert into public.event_signups (user_id, event_code_id) values (new.id, v.id);
  new.raw_user_meta_data := new.raw_user_meta_data - 'event_code';
  return new;
end;
$$;
revoke execute on function public.event_sign_up() from public, anon, authenticated, service_role;
create trigger on_auth_user_event_sign_up
  before insert on auth.users
  for each row when (new.is_anonymous)
  execute function public.event_sign_up();

-- For the sign-in screens after a refused event sign-up: 'open', 'full' or 'closed' (no active
-- code, or outside its time window). It never says anything about the code itself.
create or replace function public.event_sign_up_state()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
             when (e.starts_at is not null and now() < e.starts_at) or (e.ends_at is not null and now() >= e.ends_at) then 'closed'
             when e.seats_used >= e.seats then 'full'
             else 'open'
           end
      from public.event_codes e where e.active), 'closed');
$$;
revoke execute on function public.event_sign_up_state() from public, service_role;
grant execute on function public.event_sign_up_state() to anon, authenticated;

-- New accounts: an event guest has a name and no phone number yet. Phone sign-ups as before (an
-- empty phone is kept as none, so guests never share one).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, phone, full_name, referral_code)
  values (
    new.id,
    nullif(new.phone, ''),
    nullif(left(btrim(new.raw_user_meta_data->>'full_name'), 80), ''),
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  );
  return new;
end;
$$;

-- A phone number confirmed later (updateUser({ phone }) and verifyOtp type phone_change keep the
-- account) is the profile's phone number.
create or replace function public.profile_phone_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set phone = new.phone where id = new.id and phone is distinct from new.phone;
  return new;
end;
$$;
revoke execute on function public.profile_phone_confirmed() from public, anon, authenticated, service_role;
create trigger on_auth_user_phone_confirmed
  after update of phone, phone_confirmed_at on auth.users
  for each row
  when (new.phone_confirmed_at is not null and nullif(new.phone, '') is not null
        and (new.phone is distinct from old.phone or old.phone_confirmed_at is null))
  execute function public.profile_phone_confirmed();

-- ---------------------------------------------------------------------------
-- The ordering switch
-- ---------------------------------------------------------------------------
create table public.ordering_settings (
  id boolean primary key default true check (id),
  customer_ordering_open boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.ordering_settings default values;
alter table public.ordering_settings enable row level security;  -- no policies: the functions below
revoke all on table public.ordering_settings from public, anon, authenticated, service_role;

-- Whether this person may order now: ordering is open, or they are the company owner. Inside the
-- order functions only.
create or replace function public.ordering_open_for(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select customer_ordering_open from public.ordering_settings where id), true) or public.is_owner(p_uid);
$$;
revoke execute on function public.ordering_open_for(uuid) from public, anon, authenticated, service_role;

-- The same for the person asking: the store lists report stores offline when it is false.
create or replace function public.ordering_open()
returns boolean language sql stable security definer set search_path = public as $$
  select public.ordering_open_for(auth.uid());
$$;
revoke execute on function public.ordering_open() from public;
grant execute on function public.ordering_open() to anon, authenticated, service_role;

create or replace function public.ordering_check(p_uid uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ordering_open_for(p_uid) then
    raise exception 'ORDERING_PAUSED' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.ordering_check(uuid) from public, anon, authenticated, service_role;

create or replace function public.ordering_settings_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('customer_ordering_open', s.customer_ordering_open, 'updated_at', s.updated_at)
    from public.ordering_settings s where s.id;
$$;
revoke execute on function public.ordering_settings_get() from public, service_role;
grant execute on function public.ordering_settings_get() to anon, authenticated;

-- The owner only; who changed it and when is kept, as with the Console's settings.
create or replace function public.ordering_settings_set(p_open boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_open is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.ordering_settings set customer_ordering_open = p_open, updated_at = now(), updated_by = auth.uid() where id;
  return public.ordering_settings_get();
end;
$$;
revoke execute on function public.ordering_settings_set(boolean) from public, anon, service_role;
grant execute on function public.ordering_settings_set(boolean) to authenticated;

-- The nearest dark store or godown for a point (serving_store and serving_locations show it):
-- offline while ordering is closed, except to the owner.
create or replace function public.find_serving_location(p_kind text, p_lat double precision, p_lng double precision)
returns public.stores
language sql
stable
as $$
  select jsonb_populate_record(s, jsonb_build_object('is_open', s.is_open and public.ordering_open()))
    from public.stores s
   where s.kind = p_kind and public.location_serves(s, p_lat, p_lng)
   order by extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
   limit 1;
$$;

-- B2B shops: the same.
create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, s.is_open and public.ordering_open(), s.delivery_mode, s.order_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and s.gstin is not null and public.location_serves(s, p_lat, p_lng)
   order by 12;
$$;

-- ---------------------------------------------------------------------------
-- The order functions refuse while ordering is closed (ordering_check), as before otherwise
-- ---------------------------------------------------------------------------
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

create or replace function public.b2b_place_order(p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method, p_customer_note text default null, p_expected_total bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_business public.business_profiles%rowtype;
  v_order_id uuid;
  v_total bigint;
  v_auto boolean;
  v_status public.order_status;
begin
  perform public.ordering_check(p_user_id);
  select * into v_store from public.stores where id = p_store_id for share;
  if not found or v_store.kind <> 'retailer' or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, 'b2b') then
    raise exception '%', case when (select is_enabled from public.sections where channel = 'b2b') then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  select * into v_business from public.business_profiles where user_id = p_user_id;
  if not found then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  v_auto := v_store.order_mode = 'auto';
  v_status := case when not v_auto then 'awaiting_confirmation' when p_payment_method = 'cod' then 'placed' else 'pending_payment' end;

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note, business_snapshot, respond_by)
  values (p_user_id, p_store_id, to_jsonb(v_address) - 'location', v_status, p_payment_method, 0, 0, p_customer_note,
          jsonb_build_object('business_name', v_business.business_name, 'gstin', v_business.gstin),
          case v_status when 'awaiting_confirmation' then now() + make_interval(mins => v_store.confirm_minutes)
                        when 'pending_payment' then now() + interval '2 hours' end)
  returning id into v_order_id;
  perform public.add_order_lines(v_order_id, p_items);
  v_total := public.recompute_order_totals(v_order_id);
  if (select subtotal from public.orders where id = v_order_id) < v_store.min_order_amount then
    raise exception 'BELOW_MINIMUM:%', v_store.min_order_amount using errcode = 'P0001';
  end if;
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;
  perform public.open_payment(v_order_id, p_payment_method);
  perform public.append_order_event(v_order_id, v_status,
    case when v_auto then 'Accepted: the shop has these items in stock' else 'Sent to the retailer to confirm stock' end, p_user_id);
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return (select jsonb_build_object('order_id', id, 'order_number', order_number, 'status', status, 'total', total, 'subtotal', subtotal,
                                    'discount', 0, 'delivery_fee', delivery_fee, 'handling_fee', 0, 'tip', 0, 'respond_by', respond_by)
            from public.orders where id = v_order_id);
end;
$$;

create or replace function public.create_photo_request(p_store_id uuid, p_address_id uuid, p_paths text[], p_note text default null, p_payment_method public.payment_method default 'cod', p_slot_start timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_channel text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  perform public.ordering_check(auth.uid());
  select * into v_store from public.stores where id = p_store_id;
  if not found or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  v_channel := public.channel_of(v_store.kind);
  if not public.section_access(auth.uid(), v_channel) then
    raise exception '%', case when (select is_enabled from public.sections where channel = v_channel) then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  if v_channel = 'b2b' and not exists (select 1 from public.business_profiles where user_id = auth.uid()) then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = auth.uid();
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng)
     or (v_channel <> 'b2b' and (select id from public.find_serving_location(v_store.kind, v_address.lat, v_address.lng)) is distinct from p_store_id) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  if p_paths is null or cardinality(p_paths) not between 1 and 5
     or exists (select 1 from unnest(p_paths) x where x not like auth.uid()::text || '/%') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_payment_method = 'ration_wallet' then
    raise exception 'PAYMENT_METHOD_NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if v_channel = 'two_day' and p_slot_start is null then
    raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.photo_requests (user_id, store_id, channel, address_id, image_paths, note, payment_method, slot_start)
  values (auth.uid(), p_store_id, v_channel, p_address_id, p_paths, nullif(trim(p_note), ''), p_payment_method, case when v_channel = 'two_day' then p_slot_start end)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- App versions ("please update")
-- ---------------------------------------------------------------------------
-- Below min_version an app shows a "Please update" screen it cannot leave (a button opens
-- update_url); below latest_version a notice it can close. Empty: no check.
create table public.app_status (
  app text primary key check (app in ('customer', 'delivery')),
  min_version text check (min_version ~ '^\d+(\.\d+){0,2}$'),
  latest_version text check (latest_version ~ '^\d+(\.\d+){0,2}$'),
  update_url text check (update_url ~ '^https://\S+$'),
  message text check (length(message) <= 300),
  updated_at timestamptz not null default now()
);
insert into public.app_status (app) values ('customer'), ('delivery');
alter table public.app_status enable row level security;
create policy "app_status read" on public.app_status for select using (true);
revoke all on table public.app_status from public, anon, authenticated, service_role;
grant select on table public.app_status to anon, authenticated, service_role;

-- "1.2" → {1,2,0}: versions compare as numbers, part by part.
create or replace function public.app_version_parts(p_version text)
returns integer[] language sql immutable set search_path = public as $$
  select (string_to_array(p_version, '.')::integer[] || array[0, 0, 0])[1:3];
$$;
revoke execute on function public.app_version_parts(text) from public, anon, authenticated, service_role;

-- The owner only. Empty values clear a setting.
create or replace function public.app_status_set(p_app text, p_min_version text, p_latest_version text, p_update_url text, p_message text)
returns public.app_status language plpgsql security definer set search_path = public as $$
declare
  v_min text := nullif(btrim(p_min_version), '');
  v_latest text := nullif(btrim(p_latest_version), '');
  v_url text := nullif(btrim(p_update_url), '');
  v_row public.app_status;
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_app is null or p_app not in ('customer', 'delivery') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_min !~ '^\d+(\.\d+){0,2}$' or v_latest !~ '^\d+(\.\d+){0,2}$' then
    raise exception 'BAD_VERSION' using errcode = 'P0001';
  end if;
  if v_min is not null and v_latest is not null and public.app_version_parts(v_min) > public.app_version_parts(v_latest) then
    raise exception 'MIN_ABOVE_LATEST' using errcode = 'P0001';
  end if;
  if v_url !~ '^https://\S+$' then
    raise exception 'BAD_URL' using errcode = 'P0001';
  end if;
  if (v_min is not null or v_latest is not null) and v_url is null then
    raise exception 'URL_REQUIRED' using errcode = 'P0001';
  end if;
  update public.app_status
     set min_version = v_min, latest_version = v_latest, update_url = v_url,
         message = nullif(left(btrim(p_message), 300), ''), updated_at = now()
   where app = p_app
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.app_status_set(text, text, text, text, text) from public, anon, service_role;
grant execute on function public.app_status_set(text, text, text, text, text) to authenticated;
