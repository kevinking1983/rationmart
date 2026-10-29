-- Default lists: the starting listing for each section. Six lists, an active one and a backup one
-- for 10-minute dark stores, 2-day godowns and B2B shops. A new location starts from its section's
-- active list (or the whole RATION catalogue while that list is empty), and any location can add
-- what it is missing from the list later; each location then edits its own listing as before.
-- Admins keep the lists: add and remove products, offered or not, a price, and copy a list from
-- the section's current listings, one location, another list or the whole catalogue.

-- 1. The lists ------------------------------------------------------------------------------------

create table public.default_lists (
  section text not null check (section in ('dark_store', 'godown', 'retailer')),
  slot text not null check (slot in ('active', 'backup')),
  note text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (section, slot)
);
insert into public.default_lists (section, slot)
select s, l from unnest(array['dark_store', 'godown', 'retailer']) s, unnest(array['active', 'backup']) l;

-- RATION catalogue products only (a shop's own items belong to that shop). price_override null =
-- RATION's price, as in public.inventory.
create table public.default_list_items (
  section text not null,
  slot text not null,
  product_id uuid not null references public.products (id) on delete cascade,
  price_override bigint check (price_override > 0),
  listed boolean not null default true,
  primary key (section, slot, product_id),
  foreign key (section, slot) references public.default_lists (section, slot) on delete cascade
);

alter table public.default_lists enable row level security;
alter table public.default_list_items enable row level security;
create policy "default_lists admin read" on public.default_lists for select using (public.is_admin());
create policy "default_list_items admin read" on public.default_list_items for select using (public.is_admin());

-- 2. Filling a list -------------------------------------------------------------------------------

-- Replaces a list's products. p_source: 'locations' (the section's current listings: every
-- catalogue product any of its locations has, offered when one offers it, with the price they all
-- agree on, else RATION's price), 'location' (p_store_id's listing), 'list' (another list),
-- 'catalogue' (every active catalogue product) or 'empty'. Returns the number of products.
create or replace function public.default_list_replace(p_section text, p_slot text, p_source text, p_store_id uuid, p_from_section text, p_from_slot text, p_note text, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if not exists (select 1 from public.default_lists where section = p_section and slot = p_slot) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_source = 'location' and not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_source = 'list' and (not exists (select 1 from public.default_lists where section = p_from_section and slot = p_from_slot)
                            or (p_from_section = p_section and p_from_slot = p_slot)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_source not in ('locations', 'location', 'list', 'catalogue', 'empty') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  delete from public.default_list_items where section = p_section and slot = p_slot;
  if p_source = 'locations' then
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select p_section, p_slot, i.product_id,
           case when count(distinct i.price_override) = 1 and bool_and(i.price_override is not null)
                then min(i.price_override) end,
           bool_or(i.listed)
      from public.inventory i
      join public.stores s on s.id = i.store_id and s.kind = p_section
      join public.products p on p.id = i.product_id and p.owner_store_id is null
     group by i.product_id;
  elsif p_source = 'location' then
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select p_section, p_slot, i.product_id, i.price_override, i.listed
      from public.inventory i
      join public.products p on p.id = i.product_id and p.owner_store_id is null
     where i.store_id = p_store_id;
  elsif p_source = 'list' then
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select p_section, p_slot, product_id, price_override, listed
      from public.default_list_items where section = p_from_section and slot = p_from_slot;
  elsif p_source = 'catalogue' then
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select p_section, p_slot, p.id, null, true from public.products p where p.owner_store_id is null and p.is_active;
  end if;
  get diagnostics v_count = row_count;
  if p_source = 'empty' then
    v_count := 0;
  end if;
  update public.default_lists set note = p_note, updated_at = now(), updated_by = p_actor where section = p_section and slot = p_slot;
  return v_count;
end;
$$;
revoke execute on function public.default_list_replace(text, text, text, uuid, text, text, text, uuid) from public, anon, authenticated;

-- 3. Admin tools ----------------------------------------------------------------------------------

-- The six lists with how many products each has and who changed it last.
create or replace function public.admin_default_lists()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'section', l.section, 'slot', l.slot, 'note', l.note, 'updated_at', l.updated_at,
             'updated_by', pr.full_name,
             'products', (select count(*) from public.default_list_items i where i.section = l.section and i.slot = l.slot),
             'offered', (select count(*) from public.default_list_items i where i.section = l.section and i.slot = l.slot and i.listed))
           order by array_position(array['dark_store', 'godown', 'retailer'], l.section), l.slot)
      from public.default_lists l
      left join public.profiles pr on pr.id = l.updated_by), '[]');
end;
$$;

create or replace function public.admin_replace_default_list(p_section text, p_slot text, p_source text, p_store_id uuid default null, p_from_section text default null, p_from_slot text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_note text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_note := case p_source
    when 'locations' then 'Copied from the section''s current listings'
    when 'location' then 'Copied from ' || coalesce((select name || ' (' || code || ')' from public.stores where id = p_store_id), 'a location')
    when 'list' then 'Copied from the ' || coalesce(p_from_slot, '') || ' list of ' || coalesce(p_from_section, '')
    when 'catalogue' then 'The whole RATION catalogue'
    when 'empty' then 'Emptied'
  end;
  return public.default_list_replace(p_section, p_slot, p_source, p_store_id, p_from_section, p_from_slot, v_note, auth.uid());
end;
$$;

-- One change for many products on a list. p_action: add (catalogue products; already there =
-- unchanged), remove, offer, stop (stop offering), price (p_value paise for each, never above the
-- MRP; null = RATION's price). Returns {changed, skipped}.
create or replace function public.admin_update_default_list(p_section text, p_slot text, p_product_ids uuid[], p_action text, p_value bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_changed integer := 0;
  v_total integer := coalesce(array_length(p_product_ids, 1), 0);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.default_lists where section = p_section and slot = p_slot)
     or p_action not in ('add', 'remove', 'offer', 'stop', 'price')
     or (p_action = 'price' and p_value is not null and p_value <= 0) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_total > 20000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;
  if p_action = 'add' then
    insert into public.default_list_items (section, slot, product_id)
    select p_section, p_slot, p.id from public.products p where p.id = any (p_product_ids) and p.owner_store_id is null
    on conflict do nothing;
  elsif p_action = 'remove' then
    delete from public.default_list_items where section = p_section and slot = p_slot and product_id = any (p_product_ids);
  elsif p_action in ('offer', 'stop') then
    update public.default_list_items set listed = (p_action = 'offer')
     where section = p_section and slot = p_slot and product_id = any (p_product_ids) and listed is distinct from (p_action = 'offer');
  else
    update public.default_list_items i set price_override = p_value
      from public.products p
     where p.id = i.product_id and i.section = p_section and i.slot = p_slot and i.product_id = any (p_product_ids)
       and (p_value is null or p_value <= p.mrp) and i.price_override is distinct from p_value;
  end if;
  get diagnostics v_changed = row_count;
  update public.default_lists set updated_at = now(), updated_by = auth.uid(), note = 'Edited' where section = p_section and slot = p_slot;
  return jsonb_build_object('changed', v_changed, 'skipped', v_total - v_changed);
end;
$$;

-- 4. Locations start from their section's list ---------------------------------------------------

-- Adds the products of the location's section's active list that the location does not have, with
-- the list's price and offered state and no stock. Products the location has stay as they are.
-- Returns how many were added, or null when the list is empty.
create or replace function public.fill_from_default_list(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_added integer;
begin
  if not exists (select 1 from public.default_list_items where section = v_kind and slot = 'active') then
    return null;
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override, listed)
  select p_store_id, d.product_id, 0, d.price_override, d.listed
    from public.default_list_items d
    join public.products p on p.id = d.product_id and p.is_active and p.owner_store_id is null
   where d.section = v_kind and d.slot = 'active'
     and (d.price_override is null or d.price_override <= p.mrp)
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke execute on function public.fill_from_default_list(uuid) from public, anon, authenticated;

-- A new location (or one that changes section) starts from the active list; the whole catalogue
-- while that list is empty, as before.
create or replace function public.stores_fill_catalogue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or old.kind is distinct from new.kind then
    if public.fill_from_default_list(new.id) is null then
      perform public.fill_shop_catalogue(new.id);
    end if;
  end if;
  return null;
end;
$$;

-- For the location's console: the size of its section's active list and how many of its products
-- the location does not have.
create or replace function public.location_default_list(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'section', v_kind,
    'products', (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id and p.is_active
                  where d.section = v_kind and d.slot = 'active'),
    'missing', (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id and p.is_active
                 where d.section = v_kind and d.slot = 'active'
                   and not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = d.product_id)));
end;
$$;

create or replace function public.partner_fill_default_list(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce(public.fill_from_default_list(p_store_id), 0);
end;
$$;

-- 5. The backup lists start as today's listings ---------------------------------------------------

do $$
declare
  v_section text;
begin
  foreach v_section in array array['dark_store', 'godown', 'retailer'] loop
    perform public.default_list_replace(v_section, 'backup', 'locations', null, null, null,
      'Copied from the section''s current listings when default lists were added', null);
  end loop;
end $$;
