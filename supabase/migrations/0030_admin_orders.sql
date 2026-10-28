-- 0030: admin powers over orders, kept apart from staff and customer records.
--
-- * admin_settings: defaults for the tick boxes on the admin's create / edit / void / simulate forms.
-- * admin_order_log: every admin intervention on an order (create, edit, void, unvoid, simulate),
--   with what changed. Separate from order_events (the customer- and staff-visible timeline).
-- * Admins create orders for any customer and address at any location, edit anything on an order
--   (items, prices, fees, status, times, rider, store, address, payment), and void orders. A void
--   moves the order and everything attached to it out of the live tables into voided_orders (one
--   snapshot row), so it disappears from every screen and total; unvoid puts it back.
-- * Ride simulations (test environment): a worker on the test computer plays an order through the
--   real steps. The orders are ordinary orders; a copy of each goes to simulated_orders, so they can
--   be found and removed together later.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table public.admin_settings (
  id boolean primary key default true check (id),
  settings jsonb not null default '{}'::jsonb,
  sim_worker_seen_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
insert into public.admin_settings (id) values (true);
alter table public.admin_settings enable row level security;
create policy "admin_settings admin read" on public.admin_settings for select using (public.is_admin());

-- Defaults for every tick box. A key missing from admin_settings.settings uses these.
create or replace function public.admin_setting_defaults()
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'create_notify', true,        -- creating an order sends the usual alerts (shop, customer)
    'edit_notify', false,         -- an edit that changes status or rider alerts the customer and rider
    'edit_update_stock', false,   -- edits to delivered items move the stock register
    'void_update_stock', false,   -- voiding a delivered order puts its items back in the stock register
    'sim_notify', true,           -- simulated orders send real push notifications
    'sim_skip_stock', false,      -- ticked: simulated orders leave stock and the stock register untouched
    'sim_speed', 'adjustable',    -- instant | adjustable | realistic (10-minute orders only)
    'sim_factor', 10,             -- adjustable speed: times faster than real life
    'sim_hiccups', true           -- realistic variations: delays, traffic, a shop changing a B2B order
  );
$$;

create or replace function public.admin_settings_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.admin_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.admin_settings where id;
  return public.admin_setting_defaults() || coalesce(v.settings, '{}'::jsonb)
         || jsonb_build_object('simulator_online', coalesce(v.sim_worker_seen_at > now() - interval '90 seconds', false));
end;
$$;

create or replace function public.admin_settings_set(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_clean jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Only known keys, each with the type of its default.
  select coalesce(jsonb_object_agg(k, p_settings->k), '{}'::jsonb) into v_clean
    from jsonb_object_keys(coalesce(p_settings, '{}'::jsonb)) k
   where public.admin_setting_defaults() ? k
     and jsonb_typeof(p_settings->k) = jsonb_typeof(public.admin_setting_defaults()->k);
  if v_clean ? 'sim_speed' and v_clean->>'sim_speed' not in ('instant', 'adjustable', 'realistic') then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  if v_clean ? 'sim_factor' and ((v_clean->>'sim_factor')::numeric < 1 or (v_clean->>'sim_factor')::numeric > 500) then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  update public.admin_settings set settings = settings || v_clean, updated_at = now(), updated_by = auth.uid() where id;
  return public.admin_settings_get();
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin log, voided orders, simulated orders, simulations
-- ---------------------------------------------------------------------------
create table public.admin_order_log (
  id bigint generated always as identity primary key,
  admin_id uuid references public.profiles (id),
  action text not null check (action in ('create', 'edit', 'void', 'unvoid', 'simulate', 'simulate_stop', 'void_simulated')),
  order_id uuid,          -- no foreign key: a voided order leaves the orders table
  order_number text,
  changes jsonb,          -- edits: {field: {from, to}}; simulations: their settings
  before jsonb,
  after jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index admin_order_log_order_idx on public.admin_order_log (order_id, created_at desc);
create index admin_order_log_created_idx on public.admin_order_log (created_at desc);
alter table public.admin_order_log enable row level security;
create policy "admin_order_log admin read" on public.admin_order_log for select using (public.is_admin());

create table public.voided_orders (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique,
  order_number text not null,
  user_id uuid,
  store_id uuid,
  status text,
  total bigint,
  order_created_at timestamptz,
  snapshot jsonb not null,           -- the order and every row attached to it, to restore it
  stock_returned boolean not null default false,
  reason text,
  voided_by uuid references public.profiles (id),
  voided_at timestamptz not null default now()
);
create index voided_orders_voided_idx on public.voided_orders (voided_at desc);
alter table public.voided_orders enable row level security;
create policy "voided_orders admin read" on public.voided_orders for select using (public.is_admin());

create table public.admin_simulations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id),
  config jsonb not null,
  order_id uuid,
  order_number text,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'stopped', 'failed')),
  plan jsonb,
  step integer not null default -1,  -- index of the last step carried out
  progress text,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index admin_simulations_status_idx on public.admin_simulations (status, created_at);
alter table public.admin_simulations enable row level security;
create policy "admin_simulations admin read" on public.admin_simulations for select using (public.is_admin());
create trigger admin_simulations_set_updated_at before update on public.admin_simulations
  for each row execute function public.set_updated_at();

-- The copy of every simulated order: the orders themselves carry no marker.
create table public.simulated_orders (
  order_id uuid primary key,          -- no foreign key, so the copy outlives a void
  order_number text not null,
  simulation_id uuid references public.admin_simulations (id) on delete set null,
  snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.simulated_orders enable row level security;
create policy "simulated_orders admin read" on public.simulated_orders for select using (public.is_admin());

-- While a simulation moves a rider, the rider's own phone does not overwrite the position.
alter table public.rider_locations add column sim_until timestamptz;

create or replace function public.rider_update_location(p_lat double precision, p_lng double precision, p_heading real default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  insert into public.rider_locations (rider_id, lat, lng, heading)
  values (auth.uid(), p_lat, p_lng, p_heading)
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, updated_at = now()
   where rider_locations.sim_until is null or rider_locations.sim_until < now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Quiet mode: no push notifications for changes made with ration.silent = 'on'
-- ---------------------------------------------------------------------------
create or replace function public.orders_notify_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if coalesce(current_setting('ration.silent', true), '') = 'on' then
    return null;
  end if;
  if new.status is not distinct from old.status and new.rider_id is not distinct from old.rider_id then
    return null;
  end if;
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return null;
  end if;
  -- Asynchronous: pg_net sends after commit, so a slow push never holds up the order.
  perform net.http_post(
    url := v_url || '/notify-order',
    body := jsonb_build_object('type', 'UPDATE', 'table', 'orders', 'schema', 'public', 'record', to_jsonb(new), 'old_record', to_jsonb(old)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 5000
  );
  return null;
end;
$$;

create or replace function public.orders_notify_insert_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_key text;
begin
  if coalesce(current_setting('ration.silent', true), '') = 'on' then
    return null;
  end if;
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return null;
  end if;
  perform net.http_post(
    url := v_url || '/notify-order',
    body := jsonb_build_object('type', 'INSERT', 'table', 'orders', 'schema', 'public', 'record', to_jsonb(new), 'old_record', null),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 5000
  );
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The order with its items, payments and timeline, as one document (logs, voids, simulated copies).
create or replace function public.admin_order_snapshot(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order', to_jsonb(o),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.name) from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from public.payments p where p.order_id = o.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at, e.id) from public.order_events e where e.order_id = o.id), '[]'::jsonb)
  )
  from public.orders o where o.id = p_order_id;
$$;

-- Fields that differ between two documents: {field: {from, to}}.
create or replace function public.jsonb_changes(p_before jsonb, p_after jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', p_before->k, 'to', p_after->k)), '{}'::jsonb)
    from (select jsonb_object_keys(coalesce(p_before, '{}'::jsonb) || coalesce(p_after, '{}'::jsonb)) k) x
   where (p_before->k) is distinct from (p_after->k) and k not in ('updated_at');
$$;

-- What an order holds in stock right now: open orders reserve their items (except at retailers that
-- confirm stock by hand), delivered orders have used them up.
create or replace function public.order_stock_rows(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('store_id', o.store_id, 'product_id', oi.product_id,
           'reserved', case when o.status not in ('delivered', 'cancelled', 'refunded') and not (s.kind = 'retailer' and s.order_mode = 'review') then q else 0 end,
           'consumed', case when o.status = 'delivered' then q else 0 end)), '[]'::jsonb)
    from public.orders o
    join public.stores s on s.id = o.store_id
    join (select product_id, sum(quantity)::int q from public.order_items where order_id = p_order_id group by product_id) oi on true
   where o.id = p_order_id;
$$;

-- Moves stock from one holding to another: reservations always follow the order (so availability is
-- right); used-up stock moves the stock register only when p_register is set.
create or replace function public.apply_order_stock_change(p_before jsonb, p_after jsonb, p_register boolean, p_ref text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select store_id, product_id, sum(dres)::int as dres, sum(dcon)::int as dcon
      from (select (e->>'store_id')::uuid store_id, (e->>'product_id')::uuid product_id, -(e->>'reserved')::int dres, -(e->>'consumed')::int dcon
              from jsonb_array_elements(coalesce(p_before, '[]'::jsonb)) e
            union all
            select (e->>'store_id')::uuid, (e->>'product_id')::uuid, (e->>'reserved')::int, (e->>'consumed')::int
              from jsonb_array_elements(coalesce(p_after, '[]'::jsonb)) e) x
     group by store_id, product_id
  loop
    if r.dres <> 0 then
      update public.inventory set reserved = greatest(0, reserved + r.dres) where store_id = r.store_id and product_id = r.product_id;
    end if;
    if p_register and r.dcon <> 0 then
      perform public.set_stock_context(case when r.dcon > 0 then 'sale' else 'return' end, p_ref, p_note);
      update public.inventory set quantity = greatest(0, quantity - r.dcon) where store_id = r.store_id and product_id = r.product_id;
      perform public.set_stock_context(null);
    end if;
  end loop;
end;
$$;

-- Runs the rest of the transaction as this user (auth.uid()), for the simulator to call the same
-- functions a real person's action calls.
create or replace function public.act_as(p_user uuid)
returns void language plpgsql set search_path = public as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  perform set_config('request.jwt.claims', case when p_user is null then '' else jsonb_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
end;
$$;

create or replace function public.admin_log(p_action text, p_order_id uuid, p_order_number text, p_changes jsonb, p_before jsonb, p_after jsonb, p_note text, p_admin uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.admin_order_log (admin_id, action, order_id, order_number, changes, before, after, note)
  values (coalesce(p_admin, auth.uid()), p_action, p_order_id, p_order_number, p_changes, p_before, p_after, nullif(trim(p_note), ''));
$$;

-- ---------------------------------------------------------------------------
-- Create
-- ---------------------------------------------------------------------------

-- Shared by the admin's "Create order" and the simulator. No serviceability, opening-hours, section
-- or slot-capacity checks: the admin decides. Prices default to the location's and never exceed MRP.
create or replace function public.create_order_as_admin(
  p_actor uuid, p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method,
  p_paid boolean default false, p_slot_start timestamptz default null, p_slot_end timestamptz default null,
  p_customer_note text default null, p_tip bigint default 0, p_skip_confirmation boolean default false,
  p_created_at timestamptz default null, p_reserve boolean default true,
  p_event_note text default null, p_event_actor uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_business public.business_profiles%rowtype;
  v_name text;
  v_at timestamptz := coalesce(p_created_at, now());
  v_review boolean;
  v_status public.order_status;
  v_order_id uuid;
  v_item record;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_has_inv boolean;
  v_price bigint;
  v_slot_start timestamptz := p_slot_start;
  v_slot_end timestamptz := p_slot_end;
  v_total bigint;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  if p_payment_method = 'ration_wallet' then
    raise exception 'PAYMENT_METHOD_NOT_ALLOWED' using errcode = 'P0001';
  end if;

  v_review := v_store.kind = 'retailer' and v_store.order_mode = 'review' and not coalesce(p_skip_confirmation, false);
  if v_store.kind = 'godown' then
    if v_slot_start is null then
      select a.slot_start, a.slot_end into v_slot_start, v_slot_end from public.available_slots(p_store_id) a order by a.slot_start limit 1;
      if v_slot_start is null then
        raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
      end if;
    end if;
    v_slot_end := coalesce(v_slot_end, v_slot_start + interval '3 hours');
  else
    v_slot_start := null;
    v_slot_end := null;
  end if;
  v_status := case when v_review then 'awaiting_confirmation' when p_payment_method = 'cod' or p_paid then 'placed' else 'pending_payment' end;

  if v_store.kind = 'retailer' then
    select * into v_business from public.business_profiles where user_id = p_user_id;
    select full_name into v_name from public.profiles where id = p_user_id;
  end if;

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, tip, customer_note,
                             slot_start, slot_end, promised_at, business_snapshot, respond_by, created_at, updated_at)
  values (p_user_id, p_store_id, to_jsonb(v_address) - 'location', v_status, p_payment_method, 0, 0, greatest(0, coalesce(p_tip, 0)),
          nullif(trim(p_customer_note), ''), v_slot_start, v_slot_end,
          case when v_store.kind = 'godown' then v_slot_end when v_store.kind = 'dark_store' then v_at + make_interval(mins => v_store.promised_minutes) end,
          case when v_store.kind = 'retailer' then jsonb_build_object('business_name', coalesce(v_business.business_name, v_name), 'gstin', v_business.gstin) end,
          case when v_status = 'awaiting_confirmation' then v_at + make_interval(mins => v_store.confirm_minutes) end,
          v_at, v_at)
  returning id into v_order_id;

  for v_item in
    select (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity, nullif(e->>'unit_price', '')::bigint as unit_price
      from jsonb_array_elements(p_items) e order by (e->>'product_id')
  loop
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 500 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select * into v_product from public.products where id = v_item.product_id;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE:%', v_item.product_id using errcode = 'P0001';
    end if;
    select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_item.product_id for update;
    v_has_inv := found;
    v_price := coalesce(v_item.unit_price, case when v_has_inv then v_inv.price_override end, v_product.price);
    if v_price < 0 or v_price > v_product.mrp then
      raise exception 'ABOVE_MRP:%', v_product.name using errcode = 'P0001';
    end if;
    if p_reserve and v_has_inv and not (v_store.kind = 'retailer' and v_store.order_mode = 'review') then
      update public.inventory set reserved = reserved + v_item.quantity where store_id = p_store_id and product_id = v_item.product_id;
    end if;
    insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
    values (v_order_id, v_product.id, v_product.name, v_product.unit_label, v_product.images[1], v_item.quantity, v_price, v_product.mrp, v_price * v_item.quantity);
  end loop;

  v_total := public.recompute_order_totals(v_order_id);

  if p_payment_method = 'cod' then
    insert into public.payments (order_id, provider, method, amount, status, created_at) values (v_order_id, 'cod', 'cod', v_total, 'created', v_at);
  elsif p_paid and not v_review then
    -- Paid outside the app (recorded by the admin, or a simulation): never sent to Razorpay, so a
    -- later cancellation does not queue a gateway refund.
    insert into public.payments (order_id, provider, method, amount, status, created_at) values (v_order_id, 'manual', p_payment_method, v_total, 'captured', v_at);
  else
    insert into public.payments (order_id, provider, method, amount, status, created_at) values (v_order_id, 'razorpay', p_payment_method, v_total, 'created', v_at);
  end if;

  perform public.append_order_event(v_order_id, v_status, coalesce(p_event_note, 'Order created'), coalesce(p_event_actor, p_user_id));
  update public.order_events set created_at = v_at where order_id = v_order_id;

  return (select jsonb_build_object('order_id', id, 'order_number', order_number, 'status', status, 'total', total)
            from public.orders where id = v_order_id);
end;
$$;

create or replace function public.admin_create_order(
  p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method,
  p_paid boolean default false, p_slot_start timestamptz default null, p_slot_end timestamptz default null,
  p_customer_note text default null, p_tip bigint default 0, p_skip_confirmation boolean default false,
  p_notify boolean default true, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not coalesce(p_notify, true) then
    perform set_config('ration.silent', 'on', true);
  end if;
  v_result := public.create_order_as_admin(auth.uid(), p_user_id, p_store_id, p_address_id, p_items, p_payment_method, p_paid,
    p_slot_start, p_slot_end, p_customer_note, p_tip, p_skip_confirmation, null, true,
    'Placed by RATION on the customer''s behalf', auth.uid());
  perform public.admin_log('create', (v_result->>'order_id')::uuid, v_result->>'order_number', null, null,
    public.admin_order_snapshot((v_result->>'order_id')::uuid), p_note);
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Edit
-- ---------------------------------------------------------------------------

-- p_fields: any of status, store_id, rider_id, payment_method, payment_status ('paid' | 'unpaid'),
--   delivery_fee, handling_fee, tip, discount, total, customer_note, cancel_reason, address_id,
--   address_snapshot (merged), created_at, promised_at, delivered_at, cancelled_at, slot_start,
--   slot_end, respond_by. Money in paise. An empty string clears a nullable field.
-- p_items (optional, the whole list): [{id?, product_id, quantity, unit_price?}]. Lines without an
--   id are added; existing lines missing from the list are removed.
-- p_events (optional): [{id, created_at?, note?}] to correct timeline entries.
-- No money moves: refunds stay a separate, deliberate action.
create or replace function public.admin_update_order(
  p_order_id uuid, p_fields jsonb default '{}'::jsonb, p_items jsonb default null, p_events jsonb default null,
  p_update_stock boolean default false, p_notify boolean default false, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_old public.orders%rowtype;
  v_new public.orders%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_stock_before jsonb;
  v_f jsonb := coalesce(p_fields, '{}'::jsonb);
  v_line record;
  v_product public.products%rowtype;
  v_price bigint;
  v_keep uuid[];
  v_store public.stores%rowtype;
  v_changes jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_old from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not coalesce(p_notify, false) then
    perform set_config('ration.silent', 'on', true);
  end if;
  v_before := public.admin_order_snapshot(p_order_id);
  v_stock_before := public.order_stock_rows(p_order_id);

  -- Items
  if p_items is not null then
    if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
      raise exception 'EMPTY_ORDER' using errcode = 'P0001';
    end if;
    select coalesce(array_agg((e->>'id')::uuid), '{}') into v_keep
      from jsonb_array_elements(p_items) e where coalesce(e->>'id', '') <> '';
    if exists (select 1 from public.support_ticket_items t join public.order_items i on i.id = t.order_item_id
                where i.order_id = p_order_id and not (i.id = any (v_keep))) then
      raise exception 'ITEM_IN_SUPPORT_TICKET' using errcode = 'P0001';
    end if;
    delete from public.order_items where order_id = p_order_id and not (id = any (v_keep));
    for v_line in
      select nullif(e->>'id', '')::uuid as id, (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity,
             nullif(e->>'unit_price', '')::bigint as unit_price
        from jsonb_array_elements(p_items) e
    loop
      if v_line.quantity is null or v_line.quantity < 1 or v_line.quantity > 5000 then
        raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
      end if;
      if v_line.id is not null then
        select p.* into v_product from public.products p join public.order_items i on i.product_id = p.id where i.id = v_line.id and i.order_id = p_order_id;
        if not found then
          raise exception 'ITEM_NOT_FOUND' using errcode = 'P0001';
        end if;
        v_price := coalesce(v_line.unit_price, (select unit_price from public.order_items where id = v_line.id));
        if v_price < 0 or v_price > (select mrp from public.order_items where id = v_line.id) then
          raise exception 'ABOVE_MRP:%', v_product.name using errcode = 'P0001';
        end if;
        update public.order_items set unit_price = v_price where id = v_line.id;
        perform public.set_line_amounts(v_line.id, v_line.quantity);
      else
        select * into v_product from public.products where id = v_line.product_id;
        if not found then
          raise exception 'PRODUCT_UNAVAILABLE:%', v_line.product_id using errcode = 'P0001';
        end if;
        v_price := coalesce(v_line.unit_price,
                            (select price_override from public.inventory where store_id = coalesce((v_f->>'store_id')::uuid, v_old.store_id) and product_id = v_product.id),
                            v_product.price);
        if v_price < 0 or v_price > v_product.mrp then
          raise exception 'ABOVE_MRP:%', v_product.name using errcode = 'P0001';
        end if;
        insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
        values (p_order_id, v_product.id, v_product.name, v_product.unit_label, v_product.images[1], v_line.quantity, v_price, v_product.mrp, v_price * v_line.quantity);
      end if;
    end loop;
  end if;

  -- Fields
  update public.orders o set
    status = coalesce(nullif(v_f->>'status', '')::public.order_status, o.status),
    store_id = coalesce(nullif(v_f->>'store_id', '')::uuid, o.store_id),
    rider_id = case when v_f ? 'rider_id' then nullif(v_f->>'rider_id', '')::uuid else o.rider_id end,
    payment_method = coalesce(nullif(v_f->>'payment_method', '')::public.payment_method, o.payment_method),
    delivery_fee = coalesce(nullif(v_f->>'delivery_fee', '')::bigint, o.delivery_fee),
    handling_fee = coalesce(nullif(v_f->>'handling_fee', '')::bigint, o.handling_fee),
    tip = coalesce(nullif(v_f->>'tip', '')::bigint, o.tip),
    discount = coalesce(nullif(v_f->>'discount', '')::bigint, o.discount),
    customer_note = case when v_f ? 'customer_note' then nullif(trim(v_f->>'customer_note'), '') else o.customer_note end,
    cancel_reason = case when v_f ? 'cancel_reason' then nullif(trim(v_f->>'cancel_reason'), '') else o.cancel_reason end,
    created_at = coalesce(nullif(v_f->>'created_at', '')::timestamptz, o.created_at),
    promised_at = case when v_f ? 'promised_at' then nullif(v_f->>'promised_at', '')::timestamptz else o.promised_at end,
    delivered_at = case when v_f ? 'delivered_at' then nullif(v_f->>'delivered_at', '')::timestamptz else o.delivered_at end,
    cancelled_at = case when v_f ? 'cancelled_at' then nullif(v_f->>'cancelled_at', '')::timestamptz else o.cancelled_at end,
    slot_start = case when v_f ? 'slot_start' then nullif(v_f->>'slot_start', '')::timestamptz else o.slot_start end,
    slot_end = case when v_f ? 'slot_end' then nullif(v_f->>'slot_end', '')::timestamptz else o.slot_end end,
    respond_by = case when v_f ? 'respond_by' then nullif(v_f->>'respond_by', '')::timestamptz else o.respond_by end,
    address_snapshot = case
      when coalesce(v_f->>'address_id', '') <> '' then coalesce((select to_jsonb(a) - 'location' from public.addresses a where a.id = (v_f->>'address_id')::uuid and a.user_id = o.user_id), o.address_snapshot)
      when jsonb_typeof(v_f->'address_snapshot') = 'object' then o.address_snapshot || (v_f->'address_snapshot')
      else o.address_snapshot end
  where o.id = p_order_id;

  if coalesce(v_f->>'address_id', '') <> '' and not exists (select 1 from public.addresses where id = (v_f->>'address_id')::uuid and user_id = v_old.user_id) then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_f ? 'rider_id' and coalesce(v_f->>'rider_id', '') <> '' and not exists (select 1 from public.profiles where id = (v_f->>'rider_id')::uuid) then
    raise exception 'NOT_A_RIDER' using errcode = 'P0001';
  end if;

  select * into v_new from public.orders where id = p_order_id;
  -- A new location brings its section and company with it.
  if v_new.store_id <> v_old.store_id then
    select * into v_store from public.stores where id = v_new.store_id;
    update public.orders o set channel = public.channel_of(v_store.kind), brand_id = v_store.brand_id,
           legal_entity_id = (select legal_entity_id from core.brands where id = v_store.brand_id)
     where o.id = p_order_id;
  end if;
  -- Status changes carry their usual dates unless the admin set them.
  if v_new.status = 'delivered' and v_old.status <> 'delivered' and not (v_f ? 'delivered_at') then
    update public.orders set delivered_at = now() where id = p_order_id;
  end if;
  if v_new.status = 'cancelled' and v_old.status <> 'cancelled' and not (v_f ? 'cancelled_at') then
    update public.orders set cancelled_at = now() where id = p_order_id;
  end if;

  -- Totals from the lines and fees (or the admin's own total).
  update public.orders o set
    subtotal = (select coalesce(sum(line_total), 0) from public.order_items where order_id = p_order_id),
    total = coalesce(nullif(v_f->>'total', '')::bigint,
                     greatest(0, (select coalesce(sum(line_total), 0) from public.order_items where order_id = p_order_id) - o.discount) + o.delivery_fee + o.handling_fee + o.tip)
  where o.id = p_order_id;
  select * into v_new from public.orders where id = p_order_id;

  -- Payment record follows (captured gateway payments are never touched).
  if v_new.payment_method <> v_old.payment_method then
    update public.payments set method = v_new.payment_method,
           provider = case when v_new.payment_method = 'cod' then 'cod' when provider = 'cod' then 'manual' else provider end
     where order_id = p_order_id and status in ('created', 'authorized', 'failed');
  end if;
  if v_f->>'payment_status' = 'paid' then
    update public.payments set status = 'captured', provider = case when provider = 'razorpay' and provider_payment_id is null then 'manual' else provider end
     where order_id = p_order_id and status in ('created', 'authorized', 'failed');
    if not found and not exists (select 1 from public.payments where order_id = p_order_id) then
      insert into public.payments (order_id, provider, method, amount, status) values (p_order_id, case when v_new.payment_method = 'cod' then 'cod' else 'manual' end, v_new.payment_method, v_new.total, 'captured');
    end if;
  elsif v_f->>'payment_status' = 'unpaid' then
    update public.payments set status = 'created' where order_id = p_order_id and status = 'captured' and provider in ('cod', 'manual');
  end if;
  update public.payments set amount = v_new.total where order_id = p_order_id and status = 'created';

  -- Timeline corrections
  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    update public.order_events e set
      created_at = coalesce(nullif(x->>'created_at', '')::timestamptz, e.created_at),
      note = case when x ? 'note' then nullif(trim(x->>'note'), '') else e.note end
      from jsonb_array_elements(p_events) x
     where e.order_id = p_order_id and e.id = (x->>'id')::uuid;
  end if;
  if v_new.status <> v_old.status then
    perform public.append_order_event(p_order_id, v_new.status, 'Updated by RATION', auth.uid());
  end if;

  perform public.apply_order_stock_change(v_stock_before, public.order_stock_rows(p_order_id), coalesce(p_update_stock, false),
                                          v_new.order_number, 'Admin change to the order');

  v_after := public.admin_order_snapshot(p_order_id);
  v_changes := public.jsonb_changes(v_before->'order', v_after->'order');
  if (v_before->'items') is distinct from (v_after->'items') then
    v_changes := v_changes || jsonb_build_object('items', jsonb_build_object('from', v_before->'items', 'to', v_after->'items'));
  end if;
  if (v_before->'events') is distinct from (v_after->'events') then
    v_changes := v_changes || jsonb_build_object('timeline', jsonb_build_object('from', v_before->'events', 'to', v_after->'events'));
  end if;
  if (v_before->'payments') is distinct from (v_after->'payments') then
    v_changes := v_changes || jsonb_build_object('payments', jsonb_build_object('from', v_before->'payments', 'to', v_after->'payments'));
  end if;
  perform public.admin_log('edit', p_order_id, v_new.order_number,
    v_changes || jsonb_build_object('stock_register_updated', coalesce(p_update_stock, false)), v_before, v_after, p_note);
  return v_after->'order';
end;
$$;

-- ---------------------------------------------------------------------------
-- Void and unvoid
-- ---------------------------------------------------------------------------
create or replace function public.void_order_as_admin(p_order_id uuid, p_actor uuid, p_reason text, p_update_stock boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_snap jsonb;
  v_void_id uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  perform set_config('ration.silent', 'on', true);

  v_snap := jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', coalesce((select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id = p_order_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e)) from public.order_events e where e.order_id = p_order_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p)) from public.payments p where p.order_id = p_order_id), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(to_jsonb(r)) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = p_order_id), '[]'::jsonb),
    'coupon_redemptions', coalesce((select jsonb_agg(to_jsonb(c)) from public.coupon_redemptions c where c.order_id = p_order_id), '[]'::jsonb),
    'rider_declines', coalesce((select jsonb_agg(to_jsonb(d)) from public.order_rider_declines d where d.order_id = p_order_id), '[]'::jsonb),
    'ticket_items', coalesce((select jsonb_agg(to_jsonb(t)) from public.support_ticket_items t join public.order_items i on i.id = t.order_item_id where i.order_id = p_order_id), '[]'::jsonb),
    'links', jsonb_build_object(
      'photo_requests', coalesce((select jsonb_agg(id) from public.photo_requests where order_id = p_order_id), '[]'::jsonb),
      'product_reviews', coalesce((select jsonb_agg(id) from public.product_reviews where order_id = p_order_id), '[]'::jsonb),
      'support_tickets', coalesce((select jsonb_agg(id) from public.support_tickets where order_id = p_order_id), '[]'::jsonb),
      'support_refunds', coalesce((select jsonb_agg(id) from public.support_refunds where order_id = p_order_id), '[]'::jsonb),
      'support_refund_refunds', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'refund_id', s.refund_id)) from public.support_refunds s
                                            join public.refunds r on r.id = s.refund_id join public.payments p on p.id = r.payment_id where p.order_id = p_order_id), '[]'::jsonb),
      'wallet_transactions', coalesce((select jsonb_agg(id) from public.wallet_transactions where order_id = p_order_id), '[]'::jsonb)),
    'stock', public.order_stock_rows(p_order_id)
  );

  -- Release what the order holds; used-up stock goes back only when asked.
  perform public.apply_order_stock_change(v_snap->'stock', '[]'::jsonb, coalesce(p_update_stock, false), v_order.order_number, 'Order voided');

  update public.photo_requests set order_id = null where order_id = p_order_id;
  update public.product_reviews set order_id = null where order_id = p_order_id;
  update public.support_tickets set order_id = null where order_id = p_order_id;
  update public.support_refunds set order_id = null where order_id = p_order_id;
  update public.support_refunds set refund_id = null where refund_id in (select r.id from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = p_order_id);
  update public.wallet_transactions set order_id = null where order_id = p_order_id;
  delete from public.support_ticket_items where order_item_id in (select id from public.order_items where order_id = p_order_id);
  delete from public.refunds where payment_id in (select id from public.payments where order_id = p_order_id);
  delete from public.orders where id = p_order_id;  -- items, timeline, payments, coupon use, declines go with it

  insert into public.voided_orders (order_id, order_number, user_id, store_id, status, total, order_created_at, snapshot, stock_returned, reason, voided_by)
  values (p_order_id, v_order.order_number, v_order.user_id, v_order.store_id, v_order.status::text, v_order.total, v_order.created_at,
          v_snap, coalesce(p_update_stock, false) and v_order.status = 'delivered', nullif(trim(p_reason), ''), p_actor)
  returning id into v_void_id;
  perform public.admin_log('void', p_order_id, v_order.order_number, jsonb_build_object('stock_register_updated', coalesce(p_update_stock, false)),
                           v_snap, null, p_reason, p_actor);
  return v_void_id;
end;
$$;

create or replace function public.admin_void_order(p_order_id uuid, p_reason text default null, p_update_stock boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.void_order_as_admin(p_order_id, auth.uid(), p_reason, p_update_stock);
end;
$$;

create or replace function public.admin_unvoid_order(p_void_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v public.voided_orders%rowtype;
  s jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.voided_orders where id = p_void_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.orders where id = v.order_id or order_number = v.order_number) then
    raise exception 'ALREADY_RESTORED' using errcode = 'P0001';
  end if;
  s := v.snapshot;
  perform set_config('ration.silent', 'on', true);

  insert into public.orders select * from jsonb_populate_record(null::public.orders, s->'order');
  -- Lines that substitute others go in after the lines they replace.
  insert into public.order_items
    select x.* from jsonb_populate_recordset(null::public.order_items, s->'items') x order by (x.substitute_for is not null);
  -- Insert triggers refresh tax details from today's product; put back what the order had.
  update public.order_items i set hsn_code = x.hsn_code, gst_rate = x.gst_rate, taxable_value = x.taxable_value, tax_amount = x.tax_amount
    from jsonb_populate_recordset(null::public.order_items, s->'items') x where i.id = x.id;
  insert into public.order_events
    select * from jsonb_populate_recordset(null::public.order_events, s->'events');
  insert into public.payments select * from jsonb_populate_recordset(null::public.payments, s->'payments');
  insert into public.refunds select * from jsonb_populate_recordset(null::public.refunds, s->'refunds');
  insert into public.coupon_redemptions select * from jsonb_populate_recordset(null::public.coupon_redemptions, s->'coupon_redemptions');
  insert into public.order_rider_declines select * from jsonb_populate_recordset(null::public.order_rider_declines, s->'rider_declines');
  insert into public.support_ticket_items select * from jsonb_populate_recordset(null::public.support_ticket_items, s->'ticket_items');

  update public.photo_requests set order_id = v.order_id where id in (select jsonb_array_elements_text(s->'links'->'photo_requests')::uuid);
  update public.product_reviews set order_id = v.order_id where id in (select jsonb_array_elements_text(s->'links'->'product_reviews')::uuid);
  update public.support_tickets set order_id = v.order_id where id in (select jsonb_array_elements_text(s->'links'->'support_tickets')::uuid);
  update public.support_refunds set order_id = v.order_id where id in (select jsonb_array_elements_text(s->'links'->'support_refunds')::uuid);
  update public.support_refunds sr set refund_id = (x->>'refund_id')::uuid
    from jsonb_array_elements(s->'links'->'support_refund_refunds') x where sr.id = (x->>'id')::uuid;
  update public.wallet_transactions set order_id = v.order_id where id in (select jsonb_array_elements_text(s->'links'->'wallet_transactions')::uuid);

  -- Hold stock again: reservations always, used-up stock only if the void had put it back.
  perform public.apply_order_stock_change('[]'::jsonb, public.order_stock_rows(v.order_id), v.stock_returned, v.order_number, 'Order restored');

  delete from public.voided_orders where id = p_void_id;
  perform public.admin_log('unvoid', v.order_id, v.order_number, null, null, public.admin_order_snapshot(v.order_id), null);
  return v.order_id;
end;
$$;

-- Removes every simulated order still live (their copies stay in simulated_orders).
create or replace function public.admin_void_simulated(p_update_stock boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.admin_simulations where status in ('queued', 'running')) then
    raise exception 'SIMULATION_RUNNING' using errcode = 'P0001';
  end if;
  for r in select s.order_id from public.simulated_orders s join public.orders o on o.id = s.order_id loop
    perform public.void_order_as_admin(r.order_id, auth.uid(), 'Simulated order removed', p_update_stock);
    n := n + 1;
  end loop;
  perform public.admin_log('void_simulated', null, null, jsonb_build_object('orders', n, 'stock_register_updated', coalesce(p_update_stock, false)), null, null, null);
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Simulations
-- ---------------------------------------------------------------------------

-- p_config: user_id, address_id, store_id, items [{product_id, quantity}], payment_method,
--   collect_via ('cash' | 'upi', pay on delivery), customer_note, tip,
--   delivery {by: 'ration' | 'shop', rider_id}, speed {mode, factor}, ending
--   ('delivered' | 'cancelled_by_store' | 'rejected_by_customer'), hiccups, notify, skip_stock.
create or replace function public.admin_start_simulation(p_config jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_store public.stores%rowtype;
  v_mode text := coalesce(p_config->'speed'->>'mode', 'adjustable');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not coalesce((select sim_worker_seen_at > now() - interval '90 seconds' from public.admin_settings where id), false) then
    raise exception 'SIMULATOR_OFFLINE' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = (p_config->>'store_id')::uuid;
  if not found then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.addresses where id = (p_config->>'address_id')::uuid and user_id = (p_config->>'user_id')::uuid) then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_config->'items') <> 'array' or jsonb_array_length(p_config->'items') = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  if v_mode not in ('instant', 'adjustable', 'realistic') or (v_mode = 'realistic' and v_store.kind <> 'dark_store') then
    raise exception 'INVALID_SPEED' using errcode = 'P0001';
  end if;
  if coalesce(p_config->>'ending', 'delivered') not in ('delivered', 'cancelled_by_store', 'rejected_by_customer')
     or (p_config->>'ending' = 'rejected_by_customer' and v_store.kind <> 'retailer') then
    raise exception 'INVALID_ENDING' using errcode = 'P0001';
  end if;
  if coalesce(p_config->>'ending', 'delivered') = 'delivered' and not exists (select 1 from public.profiles where id = nullif(p_config->'delivery'->>'rider_id', '')::uuid) then
    raise exception 'RIDER_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.admin_simulations (created_by, config) values (auth.uid(), p_config || jsonb_build_object('created_by', auth.uid()))
  returning id into v_id;
  perform public.admin_log('simulate', null, null, p_config || jsonb_build_object('simulation_id', v_id), null, null, null);
  return v_id;
end;
$$;

create or replace function public.admin_stop_simulation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.admin_simulations%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.admin_simulations set status = 'stopped', finished_at = now(), progress = 'Stopped by an admin'
   where id = p_id and status in ('queued', 'running') returning * into v;
  if found then
    update public.rider_locations set sim_until = null where rider_id = nullif(v.config->'delivery'->>'rider_id', '')::uuid;
    perform public.admin_log('simulate_stop', v.order_id, v.order_number, jsonb_build_object('simulation_id', p_id), null, null, null);
  end if;
end;
$$;

-- Worker (service role) only from here on.

-- An identifier shaped like the payment gateway's (e.g. pay_Kx81bQ0mZtR3aN).
create or replace function public.sim_reference(p_prefix text)
returns text language sql volatile as $$
  select p_prefix || string_agg(substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 1 + floor(random() * 62)::int, 1), '')
    from generate_series(1, 14);
$$;

create or replace function public.sim_worker_heartbeat()
returns void language sql security definer set search_path = public as $$
  update public.admin_settings set sim_worker_seen_at = now() where id;
$$;

create or replace function public.sim_set_plan(p_id uuid, p_plan jsonb)
returns void language sql security definer set search_path = public as $$
  update public.admin_simulations set plan = p_plan, status = 'running', started_at = now(), progress = 'Starting'
   where id = p_id and status = 'queued';
$$;

create or replace function public.sim_fail(p_id uuid, p_error text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.admin_simulations%rowtype;
begin
  update public.admin_simulations set status = 'failed', error = left(p_error, 2000), finished_at = now()
   where id = p_id and status in ('queued', 'running') returning * into v;
  if found then
    update public.rider_locations set sim_until = null where rider_id = nullif(v.config->'delivery'->>'rider_id', '')::uuid;
  end if;
end;
$$;

-- Carries out one step of a simulation at its recorded time p_step->>'at'. The steps call the same
-- functions as the real actions (as the person who would act), then dates are set to the recorded
-- time so the order reads as if it happened then.
create or replace function public.sim_run_step(p_id uuid, p_step jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sim public.admin_simulations%rowtype;
  v_cfg jsonb;
  v_action text := p_step->>'action';
  v_args jsonb := coalesce(p_step->'args', '{}'::jsonb);
  v_at timestamptz := coalesce((p_step->>'at')::timestamptz, now());
  v_index integer := (p_step->>'index')::int;
  v_order public.orders%rowtype;
  v_result jsonb;
  v_old_events uuid[];
  v_rider uuid;
  v_actor uuid;
  v_reductions jsonb;
  v_refund uuid;
begin
  select * into v_sim from public.admin_simulations where id = p_id for update;
  if not found or v_sim.status <> 'running' then
    return jsonb_build_object('skipped', true, 'status', v_sim.status);
  end if;
  if v_index is not null and v_index <= v_sim.step then
    return jsonb_build_object('skipped', true);  -- already done (the worker restarted)
  end if;
  v_cfg := v_sim.config;
  if v_at > now() then
    v_at := now();  -- never a date in the future
  end if;
  if not coalesce((v_cfg->>'notify')::boolean, true) then
    perform set_config('ration.silent', 'on', true);
  end if;
  v_rider := nullif(v_cfg->'delivery'->>'rider_id', '')::uuid;
  v_actor := coalesce(nullif(v_args->>'actor', '')::uuid, (v_cfg->>'created_by')::uuid);

  if v_action = 'create' then
    v_result := public.create_order_as_admin(
      (v_cfg->>'created_by')::uuid, (v_cfg->>'user_id')::uuid, (v_cfg->>'store_id')::uuid, (v_cfg->>'address_id')::uuid,
      v_cfg->'items', (v_cfg->>'payment_method')::public.payment_method, false,
      nullif(v_args->>'slot_start', '')::timestamptz, nullif(v_args->>'slot_end', '')::timestamptz,
      v_cfg->>'customer_note', coalesce((v_cfg->>'tip')::bigint, 0), false, v_at,
      not coalesce((v_cfg->>'skip_stock')::boolean, false),
      case when (select kind from public.stores where id = (v_cfg->>'store_id')::uuid) = 'retailer' then 'Sent to the retailer to confirm stock' else 'Order created' end,
      (v_cfg->>'user_id')::uuid);
    update public.admin_simulations set order_id = (v_result->>'order_id')::uuid, order_number = v_result->>'order_number' where id = p_id;
    insert into public.simulated_orders (order_id, order_number, simulation_id, snapshot)
    values ((v_result->>'order_id')::uuid, v_result->>'order_number', p_id, public.admin_order_snapshot((v_result->>'order_id')::uuid));
    v_sim.order_id := (v_result->>'order_id')::uuid;
  elsif v_action = 'position' then
    if v_rider is not null then
      insert into public.rider_locations (rider_id, lat, lng, heading, is_online, sim_until)
      values (v_rider, (v_args->>'lat')::float8, (v_args->>'lng')::float8, nullif(v_args->>'heading', '')::real, true, now() + interval '20 minutes')
      on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, is_online = true,
                                           sim_until = excluded.sim_until, updated_at = now();
    end if;
    update public.admin_simulations set step = coalesce(v_index, step) where id = p_id;
    return jsonb_build_object('ok', true);
  end if;

  if v_sim.order_id is null then
    raise exception 'SIM_NO_ORDER' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = v_sim.order_id for update;
  if not found then
    raise exception 'SIM_ORDER_GONE' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(id), '{}') into v_old_events from public.order_events where order_id = v_order.id;

  if v_action = 'create' then
    null;
  elsif v_action = 'pay' then
    -- An online payment recorded exactly as the gateway's confirmation records a real one.
    perform public.confirm_payment(v_order.id, public.sim_reference('order_'), public.sim_reference('pay_'), v_order.payment_method,
                                   jsonb_build_object('method', v_order.payment_method::text, 'status', 'captured'), null);
  elsif v_action = 'confirm' then
    perform public.release_confirmed_order(v_order.id, 'Confirmed by the retailer', v_actor);
  elsif v_action = 'propose' then
    -- The shop reduces or removes lines, through the Partner area's own function.
    select coalesce(jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', (x->>'quantity')::int)), '[]'::jsonb) into v_reductions
      from jsonb_array_elements(coalesce(v_args->'reductions', '[]'::jsonb)) x
      join public.order_items i on i.order_id = v_order.id and i.product_id = (x->>'product_id')::uuid;
    perform public.act_as(v_actor);
    perform public.partner_review_order(v_order.id, v_reductions, '[]'::jsonb, v_args->>'note');
    perform public.act_as(null);
  elsif v_action = 'respond' then
    perform public.act_as(v_order.user_id);
    perform public.respond_to_proposal(v_order.id, coalesce((v_args->>'accept')::boolean, true), null);
    perform public.act_as(null);
  elsif v_action = 'assign' then
    update public.orders set rider_id = v_rider where id = v_order.id;
    perform public.append_order_event(v_order.id, v_order.status, 'Rider assigned', v_actor);
    update public.rider_locations set sim_until = now() + interval '20 minutes' where rider_id = v_rider;
  elsif v_action = 'advance' then
    perform public.advance_order(v_order.id, (v_args->>'status')::public.order_status, v_actor, nullif(v_args->>'note', ''));
  elsif v_action = 'deliver' then
    -- Cash or UPI at the door is recorded by the rider, as in the delivery app.
    perform public.act_as(v_rider);
    perform public.record_collection(v_order.id, coalesce(v_cfg->>'collect_via', 'cash'));
    perform public.act_as(null);
    if coalesce((v_cfg->>'skip_stock')::boolean, false) then
      update public.payments set status = 'captured' where order_id = v_order.id and provider = 'cod';
      update public.orders set status = 'delivered', delivered_at = now() where id = v_order.id;
      perform public.append_order_event(v_order.id, 'delivered', null, v_rider);
    else
      perform public.advance_order(v_order.id, 'delivered', v_rider, null);
    end if;
  elsif v_action = 'cancel' then
    perform public.cancel_order(v_order.id, v_actor, coalesce(nullif(v_args->>'reason', ''), 'Cancelled by the store'), false);
    -- A paid order's refund goes through as the gateway would report it (never sent to Razorpay).
    for v_refund in select r.id from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_order.id and r.status = 'pending' loop
      perform public.record_refund_attempt(v_refund, public.sim_reference('rfnd_'), 'processed', null);
    end loop;
  elsif v_action = 'finish' then
    null;
  else
    raise exception 'SIM_UNKNOWN_STEP:%', v_action using errcode = 'P0001';
  end if;

  -- Everything this step wrote carries the recorded time.
  update public.order_events set created_at = v_at where order_id = v_order.id and not (id = any (v_old_events));
  update public.stock_movements set created_at = v_at where reference = v_order.order_number and created_at >= now();
  update public.orders set delivered_at = v_at where id = v_order.id and delivered_at >= now();
  update public.orders set cancelled_at = v_at where id = v_order.id and cancelled_at >= now();
  update public.orders set respond_by = v_at + (respond_by - now())
   where id = v_order.id and respond_by >= now() and respond_by is distinct from v_order.respond_by and v_action <> 'create';
  update public.payments set collected_at = v_at where order_id = v_order.id and collected_at >= now();
  update public.refunds r set created_at = v_at, processed_at = case when r.processed_at is not null then v_at end
    from public.payments p where p.id = r.payment_id and p.order_id = v_order.id and r.created_at >= now();

  if v_action = 'finish' then
    update public.simulated_orders set snapshot = public.admin_order_snapshot(v_order.id), updated_at = now() where order_id = v_order.id;
    update public.rider_locations set sim_until = null where rider_id = v_rider;
    update public.admin_simulations set status = 'done', finished_at = now(), step = coalesce(v_index, step), progress = coalesce(v_args->>'label', 'Finished')
     where id = p_id;
  else
    update public.admin_simulations set step = coalesce(v_index, step), progress = coalesce(v_args->>'label', progress) where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'status', (select status from public.orders where id = v_order.id));
end;
$$;

-- Internal and worker-only functions: never callable from the apps.
revoke execute on function public.create_order_as_admin(uuid, uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, timestamptz, boolean, text, uuid) from public, anon, authenticated;
revoke execute on function public.void_order_as_admin(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.apply_order_stock_change(jsonb, jsonb, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.order_stock_rows(uuid) from public, anon, authenticated;
revoke execute on function public.admin_order_snapshot(uuid) from public, anon, authenticated;
revoke execute on function public.act_as(uuid) from public, anon, authenticated;
revoke execute on function public.admin_log(text, uuid, text, jsonb, jsonb, jsonb, text, uuid) from public, anon, authenticated;
revoke execute on function public.sim_worker_heartbeat() from public, anon, authenticated;
revoke execute on function public.sim_reference(text) from public, anon, authenticated;
revoke execute on function public.sim_set_plan(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.sim_fail(uuid, text) from public, anon, authenticated;
revoke execute on function public.sim_run_step(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order_as_admin(uuid, uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, timestamptz, boolean, text, uuid) to service_role;
grant execute on function public.sim_worker_heartbeat() to service_role;
grant execute on function public.sim_set_plan(uuid, jsonb) to service_role;
grant execute on function public.sim_fail(uuid, text) to service_role;
grant execute on function public.sim_run_step(uuid, jsonb) to service_role;
