-- B2B marketplace ordering, photo orders, and cash / UPI collection on delivery.
--
-- B2B: third-party retailers (stores of kind 'retailer') sell to businesses. Retailer staff are
-- users with role 'partner', linked to their shop in public.store_members, and see only that
-- shop's orders. An order starts awaiting_confirmation; within the shop's confirm_minutes the
-- retailer confirms it, or removes / reduces items and suggests substitutes (never changes a
-- price). Changes go to the customer (awaiting_customer), who accepts or declines. Payment comes
-- after confirmation: cash or UPI on delivery, or online through pay-order. RATION collects and
-- settles with the retailer.
--
-- Photo orders (all sections): the customer uploads a photo of a handwritten list. An executive
-- (RATION staff, or the retailer for B2B) builds the bill from it, which becomes an order
-- awaiting_customer; the customer accepts it like any other proposal. A retailer may instead
-- record the total and a photo of their own bill.
--
-- Collection: riders (and self-delivering retailers) record whether a pay-on-delivery order was
-- paid in cash or UPI; cash handed over at the store is recorded, and cash_reconciliation()
-- shows each rider's day.

-- ---------------------------------------------------------------------------
-- Retailers and their staff
-- ---------------------------------------------------------------------------
alter table public.stores
  add column delivery_mode text not null default 'ration' check (delivery_mode in ('ration', 'self')),
  add column confirm_minutes integer not null default 30 check (confirm_minutes between 5 and 1440),
  add column contact_phone text,
  add column gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

create table public.store_members (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index store_members_user_idx on public.store_members (user_id);
alter table public.store_members enable row level security;
create policy "store_members self read" on public.store_members for select using (user_id = auth.uid() or public.is_staff());
create policy "store_members admin write" on public.store_members for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_store_member(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_members where store_id = p_store_id and user_id = auth.uid());
$$;

-- Who may work a location's orders: its own members, and RATION staff for RATION locations
-- (admins everywhere).
create or replace function public.can_work_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or public.is_store_member(p_store_id)
      or (public.is_staff() and (select kind from public.stores where id = p_store_id) in ('dark_store', 'godown'));
$$;

create policy "orders partner read" on public.orders for select using (public.is_store_member(store_id));
create policy "order_items partner read" on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id and public.is_store_member(o.store_id)));
create policy "order_events partner read" on public.order_events for select
  using (exists (select 1 from public.orders o where o.id = order_id and public.is_store_member(o.store_id)));

-- ---------------------------------------------------------------------------
-- Business customers (B2B). GSTIN optional.
-- ---------------------------------------------------------------------------
create table public.business_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  business_name text not null check (length(trim(business_name)) between 2 and 120),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger business_profiles_set_updated_at before update on public.business_profiles for each row execute function public.set_updated_at();
alter table public.business_profiles enable row level security;
create policy "business_profiles owner" on public.business_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "business_profiles staff read" on public.business_profiles for select using (public.is_staff());

-- ---------------------------------------------------------------------------
-- Order changes: proposals, deadlines, collection
-- ---------------------------------------------------------------------------
alter table public.orders
  add column business_snapshot jsonb,
  add column respond_by timestamptz,          -- deadline for whoever must act next (retailer, then customer, then payment)
  add column bill_photo_path text,            -- B2B photo order billed by total: the retailer's own bill
  add column photo_request_id uuid;

alter table public.order_items drop constraint order_items_quantity_check;
alter table public.order_items
  add constraint order_items_quantity_check check (quantity >= 0),
  add column original_quantity integer,
  add column change text check (change in ('reduced', 'removed', 'substitute')),
  add column substitute_for uuid references public.order_items (id) on delete cascade;

alter table public.payments
  add column collected_via text check (collected_via in ('cash', 'upi')),
  add column collected_by uuid references public.profiles (id),
  add column collected_at timestamptz;

-- ---------------------------------------------------------------------------
-- Shared pieces for building and changing orders
-- ---------------------------------------------------------------------------
-- Line amounts and the tax snapshot for a quantity at a unit price.
create or replace function public.set_line_amounts(p_item_id uuid, p_quantity integer)
returns void language sql security definer set search_path = public as $$
  update public.order_items
     set quantity = p_quantity,
         line_total = unit_price * p_quantity,
         taxable_value = round(unit_price * p_quantity * 100.0 / (100 + gst_rate))::bigint,
         tax_amount = unit_price * p_quantity - round(unit_price * p_quantity * 100.0 / (100 + gst_rate))::bigint
   where id = p_item_id;
$$;

-- Prices lines from the location's listing, checks and reserves stock, inserts them.
-- items: [{"product_id", "quantity"}]; optional "substitute_for" per line.
create or replace function public.add_order_lines(p_order_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store uuid := (select store_id from public.orders where id = p_order_id);
  v_item record;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_price bigint;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  for v_item in
    select (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity, nullif(e->>'substitute_for', '')::uuid as substitute_for
      from jsonb_array_elements(p_items) e order by (e->>'product_id')
  loop
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 500 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select * into v_product from public.products where id = v_item.product_id and is_active;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE:%', v_item.product_id using errcode = 'P0001';
    end if;
    select * into v_inv from public.inventory where store_id = v_store and product_id = v_item.product_id for update;
    if not found or (v_inv.quantity - v_inv.reserved) < v_item.quantity then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = 'P0001';
    end if;
    v_price := coalesce(v_inv.price_override, v_product.price);
    update public.inventory set reserved = reserved + v_item.quantity where store_id = v_store and product_id = v_item.product_id;
    insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total, change, substitute_for)
    values (p_order_id, v_product.id, v_product.name, v_product.unit_label, v_product.images[1], v_item.quantity, v_price, v_product.mrp,
            v_price * v_item.quantity, case when v_item.substitute_for is not null then 'substitute' end, v_item.substitute_for);
  end loop;
end;
$$;

-- Recomputes subtotal, fees and total from the lines (or keeps the recorded subtotal of an order
-- billed by total), and the amount of any payment not yet made. B2B: delivery fee only. 10-minute
-- and 2-day orders built from a photo: delivery, handling and small-order fees as in place_order.
create or replace function public.recompute_order_totals(p_order_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_subtotal bigint;
  v_delivery bigint;
  v_handling bigint := 0;
  v_total bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  select * into v_store from public.stores where id = v_order.store_id;
  if v_order.bill_photo_path is not null and not exists (select 1 from public.order_items where order_id = p_order_id) then
    v_subtotal := v_order.subtotal;
  else
    select coalesce(sum(line_total), 0) into v_subtotal from public.order_items where order_id = p_order_id;
  end if;
  v_delivery := case when v_subtotal >= v_store.free_delivery_above then 0 else v_store.delivery_fee end;
  if v_order.channel <> 'b2b' then
    v_handling := 500 + case when v_subtotal < v_store.min_order_amount then 2000 else 0 end;
  end if;
  v_total := greatest(0, v_subtotal - v_order.discount) + v_delivery + v_handling + v_order.tip;
  update public.orders set subtotal = v_subtotal, delivery_fee = v_delivery, handling_fee = v_handling, total = v_total where id = p_order_id;
  update public.payments set amount = v_total where order_id = p_order_id and status = 'created';
  return v_total;
end;
$$;

-- The payment row for an order paid on delivery or online after confirmation.
create or replace function public.open_payment(p_order_id uuid, p_method public.payment_method)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint := (select total from public.orders where id = p_order_id);
begin
  if p_method in ('ration_wallet') then
    raise exception 'PAYMENT_METHOD_NOT_ALLOWED' using errcode = 'P0001';
  end if;
  delete from public.payments where order_id = p_order_id and status = 'created';
  insert into public.payments (order_id, provider, method, amount, status)
  values (p_order_id, case when p_method = 'cod' then 'cod' else 'razorpay' end, p_method, v_total, 'created');
  update public.orders set payment_method = p_method where id = p_order_id;
end;
$$;

-- Moves a confirmed order on: pay on delivery goes to the store (placed); online payment waits
-- for the customer to pay (pending_payment, 2 hours).
create or replace function public.release_confirmed_order(p_order_id uuid, p_note text, p_actor uuid)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_method public.payment_method := (select payment_method from public.orders where id = p_order_id);
  v_status public.order_status := case when v_method = 'cod' then 'placed' else 'pending_payment' end;
begin
  update public.orders
     set status = v_status,
         respond_by = case when v_status = 'pending_payment' then now() + interval '2 hours' end
   where id = p_order_id;
  perform public.append_order_event(p_order_id, v_status, p_note, p_actor);
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- B2B ordering
-- ---------------------------------------------------------------------------
create or replace function public.b2b_place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_customer_note text default null,
  p_expected_total bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_business public.business_profiles%rowtype;
  v_order_id uuid;
  v_total bigint;
begin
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

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note, business_snapshot, respond_by)
  values (p_user_id, p_store_id, to_jsonb(v_address) - 'location', 'awaiting_confirmation', p_payment_method, 0, 0, p_customer_note,
          jsonb_build_object('business_name', v_business.business_name, 'gstin', v_business.gstin),
          now() + make_interval(mins => v_store.confirm_minutes))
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
  perform public.append_order_event(v_order_id, 'awaiting_confirmation', 'Sent to the retailer to confirm stock', p_user_id);
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return (select jsonb_build_object('order_id', id, 'order_number', order_number, 'status', status, 'total', total, 'subtotal', subtotal,
                                    'discount', 0, 'delivery_fee', delivery_fee, 'handling_fee', 0, 'tip', 0, 'respond_by', respond_by)
            from public.orders where id = v_order_id);
end;
$$;

-- Retailer confirms an order as it is, or proposes changes. Reductions: [{"item_id", "quantity"}]
-- (0 removes the line, never more than ordered). Substitutes: [{"substitute_for", "product_id",
-- "quantity"}] from the shop's listing at its listed price. Prices never change.
create or replace function public.partner_review_order(p_order_id uuid, p_reductions jsonb default '[]', p_substitutes jsonb default '[]', p_note text default null)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_line record;
  v_item public.order_items%rowtype;
  v_changed boolean := false;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.can_work_store(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_order.status <> 'awaiting_confirmation' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  for v_line in select (e->>'item_id')::uuid as item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_reductions, '[]')) e loop
    select * into v_item from public.order_items where id = v_line.item_id and order_id = p_order_id for update;
    if not found or v_line.quantity is null or v_line.quantity < 0 or v_line.quantity >= v_item.quantity then
      raise exception 'INVALID_CHANGE' using errcode = 'P0001';
    end if;
    update public.inventory set reserved = greatest(0, reserved - (v_item.quantity - v_line.quantity))
     where store_id = v_order.store_id and product_id = v_item.product_id;
    update public.order_items
       set original_quantity = coalesce(original_quantity, quantity),
           change = case when v_line.quantity = 0 then 'removed' else 'reduced' end
     where id = v_item.id;
    perform public.set_line_amounts(v_item.id, v_line.quantity);
    v_changed := true;
  end loop;

  if jsonb_array_length(coalesce(p_substitutes, '[]')) > 0 then
    if exists (select 1 from jsonb_array_elements(p_substitutes) e
                where not exists (select 1 from public.order_items i where i.id = (e->>'substitute_for')::uuid and i.order_id = p_order_id and i.change is distinct from 'substitute')) then
      raise exception 'INVALID_CHANGE' using errcode = 'P0001';
    end if;
    perform public.add_order_lines(p_order_id, p_substitutes);
    v_changed := true;
  end if;

  if not v_changed then
    return public.release_confirmed_order(p_order_id, coalesce(p_note, 'Confirmed by the retailer'), auth.uid());
  end if;

  perform public.recompute_order_totals(p_order_id);
  if not exists (select 1 from public.order_items where order_id = p_order_id and quantity > 0) then
    perform public.cancel_order(p_order_id, auth.uid(), coalesce(p_note, 'The retailer could not supply these items'), false);
    return 'cancelled';
  end if;
  update public.orders set status = 'awaiting_customer', respond_by = now() + interval '2 hours' where id = p_order_id;
  perform public.append_order_event(p_order_id, 'awaiting_customer', coalesce(p_note, 'The retailer suggested changes'), auth.uid());
  return 'awaiting_customer';
end;
$$;

create or replace function public.partner_reject_order(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.can_work_store((select store_id from public.orders where id = p_order_id)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select status from public.orders where id = p_order_id) <> 'awaiting_confirmation' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.cancel_order(p_order_id, auth.uid(), coalesce(nullif(trim(p_reason), ''), 'The retailer could not take this order'), false);
end;
$$;

-- The customer accepts or declines a proposal (retailer changes or a bill built from a photo),
-- optionally switching between pay on delivery and online.
create or replace function public.respond_to_proposal(p_order_id uuid, p_accept boolean, p_payment_method public.payment_method default null)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_status public.order_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.user_id is distinct from auth.uid() then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_order.status <> 'awaiting_customer' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if not p_accept then
    perform public.cancel_order(p_order_id, auth.uid(), 'Declined by the customer', false);
    update public.photo_requests set status = 'declined' where order_id = p_order_id;
    return 'cancelled';
  end if;
  if p_payment_method is not null and p_payment_method <> v_order.payment_method then
    perform public.open_payment(p_order_id, p_payment_method);
  end if;
  -- Substitutes and reductions are now simply the order.
  update public.order_items set change = null, substitute_for = null where order_id = p_order_id and change = 'substitute';
  update public.photo_requests set status = 'accepted' where order_id = p_order_id;
  v_status := public.release_confirmed_order(p_order_id, 'Accepted by the customer', auth.uid());
  return v_status;
end;
$$;

-- Retailers who deliver themselves move their orders on, and record how a pay-on-delivery order
-- was paid when they hand it over.
create or replace function public.partner_advance_order(p_order_id uuid, p_status public.order_status, p_collected_via text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not public.is_store_member(v_order.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  -- With RATION delivery, a RATION rider takes over once the order is ready.
  if v_store.delivery_mode = 'ration' and public.order_status_step(p_status) > public.order_status_step('ready') then
    raise exception 'RATION_DELIVERS' using errcode = 'P0001';
  end if;
  if public.order_status_step(p_status) is distinct from public.order_status_step(v_order.status) + 1 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status = 'delivered' then
    perform public.record_collection(p_order_id, p_collected_via);
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), null);
end;
$$;

-- What a retailer sees for one of its orders, including who to deliver to.
create or replace function public.partner_order_contact(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.can_work_store(o.store_id) then jsonb_build_object(
    'name', coalesce(o.address_snapshot->>'recipient_name', p.full_name),
    'phone', coalesce(o.address_snapshot->>'recipient_phone', p.phone),
    'business', o.business_snapshot
  ) end
  from public.orders o join public.profiles p on p.id = o.user_id
  where o.id = p_order_id;
$$;

-- Retailer listing: stock and selling price (never above MRP, enforced by inventory_check_price).
-- p_price null = the suggested price (RATION's price from MRP).
create or replace function public.partner_set_listing(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price bigint default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current integer;
begin
  if not public.is_store_member(p_store_id) and not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override) values (p_store_id, p_product_id, 0, p_price)
  on conflict (store_id, product_id) do update set price_override = excluded.price_override, updated_at = now();
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  if p_quantity <> v_current then
    perform public.apply_stock_change(p_store_id, p_product_id, p_quantity - v_current, 'count', null, 'Retailer listing update');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Photo orders
-- ---------------------------------------------------------------------------
create table public.photo_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  channel text not null check (channel in ('ten_min', 'two_day', 'b2b')),
  address_id uuid references public.addresses (id) on delete set null,
  image_paths text[] not null check (cardinality(image_paths) between 1 and 5),
  note text,
  payment_method public.payment_method not null default 'cod',
  slot_start timestamptz,
  status text not null default 'pending' check (status in ('pending', 'billed', 'accepted', 'declined', 'cancelled', 'expired')),
  order_id uuid references public.orders (id),
  handled_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index photo_requests_queue_idx on public.photo_requests (store_id, status, created_at);
create trigger photo_requests_set_updated_at before update on public.photo_requests for each row execute function public.set_updated_at();
alter table public.photo_requests enable row level security;
create policy "photo_requests owner read" on public.photo_requests for select using (user_id = auth.uid());
create policy "photo_requests workers read" on public.photo_requests for select using (public.can_work_store(store_id));
alter table public.orders add constraint orders_photo_request_fk foreign key (photo_request_id) references public.photo_requests (id);

create or replace function public.create_photo_request(p_store_id uuid, p_address_id uuid, p_paths text[], p_note text default null, p_payment_method public.payment_method default 'cod', p_slot_start timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_channel text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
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

create or replace function public.cancel_photo_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.photo_requests set status = 'cancelled' where id = p_request_id and user_id = auth.uid() and status = 'pending';
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- Turns a photo request into an order for the customer to accept: from items picked off the
-- listing, or (retailers only) from the total and a photo of the retailer's own bill.
create or replace function public.bill_photo_request(p_request_id uuid, p_items jsonb default null, p_total bigint default null, p_bill_path text default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.photo_requests%rowtype;
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_slot_start timestamptz;
  v_slot_end timestamptz;
  v_order_id uuid;
begin
  select * into v_req from public.photo_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.can_work_store(v_req.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_req.store_id;
  select * into v_address from public.addresses where id = v_req.address_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_items is null and (p_total is null or p_total <= 0 or p_bill_path is null or v_req.channel <> 'b2b') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- 2-day: the slot asked for, or the next one with room if it has filled up meanwhile.
  if v_req.channel = 'two_day' then
    select a.slot_start, a.slot_end into v_slot_start, v_slot_end from public.available_slots(v_req.store_id) a
     where a.remaining > 0 order by (a.slot_start = v_req.slot_start) desc, a.slot_start limit 1;
    if v_slot_start is null then
      raise exception 'SLOT_FULL' using errcode = 'P0001';
    end if;
  end if;

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note,
                             business_snapshot, respond_by, photo_request_id, bill_photo_path, slot_start, slot_end, promised_at)
  values (v_req.user_id, v_req.store_id, to_jsonb(v_address) - 'location', 'awaiting_customer', v_req.payment_method,
          coalesce(case when p_items is null then p_total end, 0), 0, v_req.note,
          (select jsonb_build_object('business_name', b.business_name, 'gstin', b.gstin) from public.business_profiles b where b.user_id = v_req.user_id and v_req.channel = 'b2b'),
          now() + interval '2 hours', v_req.id, case when p_items is null then p_bill_path end,
          v_slot_start, v_slot_end, v_slot_end)
  returning id into v_order_id;
  if p_items is not null then
    perform public.add_order_lines(v_order_id, p_items);
  end if;
  perform public.recompute_order_totals(v_order_id);
  perform public.open_payment(v_order_id, v_req.payment_method);
  update public.photo_requests set status = 'billed', order_id = v_order_id, handled_by = auth.uid() where id = p_request_id;
  perform public.append_order_event(v_order_id, 'awaiting_customer', coalesce(p_note, 'Bill ready from your photo'), auth.uid());
  return v_order_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cash / UPI collection and reconciliation
-- ---------------------------------------------------------------------------
create or replace function public.record_collection(p_order_id uuid, p_via text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.payments where order_id = p_order_id and provider = 'cod' and amount > 0) then
    if p_via is null or p_via not in ('cash', 'upi') then
      raise exception 'COLLECTION_REQUIRED' using errcode = 'P0001';
    end if;
    update public.payments set collected_via = p_via, collected_by = auth.uid(), collected_at = now()
     where order_id = p_order_id and provider = 'cod';
  end if;
end;
$$;

-- Rider hands over the order: records cash or UPI for pay-on-delivery orders, then delivers.
create or replace function public.rider_complete_delivery(p_order_id uuid, p_collected_via text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id and rider_id = auth.uid() and status = 'out_for_delivery') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.record_collection(p_order_id, p_collected_via);
  perform public.advance_order(p_order_id, 'delivered', auth.uid(), p_note);
end;
$$;

-- Pay-on-delivery orders must be delivered through rider_complete_delivery (or
-- partner_advance_order), which records how the customer paid.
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
    perform public.record_collection(p_order_id, null);
  end if;
  perform public.advance_order(p_order_id, p_status, auth.uid(), p_note);
end;
$$;

create table public.cash_handovers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  rider_id uuid not null references public.profiles (id),
  amount bigint not null check (amount > 0),
  received_by uuid references public.profiles (id),
  note text,
  created_at timestamptz not null default now()
);
create index cash_handovers_day_idx on public.cash_handovers (store_id, created_at);
alter table public.cash_handovers enable row level security;
create policy "cash_handovers staff read" on public.cash_handovers for select using (public.is_staff() or rider_id = auth.uid());

create or replace function public.staff_record_handover(p_store_id uuid, p_rider_id uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note)
  values (p_store_id, p_rider_id, p_amount, auth.uid(), nullif(trim(p_note), '')) returning id into v_id;
  return v_id;
end;
$$;

-- One day (India time) per rider at a location: cash and UPI collected on delivery, cash handed
-- over, and what is still with the rider.
create or replace function public.cash_reconciliation(p_day date default null, p_store_id uuid default null)
returns table (rider_id uuid, rider_name text, rider_phone text, orders integer, cash_collected bigint, upi_collected bigint, cash_handed_over bigint, cash_due bigint)
language sql
stable
security definer
set search_path = public
as $$
  with d as (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) as day),
  coll as (
    select p.collected_by as rider_id, count(*)::integer as orders,
           coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0)::bigint as cash,
           coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0)::bigint as upi
      from public.payments p join public.orders o on o.id = p.order_id, d
     where p.provider = 'cod' and p.collected_at is not null
       and (p.collected_at at time zone 'Asia/Kolkata')::date = d.day
       and (p_store_id is null or o.store_id = p_store_id)
     group by p.collected_by
  ),
  hand as (
    select h.rider_id, sum(h.amount)::bigint as amount
      from public.cash_handovers h, d
     where (h.created_at at time zone 'Asia/Kolkata')::date = d.day and (p_store_id is null or h.store_id = p_store_id)
     group by h.rider_id
  )
  select r.id, r.full_name, r.phone, coalesce(c.orders, 0), coalesce(c.cash, 0), coalesce(c.upi, 0), coalesce(h.amount, 0),
         coalesce(c.cash, 0) - coalesce(h.amount, 0)
    from public.profiles r
    left join coll c on c.rider_id = r.id
    left join hand h on h.rider_id = r.id
   where public.is_staff() and (c.rider_id is not null or h.rider_id is not null)
   order by r.full_name;
$$;

-- ---------------------------------------------------------------------------
-- Customers may cancel while waiting for the retailer or reviewing changes (body as in 0011
-- otherwise); a declined bill closes its photo request.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id uuid, p_actor uuid, p_reason text, p_by_customer boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_amount bigint;
  v_refund_online bigint := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.user_id <> p_actor then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.status not in ('awaiting_confirmation', 'awaiting_customer', 'pending_payment', 'placed', 'accepted') then
    raise exception 'ORDER_ALREADY_PACKED' using errcode = 'P0001';
  end if;

  update public.inventory i
     set reserved = greatest(0, i.reserved - oi.quantity)
    from public.order_items oi
   where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;

  update public.coupons c set used_count = greatest(0, c.used_count - 1)
   where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
  delete from public.coupon_redemptions where order_id = p_order_id;

  for v_payment in select * from public.payments where order_id = p_order_id and status in ('captured', 'partially_refunded') order by created_at for update loop
    if v_payment.provider = 'wallet' then
      update public.profiles set wallet_balance = wallet_balance + v_payment.amount where id = v_order.user_id;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_order.user_id, v_payment.amount, 'refund', p_order_id, 'Order cancelled');
      update public.payments set status = 'refunded' where id = v_payment.id;
    elsif v_payment.provider = 'razorpay' and v_payment.provider_payment_id is not null then
      v_amount := public.refundable_amount(v_payment.id);
      if v_amount > 0 then
        perform public.queue_refund(v_payment.id, v_amount, coalesce(p_reason, 'Order cancelled'));
        v_refund_online := v_refund_online + v_amount;
      end if;
    end if;
  end loop;
  -- An unpaid online order: its open payment attempt will never complete now.
  update public.payments set status = 'failed' where order_id = p_order_id and provider = 'razorpay' and status = 'created';

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_order_id;
  update public.photo_requests set status = 'declined' where order_id = p_order_id and status = 'billed';
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online);
end;
$$;

-- ---------------------------------------------------------------------------
-- Deadlines. Payment after confirmation is due by respond_by (2 hours) rather than 30 minutes
-- after the order was created (bodies as in 0011 otherwise).
-- ---------------------------------------------------------------------------
create or replace function public.stale_unpaid_orders(p_minutes integer default 30, p_limit integer default 20)
returns table (order_id uuid, provider_order_id text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, (select p.provider_order_id from public.payments p where p.order_id = o.id and p.provider = 'razorpay' and p.provider_order_id is not null order by p.created_at limit 1), o.created_at
    from public.orders o
   where o.status = 'pending_payment' and coalesce(o.respond_by, o.created_at + make_interval(mins => p_minutes)) < now()
   order by o.created_at
   limit p_limit;
$$;

create or replace function public.expire_unpaid_orders(p_minutes integer default 30)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select o.id from public.orders o
     where o.status = 'pending_payment'
       and ((coalesce(o.respond_by, o.created_at + make_interval(mins => p_minutes)) < now()
             and not exists (select 1 from public.payments p where p.order_id = o.id and p.provider_order_id is not null))
            or coalesce(o.respond_by, o.created_at) < now() - interval '24 hours')
  loop
    if public.expire_unpaid_order(v_id) then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

-- Retailers that do not answer in time, proposals the customer leaves, and photos nobody billed.
create or replace function public.expire_proposals()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_count integer := 0;
begin
  for v_order in
    select id, status from public.orders
     where status in ('awaiting_confirmation', 'awaiting_customer') and respond_by < now()
     order by respond_by limit 200
  loop
    perform public.cancel_order(v_order.id, null,
      case when v_order.status = 'awaiting_confirmation' then 'The retailer did not confirm in time' else 'The changes were not accepted in time' end, false);
    v_count := v_count + 1;
  end loop;
  update public.photo_requests set status = 'expired' where status = 'pending' and created_at < now() - interval '12 hours';
  return v_count;
end;
$$;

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
  return 'scheduled';
end;
$$;
select public.schedule_background_jobs();

-- ---------------------------------------------------------------------------
-- New B2B orders alert the retailer, and bills built from a photo alert the customer:
-- notify-order receives these inserts too.
-- ---------------------------------------------------------------------------
create or replace function public.orders_notify_insert_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
begin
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
create trigger orders_notify_insert after insert on public.orders
  for each row when (new.status in ('awaiting_confirmation', 'awaiting_customer')) execute function public.orders_notify_insert_trigger();

-- ---------------------------------------------------------------------------
-- Photos: private bucket order-photos. Customers upload under <their user id>/; retailers upload
-- their own bills under bills/<store id>/. Executives of the location can read a request's photos;
-- customers can read the bill photo on their order.
-- ---------------------------------------------------------------------------
create or replace function public.order_photo_access(p_name text, p_write boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
begin
  if auth.uid() is null then
    return false;
  end if;
  if v_parts[1] = auth.uid()::text then
    return true;
  end if;
  if v_parts[1] = 'bills' and v_parts[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and public.can_work_store(v_parts[2]::uuid) then
    return true;
  end if;
  if p_write then
    return false;
  end if;
  return exists (select 1 from public.photo_requests r where p_name = any (r.image_paths) and public.can_work_store(r.store_id))
      or exists (select 1 from public.orders o where o.bill_photo_path = p_name and o.user_id = auth.uid());
end;
$$;

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; order-photos bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('order-photos', 'order-photos', false, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'image/heic'])
  on conflict (id) do update set public = false;
  execute $p$create policy "order photos read" on storage.objects for select to authenticated using (bucket_id = 'order-photos' and public.order_photo_access(name, false))$p$;
  execute $p$create policy "order photos upload" on storage.objects for insert to authenticated with check (bucket_id = 'order-photos' and public.order_photo_access(name, true))$p$;
end $$;

-- ---------------------------------------------------------------------------
-- HQ: link a retailer's staff to their shop (they log in to the app or website once first).
-- ---------------------------------------------------------------------------
create or replace function public.admin_add_store_member(p_store_id uuid, p_phone text, p_role text default 'staff')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select * into v_user from public.profiles where phone = v_digits;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
    raise exception 'NOT_A_RETAILER' using errcode = 'P0001';
  end if;
  if v_user.role in ('admin', 'store_staff', 'rider') then
    raise exception 'ROLE_CONFLICT' using errcode = 'P0001';
  end if;
  update public.profiles set role = 'partner' where id = v_user.id;
  insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, coalesce(p_role, 'staff'))
  on conflict (store_id, user_id) do update set role = excluded.role;
  return v_user.id;
end;
$$;

-- B2B shops near a point, nearest first.
create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql
stable
as $$
  select s.id, s.name, s.code, s.address, s.is_open, s.delivery_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and public.location_serves(s, p_lat, p_lng)
   order by 11;
$$;

-- ---------------------------------------------------------------------------
-- Grants: internal helpers for the service role only; the rest check the caller themselves.
-- ---------------------------------------------------------------------------
revoke execute on function public.set_line_amounts(uuid, integer) from public, anon, authenticated;
revoke execute on function public.add_order_lines(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.recompute_order_totals(uuid) from public, anon, authenticated;
revoke execute on function public.open_payment(uuid, public.payment_method) from public, anon, authenticated;
revoke execute on function public.release_confirmed_order(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint) from public, anon, authenticated;
revoke execute on function public.record_collection(uuid, text) from public, anon, authenticated;
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.stale_unpaid_orders(integer, integer) from public, anon, authenticated;
revoke execute on function public.expire_unpaid_orders(integer) from public, anon, authenticated;
revoke execute on function public.expire_proposals() from public, anon, authenticated;
revoke execute on function public.schedule_background_jobs() from public, anon, authenticated;
revoke execute on function public.orders_notify_insert_trigger() from public, anon, authenticated;
revoke execute on function public.partner_review_order(uuid, jsonb, jsonb, text) from public, anon;
revoke execute on function public.partner_reject_order(uuid, text) from public, anon;
revoke execute on function public.respond_to_proposal(uuid, boolean, public.payment_method) from public, anon;
revoke execute on function public.partner_advance_order(uuid, public.order_status, text) from public, anon;
revoke execute on function public.partner_set_listing(uuid, uuid, integer, bigint) from public, anon;
revoke execute on function public.create_photo_request(uuid, uuid, text[], text, public.payment_method, timestamptz) from public, anon;
revoke execute on function public.cancel_photo_request(uuid) from public, anon;
revoke execute on function public.bill_photo_request(uuid, jsonb, bigint, text, text) from public, anon;
revoke execute on function public.rider_complete_delivery(uuid, text, text) from public, anon;
revoke execute on function public.staff_record_handover(uuid, uuid, bigint, text) from public, anon;
revoke execute on function public.admin_add_store_member(uuid, text, text) from public, anon;
