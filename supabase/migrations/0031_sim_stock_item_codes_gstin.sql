-- 0031: simulated orders keep stock where it was, item IDs, GSTIN on both sides of a B2B order,
-- and clearer admin settings.
--
-- * Simulated orders read like real ones in the stock register (the sale is there), but the same
--   quantity is added to the item's most recent stock-in line at that location, so the count never
--   changes. Which lines were balanced is kept apart in simulated_stock_offsets; the order and the
--   register lines carry no marker. Voiding a simulated order removes both lines; bringing it back
--   puts them back. Orders an admin creates and a real rider delivers stay ordinary orders.
-- * Every product gets a readable item ID: department + category number + serial (GK02-0013 =
--   Grocery & Kitchen, category 2, item 13); a shop's own items use the shop code (RTS1-0004).
-- * B2B: the buyer's business profile and the shop both need a GSTIN for new orders. Shops without
--   one are not offered to buyers; existing orders are untouched.
-- * Voided orders say whether they were simulated, so the two lists stay apart.
-- * An admin's edit never moves the stock register: corrections such as a missing item are
--   recorded by support on the customer's ticket (support_stock_change), logged against it.

-- ---------------------------------------------------------------------------
-- Item IDs
-- ---------------------------------------------------------------------------
alter table public.categories add column code text unique;
alter table public.products add column item_code text unique;

create table public.item_code_counters (
  prefix text primary key,
  last_serial integer not null default 0
);
alter table public.item_code_counters enable row level security;  -- no policies: internal only

-- Two letters for a department: the initials of its first two words ("Grocery & Kitchen" = GK),
-- else its first two letters; a clash takes the next letter of the name.
create or replace function public.department_code(p_category_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_name text;
  v_words text[];
  v_letters text;
  v_try text;
  i integer;
begin
  select code, name into v_code, v_name from public.categories where id = p_category_id for update;
  if v_code is not null then
    return v_code;
  end if;
  v_words := array(select w from regexp_split_to_table(upper(v_name), '[^A-Z0-9]+') w where w <> '' and w not in ('AND', 'THE', 'OF'));
  v_letters := regexp_replace(upper(v_name), '[^A-Z]', '', 'g');
  if coalesce(array_length(v_words, 1), 0) >= 2 then
    v_try := left(v_words[1], 1) || left(v_words[2], 1);
  else
    v_try := rpad(left(v_letters, 2), 2, 'X');
  end if;
  i := 2;
  while exists (select 1 from public.categories where code = v_try) loop
    i := i + 1;
    v_try := left(coalesce(v_words[1], v_letters), 1) || coalesce(nullif(substr(v_letters, i, 1), ''), chr(64 + (i % 26) + 1));
    if i > 60 then
      v_try := 'D' || i::text;
    end if;
  end loop;
  update public.categories set code = v_try where id = p_category_id;
  return v_try;
end;
$$;

-- The code of a category directly under a department: the department's letters and a running number
-- (GK02). Deeper categories use their level-two ancestor's code.
create or replace function public.category_code(p_category_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_chain uuid[] := array[]::uuid[];
  v_id uuid := p_category_id;
  v_root uuid;
  v_second uuid;
  v_code text;
  v_dept text;
  v_n integer;
begin
  while v_id is not null and array_length(v_chain, 1) is distinct from 10 loop
    v_chain := v_id || v_chain;
    v_id := (select parent_id from public.categories where id = v_id);
  end loop;
  v_root := v_chain[1];
  v_dept := public.department_code(v_root);
  v_second := v_chain[2];
  if v_second is null then
    return v_dept || '00';
  end if;
  select code into v_code from public.categories where id = v_second for update;
  if v_code is null then
    insert into public.item_code_counters (prefix, last_serial) values ('category:' || v_dept, 1)
    on conflict (prefix) do update set last_serial = public.item_code_counters.last_serial + 1
    returning last_serial into v_n;
    v_code := v_dept || lpad(v_n::text, 2, '0');
    update public.categories set code = v_code where id = v_second;
  end if;
  return v_code;
end;
$$;

create or replace function public.next_item_code(p_category_id uuid, p_owner_store_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_prefix text;
  v_n integer;
begin
  if p_owner_store_id is not null then
    v_prefix := (select code from public.stores where id = p_owner_store_id);
  end if;
  v_prefix := coalesce(v_prefix, public.category_code(p_category_id));
  insert into public.item_code_counters (prefix, last_serial) values (v_prefix, 1)
  on conflict (prefix) do update set last_serial = public.item_code_counters.last_serial + 1
  returning last_serial into v_n;
  return v_prefix || '-' || lpad(v_n::text, 4, '0');
end;
$$;

create or replace function public.products_item_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.item_code is null then
    new.item_code := public.next_item_code(new.category_id, new.owner_store_id);
  end if;
  return new;
end;
$$;
create trigger products_item_code before insert on public.products
  for each row execute function public.products_item_code();

-- New departments and categories take the next code as they are added (so codes follow the order
-- the catalogue is built in).
create or replace function public.categories_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_store_id is null and new.code is null then
    if new.parent_id is null then
      perform public.department_code(new.id);
    elsif (select parent_id from public.categories where id = new.parent_id) is null then
      perform public.category_code(new.id);
    end if;
  end if;
  return null;
end;
$$;
create trigger categories_code after insert on public.categories
  for each row execute function public.categories_code();

-- Existing catalogue: departments and categories in their display order, then items by name.
do $$
declare
  r record;
begin
  for r in select id from public.categories where parent_id is null and owner_store_id is null order by sort_order, name loop
    perform public.department_code(r.id);
  end loop;
  for r in select c.id from public.categories c join public.categories p on p.id = c.parent_id
            where p.parent_id is null and c.owner_store_id is null order by p.sort_order, p.name, c.sort_order, c.name loop
    perform public.category_code(r.id);
  end loop;
  for r in
    select p.id, p.category_id, p.owner_store_id from public.products p
      left join public.categories c on c.id = p.category_id
     order by p.owner_store_id nulls first, c.code nulls last, p.name, p.id
  loop
    update public.products set item_code = public.next_item_code(r.category_id, r.owner_store_id) where id = r.id;
  end loop;
end;
$$;

-- The admin's item picker: a location's items by name, item ID or full product id.
create or replace function public.admin_pick_products(p_store_id uuid, p_query text default null, p_limit integer default 2000)
returns table (product_id uuid, item_code text, name text, unit_label text, mrp bigint, price bigint, available integer, listed boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_query, '')), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select p.id, p.item_code, p.name, p.unit_label, p.mrp, coalesce(i.price_override, p.price), (i.quantity - i.reserved)::int, i.listed
      from public.inventory i
      join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active
       and (v_q is null or p.name ilike '%' || v_q || '%' or p.item_code ilike '%' || v_q || '%' or p.id::text = lower(v_q))
     order by p.item_code
     limit greatest(1, least(coalesce(p_limit, 2000), 5000));
end;
$$;

-- ---------------------------------------------------------------------------
-- GSTIN on both sides of a B2B order
-- ---------------------------------------------------------------------------
create or replace function public.b2b_gstin_check(p_store_id uuid, p_user_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if (select kind from public.stores where id = p_store_id) is distinct from 'retailer' then
    return;
  end if;
  if (select gstin from public.stores where id = p_store_id) is null then
    raise exception 'SHOP_GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  if (select gstin from public.business_profiles where user_id = p_user_id) is null then
    raise exception 'BUYER_GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
end;
$$;

-- Every new B2B order, by any path (checkout, photo orders, admin, simulations). Bringing a voided
-- order back restores it as it was.
create or replace function public.orders_b2b_gstin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('ration.restoring', true), '') <> 'on' then
    perform public.b2b_gstin_check(new.store_id, new.user_id);
  end if;
  return new;
end;
$$;
create trigger orders_b2b_gstin before insert on public.orders
  for each row execute function public.orders_b2b_gstin();

-- A business profile is saved with its GSTIN (older profiles stay until they are next changed).
create or replace function public.business_profiles_gstin()
returns trigger language plpgsql as $$
begin
  if new.gstin is null then
    raise exception 'GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger business_profiles_gstin before insert or update on public.business_profiles
  for each row execute function public.business_profiles_gstin();

-- A shop keeps its GSTIN once it has one.
create or replace function public.stores_keep_gstin()
returns trigger language plpgsql as $$
begin
  if new.kind = 'retailer' and old.gstin is not null and new.gstin is null then
    raise exception 'GSTIN_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger stores_keep_gstin before update of gstin on public.stores
  for each row execute function public.stores_keep_gstin();

-- Buyers only see shops that can bill them.
create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, s.is_open, s.delivery_mode, s.order_mode, s.min_order_amount, s.delivery_fee, s.free_delivery_above, s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
   where s.kind = 'retailer' and s.gstin is not null and public.location_serves(s, p_lat, p_lng)
   order by 12;
$$;

-- ---------------------------------------------------------------------------
-- Simulated orders keep stock where it was
-- ---------------------------------------------------------------------------
create index simulated_orders_number_idx on public.simulated_orders (order_number);

create table public.simulated_stock_offsets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_number text not null,
  movement_id uuid not null unique,   -- the order's sale or return line in stock_movements
  influx_id uuid not null,            -- the stock-in line that took the same quantity
  influx_created boolean not null default false,
  quantity integer not null,          -- what was added to the stock-in line
  created_at timestamptz not null default now()
);
create index simulated_stock_offsets_order_idx on public.simulated_stock_offsets (order_id);
create index simulated_stock_offsets_influx_idx on public.simulated_stock_offsets (influx_id);
alter table public.simulated_stock_offsets enable row level security;
create policy "simulated_stock_offsets admin read" on public.simulated_stock_offsets for select using (public.is_admin());

-- The register logs every change of inventory.quantity, except the silent corrections below.
create or replace function public.inventory_log_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delta integer := new.quantity - case when tg_op = 'INSERT' then 0 else old.quantity end;
begin
  if v_delta = 0 or coalesce(current_setting('ration.stock_nolog', true), '') = 'on' then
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

-- Recomputes the running balance of one item at one location from p_from on.
create or replace function public.restate_stock_balances(p_store uuid, p_product uuid, p_from timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_base integer;
begin
  select quantity_after into v_base from public.stock_movements
   where store_id = p_store and product_id = p_product and created_at < p_from
   order by created_at desc, id desc limit 1;
  update public.stock_movements m set quantity_after = coalesce(v_base, 0) + x.running
    from (select id, sum(quantity) over (order by created_at, id) as running
            from public.stock_movements where store_id = p_store and product_id = p_product and created_at >= p_from) x
   where m.id = x.id and m.quantity_after is distinct from coalesce(v_base, 0) + x.running;
end;
$$;

-- Offsets one sale (or return) line of a simulated order on a stock-in line: a sale adds its quantity
-- to the most recent stock-in before it; a return takes it back from a line this order added to.
create or replace function public.sim_absorb_movement(p_order_id uuid, p_order_number text, p_movement_id uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  m public.stock_movements%rowtype;
  v_influx public.stock_movements%rowtype;
  v_created boolean := false;
begin
  select * into m from public.stock_movements where id = p_movement_id;
  if m.quantity < 0 then
    select * into v_influx from public.stock_movements
     where store_id = m.store_id and product_id = m.product_id and kind in ('opening', 'intake', 'transfer_in')
       and quantity > 0 and id <> m.id and created_at <= m.created_at
     order by created_at desc, id desc limit 1;
    if v_influx.id is null then
      -- No stock-in line before it: the most recent stock that came in another way (a recount, a correction).
      select * into v_influx from public.stock_movements
       where store_id = m.store_id and product_id = m.product_id and kind in ('opening', 'intake', 'transfer_in', 'count', 'adjustment')
         and quantity > 0 and id <> m.id and created_at <= m.created_at
       order by created_at desc, id desc limit 1;
    end if;
  else
    select s.* into v_influx from public.simulated_stock_offsets o join public.stock_movements s on s.id = o.influx_id
     where o.order_id = p_order_id and s.store_id = m.store_id and s.product_id = m.product_id and s.quantity > m.quantity
     order by o.created_at desc limit 1;
    if v_influx.id is null then
      select * into v_influx from public.stock_movements
       where store_id = m.store_id and product_id = m.product_id and kind in ('opening', 'intake', 'transfer_in') and quantity > m.quantity
       order by created_at desc, id desc limit 1;
    end if;
  end if;
  if v_influx.id is null then
    -- No stock-in line to use: one is recorded just before the sale.
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at)
    values (m.store_id, m.product_id, case when m.quantity < 0 then 'opening' else 'adjustment' end, -m.quantity, 0, m.created_at - interval '1 minute')
    returning * into v_influx;
    v_created := true;
  else
    update public.stock_movements set quantity = quantity - m.quantity where id = v_influx.id;
  end if;
  insert into public.simulated_stock_offsets (order_id, order_number, movement_id, influx_id, influx_created, quantity)
  values (p_order_id, p_order_number, m.id, v_influx.id, v_created, -m.quantity);
  perform public.restate_stock_balances(m.store_id, m.product_id, least(v_influx.created_at, m.created_at));
  return least(v_influx.created_at, m.created_at);
end;
$$;

-- Makes a simulated order's effect on stock zero. Lines the normal order flow wrote are kept and
-- offset (the stock they took is put back silently). With p_reconcile, the lines are also brought in
-- line with the order as it is now (delivered items = sold), e.g. after an edit or a restore.
create or replace function public.balance_simulated_stock(p_order_id uuid, p_reconcile boolean default true, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_prev text := coalesce(current_setting('ration.sim_stock', true), '');
  m record;
  r record;
  v_id uuid;
  v_at timestamptz;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not exists (select 1 from public.simulated_orders where order_id = p_order_id) then
    return;
  end if;
  perform set_config('ration.sim_stock', 'on', true);

  for m in
    select s.* from public.stock_movements s
     where s.reference = v_order.order_number and s.kind in ('sale', 'return')
       and not exists (select 1 from public.simulated_stock_offsets o where o.movement_id = s.id)
     order by s.created_at, s.id
  loop
    perform set_config('ration.stock_nolog', 'on', true);
    update public.inventory set quantity = quantity - m.quantity where store_id = m.store_id and product_id = m.product_id;
    perform set_config('ration.stock_nolog', '', true);
    perform public.sim_absorb_movement(p_order_id, v_order.order_number, m.id);
  end loop;

  if p_reconcile then
    v_at := least(coalesce(v_order.delivered_at, now()), now());
    for r in
      select coalesce(w.product_id, h.product_id) as product_id,
             coalesce(w.qty, 0) - coalesce(h.qty, 0) as diff
        from (select oi.product_id, sum(oi.quantity)::int as qty from public.order_items oi
               where oi.order_id = p_order_id and v_order.status = 'delivered' group by oi.product_id) w
        full join (select s.product_id, -sum(s.quantity)::int as qty from public.stock_movements s
                    where s.reference = v_order.order_number and s.store_id = v_order.store_id and s.kind in ('sale', 'return')
                    group by s.product_id) h on h.product_id = w.product_id
    loop
      continue when r.diff = 0;
      insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, reference, note, actor_id, created_at)
      values (v_order.store_id, r.product_id, case when r.diff > 0 then 'sale' else 'return' end, -r.diff, 0,
              v_order.order_number, p_note, coalesce(v_order.rider_id, auth.uid()), v_at)
      returning id into v_id;
      perform public.sim_absorb_movement(p_order_id, v_order.order_number, v_id);
    end loop;
  end if;
  perform set_config('ration.sim_stock', v_prev, true);
end;
$$;

-- Removes a simulated order's lines and what they added to stock-in lines, as if it never happened.
create or replace function public.clear_simulated_stock(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_prev text := coalesce(current_setting('ration.sim_stock', true), '');
  o record;
  v_left integer;
begin
  perform public.balance_simulated_stock(p_order_id, false);
  perform set_config('ration.sim_stock', 'on', true);
  for o in
    select f.*, s.store_id, s.product_id, s.created_at as moved_at, i.created_at as influx_at
      from public.simulated_stock_offsets f
      join public.stock_movements s on s.id = f.movement_id
      join public.stock_movements i on i.id = f.influx_id
     where f.order_id = p_order_id
  loop
    update public.stock_movements set quantity = quantity - o.quantity where id = o.influx_id and quantity - o.quantity <> 0
    returning quantity into v_left;
    if v_left is null then
      delete from public.stock_movements where id = o.influx_id;
    end if;
    delete from public.stock_movements where id = o.movement_id;
    delete from public.simulated_stock_offsets where id = o.id;
    perform public.restate_stock_balances(o.store_id, o.product_id, least(o.moved_at, o.influx_at));
  end loop;
  perform set_config('ration.sim_stock', v_prev, true);
end;
$$;

-- Anyone moving a simulated order on (staff after a stopped simulation, an admin) keeps it balanced.
create or replace function public.stock_movements_simulated()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_order uuid;
begin
  if coalesce(current_setting('ration.sim_stock', true), '') = 'on' or coalesce(current_setting('ration.sim_step', true), '') = 'on' then
    return null;
  end if;
  select s.order_id into v_order from public.simulated_orders s join public.orders o on o.id = s.order_id where s.order_number = new.reference limit 1;
  if v_order is not null then
    perform public.balance_simulated_stock(v_order, false);
  end if;
  return null;
end;
$$;
create trigger stock_movements_simulated after insert on public.stock_movements
  for each row when (new.reference is not null and new.kind in ('sale', 'return'))
  execute function public.stock_movements_simulated();

-- ---------------------------------------------------------------------------
-- The admin's order tools follow the new rules
-- ---------------------------------------------------------------------------
alter table public.voided_orders add column simulated boolean not null default false;
update public.voided_orders v set simulated = true where exists (select 1 from public.simulated_orders s where s.order_id = v.order_id);

-- Simulations: stock is always balanced, so the old "leave stock untouched" switch goes.
create or replace function public.admin_setting_defaults()
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'create_notify', true,               -- creating an order sends the usual alerts (customer, rider, shop)
    'create_skip_confirmation', false,   -- B2B: the order skips the shop's stock check
    'edit_notify', false,                -- an edit that changes status or rider alerts the customer and rider
    'void_update_stock', false,          -- real orders: voiding a delivered order adds a return line
    'sim_notify', true,                  -- simulated orders send real push notifications
    'sim_hiccups', true,                 -- realistic delays and surprises
    'sim_speed', 'adjustable',           -- 10-minute orders: instant | adjustable | realistic
    'sim_speed_scheduled', 'adjustable', -- 2-day and B2B orders: instant | adjustable
    'sim_factor', 10                     -- adjustable speed: times faster than real life
  );
$$;
update public.admin_settings set settings = settings - 'sim_skip_stock' - 'edit_update_stock';

create or replace function public.admin_settings_set(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_clean jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_object_agg(k, p_settings->k), '{}'::jsonb) into v_clean
    from jsonb_object_keys(coalesce(p_settings, '{}'::jsonb)) k
   where public.admin_setting_defaults() ? k
     and jsonb_typeof(p_settings->k) = jsonb_typeof(public.admin_setting_defaults()->k);
  if v_clean ? 'sim_speed' and v_clean->>'sim_speed' not in ('instant', 'adjustable', 'realistic') then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  if v_clean ? 'sim_speed_scheduled' and v_clean->>'sim_speed_scheduled' not in ('instant', 'adjustable') then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  if v_clean ? 'sim_factor' and ((v_clean->>'sim_factor')::numeric < 1 or (v_clean->>'sim_factor')::numeric > 500) then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  update public.admin_settings set settings = (settings - 'sim_skip_stock' - 'edit_update_stock') || v_clean, updated_at = now(), updated_by = auth.uid() where id;
  return public.admin_settings_get();
end;
$$;

-- Create: the GSTIN rule is checked up front for a clear message.
alter function public.admin_create_order(uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, boolean, text)
  rename to admin_create_order_base;
revoke execute on function public.admin_create_order_base(uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, boolean, text) from public, anon, authenticated;
create function public.admin_create_order(
  p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method,
  p_paid boolean default false, p_slot_start timestamptz default null, p_slot_end timestamptz default null,
  p_customer_note text default null, p_tip bigint default 0, p_skip_confirmation boolean default false,
  p_notify boolean default true, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public.b2b_gstin_check(p_store_id, p_user_id);
  return public.admin_create_order_base(p_user_id, p_store_id, p_address_id, p_items, p_payment_method, p_paid, p_slot_start, p_slot_end,
                                        p_customer_note, p_tip, p_skip_confirmation, p_notify, p_note);
end;
$$;

-- Edit: never moves the stock register of a real order (support records corrections on the ticket);
-- a simulated order's stock lines follow the order and stay balanced. p_update_stock is ignored.
alter function public.admin_update_order(uuid, jsonb, jsonb, jsonb, boolean, boolean, text) rename to admin_update_order_base;
revoke execute on function public.admin_update_order_base(uuid, jsonb, jsonb, jsonb, boolean, boolean, text) from public, anon, authenticated;
create function public.admin_update_order(
  p_order_id uuid, p_fields jsonb default '{}'::jsonb, p_items jsonb default null, p_events jsonb default null,
  p_update_stock boolean default false, p_notify boolean default false, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_simulated boolean := exists (select 1 from public.simulated_orders where order_id = p_order_id);
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_result := public.admin_update_order_base(p_order_id, p_fields, p_items, p_events, false, p_notify, p_note);
  if v_simulated then
    perform public.balance_simulated_stock(p_order_id, true, 'Admin change to the order');
  end if;
  return v_result;
end;
$$;

-- Void: a simulated order's stock lines go with it; it is filed as simulated.
alter function public.void_order_as_admin(uuid, uuid, text, boolean) rename to void_order_as_admin_base;
create function public.void_order_as_admin(p_order_id uuid, p_actor uuid, p_reason text, p_update_stock boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_simulated boolean := exists (select 1 from public.simulated_orders where order_id = p_order_id);
  v_id uuid;
begin
  if v_simulated then
    perform public.clear_simulated_stock(p_order_id);
  end if;
  v_id := public.void_order_as_admin_base(p_order_id, p_actor, p_reason, case when v_simulated then false else p_update_stock end);
  update public.voided_orders set simulated = v_simulated where id = v_id;
  return v_id;
end;
$$;
revoke execute on function public.void_order_as_admin(uuid, uuid, text, boolean) from public, anon, authenticated;

alter function public.admin_unvoid_order(uuid) rename to admin_unvoid_order_base;
revoke execute on function public.admin_unvoid_order_base(uuid) from public, anon, authenticated;
create function public.admin_unvoid_order(p_void_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform set_config('ration.restoring', 'on', true);
  v_id := public.admin_unvoid_order_base(p_void_id);
  perform set_config('ration.restoring', '', true);
  perform public.balance_simulated_stock(v_id, true, null);
  return v_id;
end;
$$;

drop function public.admin_void_simulated(boolean);
create function public.admin_void_simulated()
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
    perform public.void_order_as_admin(r.order_id, auth.uid(), 'Simulated order removed', false);
    n := n + 1;
  end loop;
  perform public.admin_log('void_simulated', null, null, jsonb_build_object('orders', n), null, null, null);
  return n;
end;
$$;

-- Start: GSTIN rule up front; the old stock switch is dropped from new simulations.
alter function public.admin_start_simulation(jsonb) rename to admin_start_simulation_base;
revoke execute on function public.admin_start_simulation_base(jsonb) from public, anon, authenticated;
create function public.admin_start_simulation(p_config jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public.b2b_gstin_check(nullif(p_config->>'store_id', '')::uuid, nullif(p_config->>'user_id', '')::uuid);
  return public.admin_start_simulation_base(p_config - 'skip_stock');
end;
$$;

-- Steps: the order flow runs as for a real order, then the stock lines are balanced at their
-- recorded times.
alter function public.sim_run_step(uuid, jsonb) rename to sim_run_step_base;
revoke execute on function public.sim_run_step_base(uuid, jsonb) from public, anon, authenticated, service_role;
create function public.sim_run_step(p_id uuid, p_step jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
  v_order uuid;
begin
  perform set_config('ration.sim_step', 'on', true);
  v_result := public.sim_run_step_base(p_id, p_step);
  perform set_config('ration.sim_step', '', true);
  v_order := (select order_id from public.admin_simulations where id = p_id);
  if v_order is not null and not coalesce((v_result->>'skipped')::boolean, false) then
    perform public.balance_simulated_stock(v_order, true, null);
  end if;
  return v_result;
end;
$$;
revoke execute on function public.sim_run_step(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sim_run_step(uuid, jsonb) to service_role;

-- Internal helpers: never callable from the apps.
revoke execute on function public.department_code(uuid) from public, anon, authenticated;
revoke execute on function public.category_code(uuid) from public, anon, authenticated;
revoke execute on function public.next_item_code(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.categories_code() from public, anon, authenticated;
revoke execute on function public.products_item_code() from public, anon, authenticated;
revoke execute on function public.b2b_gstin_check(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.restate_stock_balances(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.sim_absorb_movement(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.balance_simulated_stock(uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.clear_simulated_stock(uuid) from public, anon, authenticated;
