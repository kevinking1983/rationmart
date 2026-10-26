-- B2B shop tools: every shop starts with RATION's catalogue at RATION's prices and trims it to its
-- own range; bulk edits and a CSV import for its listing; its own stock register; shop settings;
-- the owner manages the shop's staff; a dashboard. Admins can do all of it for any shop.

-- 1. The catalogue as a shop's starting listing ------------------------------------------------

-- Every active RATION catalogue product the shop does not have yet: offered, no stock, RATION's
-- price (price_override null follows the catalogue price until the shop sets its own).
create or replace function public.fill_shop_catalogue(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_added integer;
begin
  insert into public.inventory (store_id, product_id, quantity, listed)
  select p_store_id, p.id, 0, true
    from public.products p
   where p.owner_store_id is null and p.is_active
     and not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p.id)
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke execute on function public.fill_shop_catalogue(uuid) from public, anon, authenticated;

create or replace function public.stores_fill_catalogue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'retailer' and (tg_op = 'INSERT' or old.kind is distinct from 'retailer') then
    perform public.fill_shop_catalogue(new.id);
  end if;
  return null;
end;
$$;
create trigger stores_fill_catalogue after insert or update of kind on public.stores
  for each row execute function public.stores_fill_catalogue();

-- The shop adds what it does not have yet (new catalogue products, or ones it removed before).
create or replace function public.partner_fill_catalogue(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.fill_shop_catalogue(p_store_id);
end;
$$;

-- Shops that exist already get the catalogue too; what they listed stays as it is.
do $$ begin perform public.fill_shop_catalogue(id) from public.stores where kind = 'retailer'; end $$;

-- 2. Bulk edits on the listing -------------------------------------------------------------------

-- p_action: offer, stop (stop offering), remove (off the listing; own items are retired),
-- price_ration (back to RATION's price), price_off_mrp (p_value % below MRP), price_vs_ration
-- (p_value % above or below RATION's price, never above MRP), stock (set to p_value).
-- Prices round to whole rupees. Returns {changed, skipped}: a product open orders hold is not
-- removed, and percentage prices skip the shop's own items (they have no RATION price).
create or replace function public.partner_bulk_update(p_store_id uuid, p_product_ids uuid[], p_action text, p_value numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_changed integer := 0;
  v_skipped integer := 0;
  v_price bigint;
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_action not in ('offer', 'stop', 'remove', 'price_ration', 'price_off_mrp', 'price_vs_ration', 'stock')
     or (p_action = 'price_off_mrp' and (p_value is null or p_value < 0 or p_value >= 100))
     or (p_action = 'price_vs_ration' and (p_value is null or p_value <= -100 or p_value > 1000))
     or (p_action = 'stock' and (p_value is null or p_value < 0 or p_value <> trunc(p_value))) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(array_length(p_product_ids, 1), 0) > 5000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;

  for v_row in
    select i.product_id, i.quantity, i.reserved, p.mrp, p.price, p.owner_store_id
      from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and i.product_id = any (p_product_ids)
     for update of i
  loop
    if p_action = 'offer' then
      update public.inventory set listed = true where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action = 'stop' then
      update public.inventory set listed = false where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action = 'remove' then
      if v_row.reserved > 0 then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if v_row.quantity > 0 then
        perform public.apply_stock_change(p_store_id, v_row.product_id, -v_row.quantity, 'adjustment', null, 'Removed from the shop', null, true);
      end if;
      delete from public.inventory where store_id = p_store_id and product_id = v_row.product_id;
      if v_row.owner_store_id = p_store_id then
        update public.products set is_active = false where id = v_row.product_id;
      end if;
    elsif p_action = 'price_ration' then
      if v_row.owner_store_id is not null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      update public.inventory set price_override = null where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action in ('price_off_mrp', 'price_vs_ration') then
      if v_row.owner_store_id is not null and p_action = 'price_vs_ration' then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_price := round(case when p_action = 'price_off_mrp' then v_row.mrp * (100 - p_value) else v_row.price * (100 + p_value) end / 10000.0) * 100;
      v_price := least(v_row.mrp, greatest(100, v_price));
      if v_row.owner_store_id = p_store_id then
        update public.products set price = v_price where id = v_row.product_id;
      else
        update public.inventory set price_override = v_price where store_id = p_store_id and product_id = v_row.product_id;
      end if;
    elsif p_action = 'stock' then
      if p_value::integer <> v_row.quantity then
        perform public.apply_stock_change(p_store_id, v_row.product_id, p_value::integer - v_row.quantity, 'count', null, 'Bulk stock update', null, true);
      end if;
    end if;
    v_changed := v_changed + 1;
  end loop;
  return jsonb_build_object('changed', v_changed, 'skipped', v_skipped);
end;
$$;

-- 3. CSV import ----------------------------------------------------------------------------------

-- Rows: {line, product_id, price (paise; null = RATION's price), stock (null = unchanged),
-- offered (null = unchanged)}. Products not in the listing yet are added (RATION catalogue or the
-- shop's own items). Each row stands alone: a bad row is reported and the rest still apply.
create or replace function public.partner_import_listing(p_store_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_price bigint;
  v_stock integer;
  v_added integer := 0;
  v_updated integer := 0;
  v_errors jsonb := '[]';
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    begin
      select * into v_product from public.products where id = (v_row->>'product_id')::uuid;
      if not found or (v_product.owner_store_id is not null and v_product.owner_store_id <> p_store_id) then
        raise exception 'UNKNOWN_PRODUCT';
      end if;
      v_price := nullif(v_row->>'price', '')::bigint;
      if v_price is not null and (v_price <= 0 or v_price > v_product.mrp) then
        raise exception 'PRICE_ABOVE_MRP';
      end if;
      v_stock := nullif(v_row->>'stock', '')::integer;
      if v_stock is not null and v_stock < 0 then
        raise exception 'INVALID_QUANTITY';
      end if;
      select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_product.id for update;
      if not found then
        if not v_product.is_active and v_product.owner_store_id is null then
          raise exception 'UNKNOWN_PRODUCT';
        end if;
        insert into public.inventory (store_id, product_id, quantity, listed) values (p_store_id, v_product.id, 0, coalesce((v_row->>'offered')::boolean, true))
        returning * into v_inv;
        v_added := v_added + 1;
      else
        v_updated := v_updated + 1;
      end if;
      if v_product.owner_store_id is not null then
        -- the shop's own item: its price is the item's own price, and empty keeps it
        if v_price is not null then
          update public.products set price = v_price where id = v_product.id;
        end if;
        update public.inventory set listed = coalesce((v_row->>'offered')::boolean, listed) where store_id = p_store_id and product_id = v_product.id;
      else
        update public.inventory set price_override = v_price, listed = coalesce((v_row->>'offered')::boolean, listed)
         where store_id = p_store_id and product_id = v_product.id;
      end if;
      if v_stock is not null and v_stock <> v_inv.quantity then
        perform public.apply_stock_change(p_store_id, v_product.id, v_stock - v_inv.quantity, 'count', null, 'CSV import', null, true);
      end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('line', v_row->'line', 'error', split_part(sqlerrm, ':', 1));
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'errors', v_errors);
end;
$$;

-- 4. Stock: shops keep their own register; nobody is asked for a reason ------------------------

-- Admins at any location, and a shop's owner and staff at their shop. Changes always apply (never
-- below 0); the console says when open orders now hold more than is left.
CREATE OR REPLACE FUNCTION public.staff_record_stock(p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text DEFAULT NULL::text, p_reference text DEFAULT NULL::text, p_unit_cost bigint DEFAULT NULL::bigint, p_force boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not (public.is_admin() or (v_kind = 'retailer' and public.is_store_member(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_kind is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select owner_store_id from public.products where id = p_product_id) is distinct from null
     and (select owner_store_id from public.products where id = p_product_id) <> p_store_id then
    raise exception 'SHOP_ITEM' using errcode = 'P0001';
  end if;
  return public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end, true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_count_stock(p_store_id uuid, p_product_id uuid, p_counted integer, p_note text DEFAULT NULL::text, p_force boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_current integer;
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not (public.is_admin() or (v_kind = 'retailer' and public.is_store_member(p_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if (select owner_store_id from public.products where id = p_product_id) is distinct from null
     and (select owner_store_id from public.products where id = p_product_id) <> p_store_id then
    raise exception 'SHOP_ITEM' using errcode = 'P0001';
  end if;
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  return public.apply_stock_change(p_store_id, p_product_id, p_counted - coalesce(v_current, 0), 'count', null, coalesce(p_note, 'Stock count'), null, true);
end;
$function$;

-- The listing's stock box applies too (it used to refuse going below what open orders hold).
CREATE OR REPLACE FUNCTION public.partner_set_listing(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price bigint DEFAULT NULL::bigint, p_listed boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    perform public.apply_stock_change(p_store_id, p_product_id, p_quantity - v_current, 'count', null, 'Listing update', null, true);
  end if;
end;
$function$;

-- 5. Shop settings -------------------------------------------------------------------------------

-- The shop: open or closed, minimum order, contact number, GSTIN. Admins also: how orders are
-- taken (order_mode, confirm_minutes) and who delivers (delivery_mode). Keys left out stay as they are.
create or replace function public.partner_update_shop(p_store_id uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_phone text;
begin
  select * into v_store from public.stores where id = p_store_id for update;
  if not found or v_store.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p_settings ?| array['order_mode', 'confirm_minutes', 'delivery_mode']) and not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = 'P0001';
  end if;
  if p_settings ? 'contact_phone' then
    v_phone := nullif(regexp_replace(coalesce(p_settings->>'contact_phone', ''), '\D', '', 'g'), '');
    if v_phone is not null and length(v_phone) = 10 then
      v_phone := '91' || v_phone;
    end if;
    if v_phone is not null and v_phone !~ '^91[6-9][0-9]{9}$' then
      raise exception 'INVALID_PHONE' using errcode = 'P0001';
    end if;
  end if;
  if (p_settings ? 'min_order_amount') and coalesce((p_settings->>'min_order_amount')::bigint, -1) < 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.stores set
    is_open = case when p_settings ? 'is_open' then coalesce((p_settings->>'is_open')::boolean, is_open) else is_open end,
    min_order_amount = case when p_settings ? 'min_order_amount' then (p_settings->>'min_order_amount')::bigint else min_order_amount end,
    contact_phone = case when p_settings ? 'contact_phone' then v_phone else contact_phone end,
    gstin = case when p_settings ? 'gstin' then nullif(upper(trim(p_settings->>'gstin')), '') else gstin end,
    order_mode = case when p_settings ? 'order_mode' then p_settings->>'order_mode' else order_mode end,
    confirm_minutes = case when p_settings ? 'confirm_minutes' then (p_settings->>'confirm_minutes')::integer else confirm_minutes end,
    delivery_mode = case when p_settings ? 'delivery_mode' then p_settings->>'delivery_mode' else delivery_mode end
  where id = p_store_id;
end;
$$;

-- 6. The shop's team -----------------------------------------------------------------------------

-- Called by the add-person edge function (service role) once the login exists: a shop's owner adds
-- staff to their shop. Only ordinary accounts (or people already working for a shop) can be added.
create or replace function public.partner_add_staff(p_actor uuid, p_phone text, p_name text, p_store_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user public.profiles%rowtype;
begin
  if not exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
                  where m.store_id = p_store_id and m.user_id = p_actor and m.role = 'owner' and s.kind = 'retailer')
     and not ((select role from public.profiles where id = p_actor) = 'admin' and (select kind from public.stores where id = p_store_id) = 'retailer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_phone !~ '^91[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  select * into v_user from public.profiles where phone = v_phone;
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_user.role not in ('customer', 'partner') then
    raise exception 'ALREADY_HAS_ROLE:%', v_user.role using errcode = 'P0001';
  end if;
  update public.profiles set role = 'partner', full_name = coalesce(nullif(trim(p_name), ''), full_name) where id = v_user.id;
  -- an owner stays an owner
  insert into public.store_members (store_id, user_id, role) values (p_store_id, v_user.id, 'staff')
  on conflict (store_id, user_id) do update set role = case when store_members.role = 'owner' then 'owner' else 'staff' end;
  insert into public.invites (phone, note, created_by)
  values (v_phone, coalesce('Added by a shop: ' || nullif(trim(p_name), ''), 'Added by a shop'), p_actor)
  on conflict (phone) do nothing;
  return v_user.id;
end;
$$;
revoke execute on function public.partner_add_staff(uuid, text, text, uuid) from public, anon, authenticated;

-- The owner removes staff (not owners, not themselves); admins remove anyone. Someone who no longer
-- works for any shop becomes an ordinary account again.
create or replace function public.partner_remove_member(p_store_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := (select role from public.store_members where store_id = p_store_id and user_id = p_user_id);
begin
  if v_role is null or v_role not in ('owner', 'staff') then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_admin()
     and not (v_role = 'staff' and p_user_id <> auth.uid()
              and exists (select 1 from public.store_members where store_id = p_store_id and user_id = auth.uid() and role = 'owner')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.store_members where store_id = p_store_id and user_id = p_user_id;
  if not exists (select 1 from public.store_members where user_id = p_user_id and role in ('owner', 'staff')) then
    update public.profiles set role = 'customer' where id = p_user_id and role = 'partner';
    perform public.queue_tester_role(p_user_id);
  end if;
end;
$$;

-- 7. Dashboard -----------------------------------------------------------------------------------

create or replace function public.partner_dashboard(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'orders_today', (select count(*) from public.orders where store_id = p_store_id and created_at >= v_day and status not in ('cancelled', 'refunded', 'pending_payment')),
    'sales_today', (select coalesce(sum(total), 0) from public.orders where store_id = p_store_id and delivered_at >= v_day and status = 'delivered'),
    'sales_7_days', (select coalesce(sum(total), 0) from public.orders where store_id = p_store_id and delivered_at >= v_day - interval '6 days' and status = 'delivered'),
    'delivered_7_days', (select count(*) from public.orders where store_id = p_store_id and delivered_at >= v_day - interval '6 days' and status = 'delivered'),
    'to_confirm', (select count(*) from public.orders where store_id = p_store_id and status = 'awaiting_confirmation'),
    'waiting_on_customer', (select count(*) from public.orders where store_id = p_store_id and status = 'awaiting_customer'),
    'in_progress', (select count(*) from public.orders where store_id = p_store_id and status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')),
    'photo_orders', (select count(*) from public.photo_requests where store_id = p_store_id and status = 'pending'),
    'products', (select count(*) from public.inventory where store_id = p_store_id),
    'offered', (select count(*) from public.inventory i join public.products p on p.id = i.product_id where i.store_id = p_store_id and i.listed and p.is_active),
    'out_of_stock', (select count(*) from public.inventory i join public.products p on p.id = i.product_id where i.store_id = p_store_id and i.listed and p.is_active and i.quantity - i.reserved <= 0),
    'low_stock', (select count(*) from public.inventory i join public.products p on p.id = i.product_id where i.store_id = p_store_id and i.listed and p.is_active and i.quantity - i.reserved between 1 and 5),
    'own_items', (select count(*) from public.products where owner_store_id = p_store_id and is_active),
    'own_price', (select count(*) from public.inventory where store_id = p_store_id and price_override is not null));
end;
$$;
