-- 0038: product relationships, customers' substitution choices, staff substitutions with the
-- customer's limits, and "What RATION remembers" (no AI).
--
-- * product_links: the same product in another pack size, an equivalent product (another brand),
--   or one that goes with it. Admins link them; candidates come from fixed rules (same category,
--   similar name or same brand).
-- * customer_preferences: what to do if an item runs out (call me / replace with a similar item
--   within a price limit, optionally same brand only / remove it), and customer_product_prefs:
--   items never to replace. Each order keeps a copy of the choice when it is placed.
-- * staff_substitute_item: store staff replace an out-of-stock line within the customer's choice
--   (or after calling them). Prepaid orders are never charged more than the original line.
--   substitution_events records what was offered and done.
-- * customer_memory / customer_clear_shopping_history / customer_forget_preferences: customers see
--   and delete what RATION keeps about their shopping.

-- ---------------------------------------------------------------------------
-- Product relationships
-- ---------------------------------------------------------------------------
create table public.product_links (
  product_id uuid not null references public.products (id) on delete cascade,
  related_id uuid not null references public.products (id) on delete cascade,
  kind text not null check (kind in ('pack_size', 'equivalent', 'complement')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (product_id, related_id, kind),
  check (product_id <> related_id)
);
create index product_links_related_idx on public.product_links (related_id);
alter table public.product_links enable row level security;
create policy "product_links read" on public.product_links for select using (true);

-- Pack sizes and equivalents link both ways; "goes with" one way.
create or replace function public.admin_link_products(p_product_id uuid, p_related_id uuid, p_kind text, p_remove boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('pack_size', 'equivalent', 'complement') or p_product_id = p_related_id then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_remove then
    delete from public.product_links where kind = p_kind and ((product_id = p_product_id and related_id = p_related_id)
      or (p_kind <> 'complement' and product_id = p_related_id and related_id = p_product_id));
    return;
  end if;
  insert into public.product_links (product_id, related_id, kind, created_by) values (p_product_id, p_related_id, p_kind, auth.uid()) on conflict do nothing;
  if p_kind <> 'complement' then
    insert into public.product_links (product_id, related_id, kind, created_by) values (p_related_id, p_product_id, p_kind, auth.uid()) on conflict do nothing;
  end if;
end;
$$;

-- Candidates to link (fixed rules, for a person to confirm): same category and a similar name,
-- or same category and brand.
create or replace function public.admin_link_candidates(p_product_id uuid, p_limit integer default 20)
returns table (product_id uuid, item_code text, name text, unit_label text, price bigint, same_brand boolean, similarity real, linked text[])
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  p public.products%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into p from public.products where id = p_product_id;
  return query
    select c.id, c.item_code, c.name, c.unit_label, c.price, c.brand_id is not distinct from p.brand_id and p.brand_id is not null,
           extensions.similarity(c.name, p.name),
           array(select l.kind from public.product_links l where l.product_id = p_product_id and l.related_id = c.id)
      from public.products c
     where c.id <> p.id and c.is_active and c.owner_store_id is null and c.category_id = p.category_id
       and (extensions.similarity(c.name, p.name) > 0.25 or (p.brand_id is not null and c.brand_id = p.brand_id))
     order by extensions.similarity(c.name, p.name) desc
     limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;

-- ---------------------------------------------------------------------------
-- Customers' choices
-- ---------------------------------------------------------------------------
create table public.customer_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  substitution_mode text not null default 'call_me' check (substitution_mode in ('call_me', 'replace_similar', 'remove')),
  max_price_increase_pct integer not null default 10 check (max_price_increase_pct between 0 and 50),
  same_brand_only boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.customer_preferences enable row level security;
create policy "customer_preferences own" on public.customer_preferences for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "customer_preferences staff read" on public.customer_preferences for select using (public.is_staff() or public.is_support());
create trigger customer_preferences_set_updated_at before update on public.customer_preferences for each row execute function public.set_updated_at();

create table public.customer_product_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  never_substitute boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
alter table public.customer_product_prefs enable row level security;
create policy "customer_product_prefs own" on public.customer_product_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "customer_product_prefs staff read" on public.customer_product_prefs for select using (public.is_staff() or public.is_support());

-- Each order keeps the choice in force when it was placed.
alter table public.orders add column substitution_pref jsonb;
create or replace function public.orders_substitution_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.substitution_pref is null then
    new.substitution_pref := coalesce(
      (select jsonb_build_object('mode', p.substitution_mode, 'max_price_increase_pct', p.max_price_increase_pct, 'same_brand_only', p.same_brand_only)
         from public.customer_preferences p where p.user_id = new.user_id),
      jsonb_build_object('mode', 'call_me', 'max_price_increase_pct', 10, 'same_brand_only', false));
  end if;
  return new;
end;
$$;
create trigger orders_substitution_snapshot before insert on public.orders
  for each row execute function public.orders_substitution_snapshot();

-- ---------------------------------------------------------------------------
-- Substitutions by store staff
-- ---------------------------------------------------------------------------
create table public.substitution_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,             -- no foreign key: kept through a void
  original_item_id uuid not null,
  original_product_id uuid not null,
  substitute_product_id uuid not null,
  quantity integer not null,
  mode text not null,                 -- the customer's choice on the order
  agreed_by_call boolean not null default false,
  unit_price bigint not null,         -- what the customer pays per unit of the substitute
  actor uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index substitution_events_order_idx on public.substitution_events (order_id);
alter table public.substitution_events enable row level security;
create policy "substitution_events read" on public.substitution_events for select using (public.is_support() or public.is_admin());

-- The options for an order line: linked pack sizes and equivalents in stock at the order's location,
-- each saying whether the customer's choice allows it and why not.
create or replace function public.substitution_options(p_order_item_id uuid)
returns table (product_id uuid, item_code text, name text, unit_label text, unit_price bigint, available integer, kind text, allowed boolean, why text)
language plpgsql stable security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_pref jsonb;
  v_brand uuid;
  v_never boolean;
begin
  select * into i from public.order_items where id = p_order_item_id;
  select * into o from public.orders where id = i.order_id;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_pref := coalesce(o.substitution_pref, '{"mode": "call_me", "max_price_increase_pct": 10, "same_brand_only": false}'::jsonb);
  v_brand := (select brand_id from public.products where id = i.product_id);
  v_never := exists (select 1 from public.customer_product_prefs c where c.user_id = o.user_id and c.product_id = i.product_id and c.never_substitute);
  return query
    select p.id, p.item_code, p.name, p.unit_label, coalesce(inv.price_override, p.price), (inv.quantity - inv.reserved)::int, l.kind,
           (not v_never and v_pref->>'mode' = 'replace_similar'
              and coalesce(inv.price_override, p.price) * 100 <= i.unit_price * (100 + (v_pref->>'max_price_increase_pct')::int)
              and (not (v_pref->>'same_brand_only')::boolean or p.brand_id is not distinct from v_brand)),
           case when v_never then 'The customer asked never to replace this item'
                when v_pref->>'mode' = 'remove' then 'The customer asked to remove items that run out'
                when v_pref->>'mode' = 'call_me' then 'Call the customer first'
                when coalesce(inv.price_override, p.price) * 100 > i.unit_price * (100 + (v_pref->>'max_price_increase_pct')::int) then 'Above the customer''s price limit'
                when (v_pref->>'same_brand_only')::boolean and p.brand_id is distinct from v_brand then 'Another brand (customer wants the same brand)'
                else null end
      from public.product_links l
      join public.products p on p.id = l.related_id and p.is_active
      join public.inventory inv on inv.store_id = o.store_id and inv.product_id = p.id and inv.listed and inv.quantity - inv.reserved > 0
     where l.product_id = i.product_id and l.kind in ('equivalent', 'pack_size')
     order by 8 desc, abs(coalesce(inv.price_override, p.price) - i.unit_price);
end;
$$;

-- Replace an out-of-stock line. p_agreed_by_call: the customer agreed on the phone (needed when
-- their choice is "call me" or the option is outside their limits).
create or replace function public.staff_substitute_item(p_order_item_id uuid, p_substitute_product_id uuid, p_agreed_by_call boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  opt record;
  v_prepaid boolean;
  v_new uuid;
  v_price bigint;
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
    raise exception 'NOT_AN_OPTION' using errcode = 'P0001';     -- not linked, or not in stock
  end if;
  if not opt.allowed and not coalesce(p_agreed_by_call, false) then
    raise exception 'CUSTOMER_CHOICE:%', coalesce(opt.why, 'not allowed') using errcode = 'P0001';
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
  -- Paid already: never more than the original line.
  v_prepaid := exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'captured' and p.provider <> 'cod');
  if v_prepaid and v_price > i.unit_price then
    update public.order_items set unit_price = i.unit_price where id = v_new;
    perform public.set_line_amounts(v_new, i.quantity);
    v_price := i.unit_price;
  end if;
  update public.orders o2
     set subtotal = x.subtotal, total = greatest(0, x.subtotal - o2.discount) + o2.delivery_fee + o2.handling_fee + o2.tip
    from (select coalesce(sum(line_total), 0) as subtotal from public.order_items where order_id = o.id) x
   where o2.id = o.id;
  update public.payments p set amount = o2.total from public.orders o2 where o2.id = o.id and p.order_id = o.id and p.status = 'created';
  insert into public.substitution_events (order_id, original_item_id, original_product_id, substitute_product_id, quantity, mode, agreed_by_call, unit_price, actor)
  values (o.id, i.id, i.product_id, p_substitute_product_id, i.quantity, coalesce(o.substitution_pref->>'mode', 'call_me'), coalesce(p_agreed_by_call, false), v_price, auth.uid());
  perform public.append_order_event(o.id, o.status, format('%s was out of stock: replaced with %s', i.name, opt.name), auth.uid());
  return jsonb_build_object('item_id', v_new, 'unit_price', v_price, 'total', (select total from public.orders where id = o.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- What RATION remembers (the customer's own view)
-- ---------------------------------------------------------------------------
create or replace function public.customer_memory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'preferences', (select to_jsonb(p) - 'user_id' from public.customer_preferences p where p.user_id = v_uid),
    'never_substitute', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', pr.name, 'unit_label', pr.unit_label) order by pr.name)
                                    from public.customer_product_prefs c join public.products pr on pr.id = c.product_id where c.user_id = v_uid and c.never_substitute), '[]'::jsonb),
    'history', jsonb_build_object(
      'searches', (select count(*) from public.analytics_events where user_id = v_uid and event = 'search'),
      'views', (select count(*) from public.analytics_events where user_id = v_uid and event = 'product_view'),
      'cart_changes', (select count(*) from public.analytics_events where user_id = v_uid and event in ('add_to_cart', 'remove_from_cart')),
      'recent_searches', coalesce((select jsonb_agg(q) from (select query as q from public.analytics_events
                                     where user_id = v_uid and event = 'search' and query is not null group by query order by max(created_at) desc limit 10) x), '[]'::jsonb),
      'since', (select min(created_at) from public.analytics_events where user_id = v_uid))
  );
end;
$$;

create or replace function public.customer_clear_shopping_history()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.analytics_events where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.customer_forget_preferences()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.customer_preferences where user_id = auth.uid();
  delete from public.customer_product_prefs where user_id = auth.uid();
end;
$$;
