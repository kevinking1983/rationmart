-- 0176 (build "checkout", 5 Dec 2026): next-level review points 127 and 135 (point 133, paying by UPI
-- straight from the app, needs no database change). Fixed rules, nothing AI.
--
-- Point 127, delivery notes kept with the address: the note for the delivery partner and the ticked
-- instruction tiles (Avoid calling, Don't ring the bell, Leave at the door, Pet at home) are saved
-- with the address (addresses.delivery_note, addresses.delivery_tiles), on the server and never on
-- the phone. Checkout in the app and on the website fills them in by themselves; the customer can
-- still change them for one order. The order keeps its own note (orders.customer_note) as before, so
-- the rider sees them as today. The customer writes them through the address's own row rule.
--
-- Point 135, out of stock while packing (the owner's flow): the "If something runs out while
-- packing" choice is gone from the apps and the website, and no item is swapped without a call:
--   * staff_substitute_item refuses a replacement the customer did not agree to on the phone
--     (CUSTOMER_CHOICE:Call the customer first), whatever choice an older order carries;
--   * substitution_options no longer reads the customer's old choice: linked pack sizes and brands
--     first, then similar items, each needing the call;
--   * a new order's substitution_pref is always "call me" (the column and old orders' copies stay;
--     customer_preferences.substitution_mode stays for the old rows, and nothing reads it for new
--     orders);
--   * staff_packing_out_of_stock: the executive records what the customer said on the call,
--     "Replaced with ..." (through staff_substitute_item), "Refunded" or "No answer" (left out and
--     refunded, both through staff_short_pick, the existing refund path; no new money path). The item
--     is flagged for a recount at the same time (pick_failures, kind out_of_stock, shown in Stock >
--     Stock checks), and the call is kept in packing_calls, under the person who recorded it.
--
-- Tables altered: addresses (delivery_note, delivery_tiles; checks addresses_delivery_note,
-- addresses_delivery_tiles), pick_failures (kind, order_item_id).
-- New table: packing_calls.
-- Replaced (latest definitions): public.staff_substitute_item (0070), public.substitution_options
-- (0058), public.orders_substitution_snapshot (0038, the trigger function). Grants as before.
-- New function: public.staff_packing_out_of_stock(uuid, text, uuid).

-- ---------------------------------------------------------------------------------------------
-- 1. Delivery notes kept with the address (point 127)
-- ---------------------------------------------------------------------------------------------
alter table public.addresses
  add column delivery_note text,
  add column delivery_tiles text[] not null default '{}';
alter table public.addresses
  add constraint addresses_delivery_note check (delivery_note is null or length(delivery_note) between 1 and 200),
  add constraint addresses_delivery_tiles check (
    delivery_tiles <@ array['Avoid calling', 'Don''t ring the bell', 'Leave at the door', 'Pet at home']::text[]
    and cardinality(delivery_tiles) <= 4);
comment on column public.addresses.delivery_note is
  'The note for the delivery partner saved with the address (0176); checkout fills it in, changeable for one order.';
comment on column public.addresses.delivery_tiles is
  'The ticked delivery instruction tiles saved with the address (0176): Avoid calling, Don''t ring the bell, Leave at the door, Pet at home.';

-- ---------------------------------------------------------------------------------------------
-- 2. Out of stock while packing (point 135)
-- ---------------------------------------------------------------------------------------------

-- The recount list (Stock > Stock checks) tells a "can't find" report from an item found out of stock.
alter table public.pick_failures
  add column kind text not null default 'cant_find' check (kind in ('cant_find', 'out_of_stock')),
  add column order_item_id uuid;  -- no foreign key, as order_id: kept if the order is voided
comment on column public.pick_failures.kind is
  'cant_find: the picker could not find it on the rack; out_of_stock: found out of stock while packing (0176). Both ask for a recount.';

-- What the customer said on the call, one row per order line, under the person who recorded it.
create table public.packing_calls (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,              -- no foreign key: kept through a void (as substitution_events)
  order_item_id uuid not null,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity > 0),
  outcome text not null check (outcome in ('replaced', 'refunded', 'no_answer')),
  replacement_product_id uuid references public.products (id) on delete set null,
  pick_failure_id uuid references public.pick_failures (id) on delete set null,
  refunded bigint not null default 0 check (refunded >= 0),   -- paise back to a prepaid order at once
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (outcome = 'replaced' or replacement_product_id is null)
);
create unique index packing_calls_line_idx on public.packing_calls (order_item_id);
create index packing_calls_order_idx on public.packing_calls (order_id);
create index packing_calls_store_idx on public.packing_calls (store_id, created_at desc);
alter table public.packing_calls enable row level security;
create policy "packing_calls read" on public.packing_calls for select using (public.is_support() or public.is_location_staff(store_id));
revoke insert, update, delete on public.packing_calls from anon, authenticated;
comment on table public.packing_calls is
  'Out of stock while packing (0176): the executive called the customer and recorded replaced, refunded or no answer (left out and refunded).';

-- A new order's copy of the choice is always "call me": the choice is gone, and nothing reads it for
-- new orders (older orders keep theirs).
create or replace function public.orders_substitution_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.substitution_pref is null then
    new.substitution_pref := jsonb_build_object('mode', 'call_me', 'max_price_increase_pct', 10, 'same_brand_only', false);
  end if;
  return new;
end;
$$;

-- The options for an out-of-stock line (as 0058): linked pack sizes and brands in stock first, then
-- similar items in stock. The customer's old choice is no longer read: every replacement needs the
-- customer's yes on the call. allowed: a linked item (the same thing in another size or brand).
create or replace function public.substitution_options(p_order_item_id uuid)
returns table (product_id uuid, item_code text, name text, unit_label text, unit_price bigint, available integer, kind text, allowed boolean, why text)
language plpgsql stable security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_category uuid;
  v_words text[];
begin
  select * into i from public.order_items x where x.id = p_order_item_id;
  select * into o from public.orders x where x.id = i.order_id;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select x.category_id into v_category from public.products x where x.id = i.product_id;
  -- The words of the item's name that say what it is (not sizes or units).
  v_words := array(select distinct w from regexp_split_to_table(lower(i.name), '[^a-z]+') w
                    where length(w) >= 3 and w not in ('the', 'and', 'with', 'for', 'pack', 'packet', 'pcs', 'piece', 'pieces', 'combo', 'value', 'fresh', 'premium', 'special', 'gms', 'kgs', 'ltr', 'litre', 'pouch', 'bottle', 'box'));
  return query
    select x.product_id, x.item_code, x.name, x.unit_label, x.unit_price, x.available, x.kind, x.allowed, x.why
      from (
        select p.id as product_id, p.item_code, p.name, p.unit_label, coalesce(inv.price_override, p.price) as unit_price,
               (inv.quantity - inv.reserved)::int as available, l.kind, true as allowed,
               case when l.kind = 'pack_size' then 'Another pack size: only if the customer agrees on the call'
                    else 'The same item from another brand: only if the customer agrees on the call' end as why,
               0 as similar_rank
          from public.product_links l
          join public.products p on p.id = l.related_id and p.is_active
          join public.inventory inv on inv.store_id = o.store_id and inv.product_id = p.id and inv.listed and inv.quantity - inv.reserved > 0
         where l.product_id = i.product_id and l.kind in ('equivalent', 'pack_size')
        union all
        select s.id, s.item_code, s.name, s.unit_label, s.unit_price, s.available, 'similar', false,
               'Similar item, not linked to this one: only if the customer agrees on the call', 1
          from (select p.id, p.item_code, p.name, p.unit_label, coalesce(inv.price_override, p.price) as unit_price,
                       (inv.quantity - inv.reserved)::int as available,
                       (select count(*) from regexp_split_to_table(lower(p.name), '[^a-z]+') w where w = any (v_words)) as shared
                  from public.products p
                  join public.inventory inv on inv.store_id = o.store_id and inv.product_id = p.id and inv.listed and inv.quantity - inv.reserved > 0
                 where v_category is not null and p.category_id = v_category and p.is_active and p.id <> i.product_id
                   and not exists (select 1 from public.product_links l where l.product_id = i.product_id and l.related_id = p.id and l.kind in ('equivalent', 'pack_size'))
                 order by 7 desc, abs(coalesce(inv.price_override, p.price) - i.unit_price), p.name
                 limit 5) s
         where s.shared > 0
      ) x
     order by x.allowed desc, x.similar_rank, abs(x.unit_price - i.unit_price), x.name;
end;
$$;

-- Replace an out-of-stock line (as 0070), only with the customer's yes on the call: no swap without a
-- call any more, whatever choice an older order carries. Never more than the original line on any
-- order; a prepaid order gets the difference back when the replacement is cheaper.
create or replace function public.staff_substitute_item(p_order_item_id uuid, p_substitute_product_id uuid, p_agreed_by_call boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  opt record;
  v_new uuid;
  v_price bigint;
  v_refunded bigint;
begin
  select * into i from public.order_items where id = p_order_item_id for update;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing') or i.quantity = 0 or i.change = 'substitute' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  select * into opt from public.substitution_options(p_order_item_id) x where x.product_id = p_substitute_product_id;
  if not found then
    raise exception 'NOT_AN_OPTION' using errcode = 'P0001';     -- not linked or similar, or not in stock
  end if;
  -- checkout build (point 135): the customer always says yes on the call first.
  if not coalesce(p_agreed_by_call, false) then
    raise exception 'CUSTOMER_CHOICE:Call the customer first' using errcode = 'P0001';
  end if;
  if opt.available < i.quantity then
    raise exception 'OUT_OF_STOCK:%', opt.name using errcode = 'P0001';
  end if;

  -- The original line comes off (its reservation released), the substitute goes on.
  update public.inventory set reserved = greatest(0, reserved - i.quantity) where store_id = o.store_id and product_id = i.product_id;
  update public.order_items set original_quantity = coalesce(original_quantity, quantity), change = 'removed' where id = i.id;
  perform public.set_line_amounts(i.id, 0);
  perform public.add_order_lines(o.id, jsonb_build_array(jsonb_build_object('product_id', p_substitute_product_id, 'quantity', i.quantity, 'substitute_for', i.id)));
  select id, unit_price into v_new, v_price from public.order_items where order_id = o.id and substitute_for = i.id order by id desc limit 1;
  -- Never more than the original line, however the order is paid.
  if v_price > i.unit_price then
    update public.order_items set unit_price = i.unit_price where id = v_new;
    perform public.set_line_amounts(v_new, i.quantity);
    v_price := i.unit_price;
  end if;
  perform public.order_totals_follow_lines(o.id);
  insert into public.substitution_events (order_id, original_item_id, original_product_id, substitute_product_id, quantity, mode, agreed_by_call, unit_price, actor)
  values (o.id, i.id, i.product_id, p_substitute_product_id, i.quantity, coalesce(o.substitution_pref->>'mode', 'call_me'), true, v_price, auth.uid());
  perform public.append_order_event(o.id, o.status, format('%s was out of stock: replaced with %s', i.name, opt.name), auth.uid());
  v_refunded := public.refund_order_difference(o.id, 'cheaper_substitute', i.name);
  return jsonb_build_object('item_id', v_new, 'unit_price', v_price, 'total', (select total from public.orders where id = o.id), 'refunded', v_refunded);
end;
$$;

-- What the customer said on the call about a line found out of stock while packing:
--   replaced  (p_replacement_product_id: the item they chose) through staff_substitute_item;
--   refunded  (they chose their money back) and no_answer (left out and refunded) through
--             staff_short_pick with nothing found: the existing refund path.
-- The item is flagged for a recount (pick_failures, out_of_stock) and the call kept in packing_calls,
-- both under the person recording it; the order's timeline says what was agreed. One answer per line.
create or replace function public.staff_packing_out_of_stock(p_order_item_id uuid, p_outcome text, p_replacement_product_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_flag uuid;
  v_res jsonb;
  v_refunded bigint;
  v_note text;
begin
  select * into i from public.order_items where id = p_order_item_id;
  select * into o from public.orders where id = i.order_id;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_outcome is null or p_outcome not in ('replaced', 'refunded', 'no_answer')
     or (p_outcome = 'replaced') <> (p_replacement_product_id is not null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing') or i.quantity = 0
     or exists (select 1 from public.packing_calls c where c.order_item_id = i.id) then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  -- (1) A stock mismatch: the register said it was there. Someone counts it (Stock > Stock checks).
  insert into public.pick_failures (store_id, product_id, order_id, order_item_id, note, reported_by, kind)
  values (o.store_id, i.product_id, o.id, i.id, format('Out of stock while packing order %s', o.order_number), auth.uid(), 'out_of_stock')
  returning id into v_flag;

  -- (3) What the customer said, through the functions a person uses for it.
  if p_outcome = 'replaced' then
    v_res := public.staff_substitute_item(i.id, p_replacement_product_id, true);
    v_note := format('Called the customer about %s: they chose %s', i.name, (select name from public.products where id = p_replacement_product_id));
  else
    v_res := public.staff_short_pick(i.id, 0);
    v_note := case when p_outcome = 'refunded' then format('Called the customer about %s: they chose their money back', i.name)
                   else format('Called the customer about %s: no answer, so it was left out and they pay nothing for it', i.name) end;
  end if;
  v_refunded := coalesce((v_res->>'refunded')::bigint, 0);
  perform public.append_order_event(o.id, o.status, v_note, auth.uid());
  insert into public.packing_calls (order_id, order_item_id, store_id, product_id, quantity, outcome, replacement_product_id, pick_failure_id, refunded, recorded_by)
  values (o.id, i.id, o.store_id, i.product_id, i.quantity, p_outcome, p_replacement_product_id, v_flag, v_refunded, auth.uid());
  return jsonb_build_object('outcome', p_outcome, 'item_id', v_res->>'item_id', 'refunded', v_refunded,
                            'total', (select total from public.orders where id = o.id), 'flag_id', v_flag);
end;
$$;
revoke execute on function public.staff_packing_out_of_stock(uuid, text, uuid) from public, anon;
grant execute on function public.staff_packing_out_of_stock(uuid, text, uuid) to authenticated;
