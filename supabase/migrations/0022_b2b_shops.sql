-- B2B shops run their own stock, and come in two kinds:
--   order_mode 'auto'   stock is kept up to date in RATION: customers see only what is in stock and
--                       in-stock orders are accepted at once (stock is held straight away);
--   order_mode 'review' stock is not kept in RATION: customers see the shop's listed products
--                       without quantities, and every order waits for the shop to check it
--                       (3 hours by default, then it is cancelled).
-- Shops also add their own items, which only ever appear in their shop.

alter table public.stores add column order_mode text not null default 'review' check (order_mode in ('auto', 'review'));
alter table public.stores alter column confirm_minutes set default 180;
update public.stores set confirm_minutes = 180 where kind = 'retailer';

-- Whether the product is offered at the location (a shop can take a product off its list
-- without losing its stock record). RATION locations keep everything listed.
alter table public.inventory add column listed boolean not null default true;

-- What customers may order: the free stock, or for a shop that reviews every order, any listed
-- product (999 = "available, the shop confirms").
create or replace function public.available(i public.inventory)
returns integer language sql stable security definer set search_path = public as $$
  select case
           when not i.listed then 0
           when s.kind = 'retailer' and s.order_mode = 'review' then 999
           else greatest(0, i.quantity - i.reserved)
         end
    from public.stores s where s.id = i.store_id;
$$;

create or replace function public.search_products(p_store_id uuid, p_query text, p_limit integer default 40)
returns table (id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean, category_id uuid, brand_name text, available integer, orderable boolean, rank real)
language sql stable as $$
  with q as (
    select trim(p_query) as raw, websearch_to_tsquery('simple', trim(p_query)) as tsq
  )
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         public.available(i) as available,
         p.orderable,
         (ts_rank(p.search_text, q.tsq) + extensions.similarity(p.name, q.raw)
          + case when b.name ilike q.raw || '%' then 0.3 else 0 end)::real as rank
  from public.products p
  join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
  left join public.brands b on b.id = p.brand_id
  cross join q
  where p.is_active and i.listed
    and (p.search_text @@ q.tsq or p.name operator(extensions.%) q.raw or p.name ilike '%' || q.raw || '%'
         or b.name ilike '%' || q.raw || '%')
  order by rank desc, p.name
  limit p_limit;
$$;

-- Order lines: a shop that reviews every order needs the product listed (no stock is held);
-- everywhere else the free stock must cover the quantity, and it is held for the order.
create or replace function public.add_order_lines(p_order_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype := (select s from public.stores s join public.orders o on o.store_id = s.id where o.id = p_order_id);
  v_review boolean := v_store.kind = 'retailer' and v_store.order_mode = 'review';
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
    select * into v_inv from public.inventory where store_id = v_store.id and product_id = v_item.product_id for update;
    if not found or not v_inv.listed or (not v_review and (v_inv.quantity - v_inv.reserved) < v_item.quantity) then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = 'P0001';
    end if;
    v_price := coalesce(v_inv.price_override, v_product.price);
    if not v_review then
      update public.inventory set reserved = reserved + v_item.quantity where store_id = v_store.id and product_id = v_item.product_id;
    end if;
    insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total, change, substitute_for)
    values (p_order_id, v_product.id, v_product.name, v_product.unit_label, v_product.images[1], v_item.quantity, v_price, v_product.mrp,
            v_price * v_item.quantity, case when v_item.substitute_for is not null then 'substitute' end, v_item.substitute_for);
  end loop;
end;
$$;

-- A shop with stock in RATION accepts in-stock orders at once; one that reviews orders gets
-- confirm_minutes (3 hours by default) to check them.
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

-- The shop hears about orders it did not have to confirm too: accepted at once (pay on delivery),
-- or once an online payment arrives.
drop trigger orders_notify_insert on public.orders;
create trigger orders_notify_insert after insert on public.orders for each row
  when (new.status in ('awaiting_confirmation', 'awaiting_customer') or (new.status = 'placed' and new.business_snapshot is not null))
  execute function public.orders_notify_insert_trigger();

drop function public.b2b_retailers(double precision, double precision);
create function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, s.is_open, s.delivery_mode, s.order_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and public.location_serves(s, p_lat, p_lng)
   order by 12;
$$;

-- ---------------------------------------------------------------------------
-- The shop's listing: stock, price and whether each product is offered
-- ---------------------------------------------------------------------------
drop function public.partner_set_listing(uuid, uuid, integer, bigint);
create function public.partner_set_listing(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price bigint default null, p_listed boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current integer;
  v_owner uuid := (select owner_store_id from public.products where id = p_product_id);
begin
  if not public.is_store_member(p_store_id) and not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) <> 'retailer' then
    raise exception 'NOT_A_RETAILER' using errcode = 'P0001';
  end if;
  if v_owner is not null and v_owner <> p_store_id then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override, listed) values (p_store_id, p_product_id, 0, p_price, coalesce(p_listed, true))
  on conflict (store_id, product_id) do update set price_override = excluded.price_override, listed = excluded.listed, updated_at = now();
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  if p_quantity <> v_current then
    perform public.apply_stock_change(p_store_id, p_product_id, p_quantity - v_current, 'count', null, 'Retailer listing update');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shop-only items
-- ---------------------------------------------------------------------------
alter table public.products
  add column owner_store_id uuid references public.stores (id) on delete cascade,
  add column admin_hidden boolean not null default false;
create index products_owner_store_idx on public.products (owner_store_id) where owner_store_id is not null;

-- A shop's own item is stocked only at that shop.
create or replace function public.inventory_owner_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid := (select owner_store_id from public.products where id = new.product_id);
begin
  if v_owner is not null and v_owner <> new.store_id then
    raise exception 'SHOP_ITEM' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger inventory_owner_check before insert or update of product_id, store_id on public.inventory
  for each row execute function public.inventory_owner_check();

-- Name, unit, shelf (subcategory), MRP, selling price and GST; it is live at once. Opening stock
-- matters only for shops that keep stock in RATION.
create or replace function public.partner_add_item(
  p_store_id uuid,
  p_name text,
  p_unit_label text,
  p_category_id uuid,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_quantity integer default 0,
  p_description text default null,
  p_hsn_code text default null,
  p_is_veg boolean default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_id uuid;
  v_base text;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind <> 'retailer' or not (public.is_store_member(p_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null
     or not exists (select 1 from public.categories where id = p_category_id) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 12, 18, 28) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  v_base := trim(both '-' from regexp_replace(lower(v_store.code || '-' || trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g'));
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate, hsn_code, is_veg, owner_store_id)
  values (p_category_id, trim(p_name), v_base || '-' || substr(md5(random()::text), 1, 6), nullif(trim(p_description), ''), trim(p_unit_label),
          p_mrp, p_price, coalesce(p_tax_rate, 0), nullif(trim(p_hsn_code), ''), p_is_veg, p_store_id)
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_id, 0);
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (shop item)');
  end if;
  return v_id;
end;
$$;

-- The shop edits its own item; hiding it takes it off the shop. An item an admin has hidden stays
-- hidden until an admin shows it again.
create or replace function public.partner_update_item(
  p_product_id uuid,
  p_name text,
  p_unit_label text,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_description text default null,
  p_active boolean default true
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_product public.products%rowtype;
begin
  select * into v_product from public.products where id = p_product_id for update;
  if not found or v_product.owner_store_id is null or not (public.is_store_member(v_product.owner_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 12, 18, 28) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_active and v_product.admin_hidden and not public.is_admin() then
    raise exception 'HIDDEN_BY_RATION' using errcode = 'P0001';
  end if;
  update public.products
     set name = trim(p_name), unit_label = trim(p_unit_label), mrp = p_mrp, price = p_price, tax_rate = coalesce(p_tax_rate, 0),
         description = nullif(trim(p_description), ''), is_active = coalesce(p_active, true)
   where id = p_product_id;
end;
$$;

-- Admins hide (or show again) a shop's item.
create or replace function public.admin_hide_shop_item(p_product_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.products set admin_hidden = p_hidden, is_active = not p_hidden where id = p_product_id and owner_store_id is not null;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
end;
$$;

-- A shop may see its own hidden items (to edit them); everyone else sees active products only.
drop policy "products public read" on public.products;
create policy "products public read" on public.products for select
  using (is_active or public.is_staff() or (owner_store_id is not null and public.is_store_member(owner_store_id)));
