-- Dark stores and godowns follow their section's active default list (12 Nov 2026).
--
-- 1. Following: every dark store and godown follows its kind's ACTIVE default list. When an admin
--    changes that list (adds, removes, offers or stops an item, sets a list price, or fills the list
--    from a copy), following stores take the change at once. Products taken off the list stop being
--    offered at following stores; their stock stays (as "Fit to the list" does).
-- 2. Customised: a store stops following as soon as its own list departs from the default list
--    through an action at that store: offering an item the list does not have, stopping (or
--    removing) one it has, or setting a different store price. Stock quantities and rack positions
--    do not count. A customised store keeps its list; changes to the default list since then wait
--    for review there (take each one, or keep the store's own), and "Follow the default list again"
--    fits or replaces its inventory with the list (partner_apply_default_list) and follows again.
-- 3. Waiting for first stock: a product that reaches a dark store or godown with no stock (through
--    the default list, "Everywhere", the selected stores or "Add all RATION products") is not
--    offered until stock arrives, so customers never see a category of out-of-stock-by-design
--    items. Its first stock in (an intake, opening or transfer_in line, or stock an admin enters on
--    the inventory screen) offers it. Rows like that made earlier (offered, never any stock) wait too.
-- 4. A new RATION product no longer goes into every dark store and godown (products_fill_locations
--    is gone). Whoever adds a product places it: "+ Add a new product" offers it at this store only,
--    at the stores ticked, or "Everywhere" (on the default list of each section chosen, so every
--    store following that list gets it). Products from the catalogue page or the CSV import reach a
--    store only when an admin adds them there or puts them on a default list.
-- 5. A new dark store or godown starts from its section's active list (an empty list: nothing yet,
--    and it follows the list as it is filled); a new B2B shop still starts from its list, or the whole
--    catalogue while its list is empty. Shops never follow: their owners keep their own list.
-- Only admins change dark-store and godown lists (can_edit_listing, unchanged since 0029); store
-- staff keep stock and rack positions only.

-- 1. Tables ---------------------------------------------------------------------------------------

alter table public.inventory add column waiting_for_stock boolean not null default false;
-- Offered ends the wait, whatever offers it.
create or replace function public.inventory_offered_ends_wait()
returns trigger language plpgsql as $$
begin
  if new.listed then
    new.waiting_for_stock := false;
  end if;
  return new;
end;
$$;
create trigger inventory_offered_ends_wait before insert or update of listed, waiting_for_stock on public.inventory
  for each row execute function public.inventory_offered_ends_wait();
comment on column public.inventory.waiting_for_stock is
  'Not offered until stock arrives: offered by its first intake, opening or transfer_in line (dark stores and godowns).';

-- A dark store or godown that does not follow its default list (no row: it follows).
create table public.store_list_customised (
  store_id uuid primary key references public.stores (id) on delete cascade,
  customised_at timestamptz not null default now(),
  customised_by uuid references public.profiles (id) on delete set null,
  reason text
);

-- Every change to an active default list, product by product, with the list's state after it
-- (listed and price_override are null for a removal).
create table public.default_list_changes (
  id bigserial primary key,
  section text not null check (section in ('dark_store', 'godown', 'retailer')),
  product_id uuid not null references public.products (id) on delete cascade,
  change text not null check (change in ('add', 'remove', 'offer', 'stop', 'price', 'change')),
  listed boolean,
  price_override bigint,
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid references public.profiles (id) on delete set null
);
create index default_list_changes_product_idx on public.default_list_changes (section, product_id, id desc);
create index default_list_changes_time_idx on public.default_list_changes (section, changed_at);

-- A customised store's answer to the latest list change of a product: taken, or kept its own.
create table public.store_list_decisions (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  change_id bigint not null,
  decision text not null check (decision in ('taken', 'kept')),
  decided_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  primary key (store_id, product_id)
);

alter table public.store_list_customised enable row level security;
alter table public.default_list_changes enable row level security;
alter table public.store_list_decisions enable row level security;
create policy "store_list_customised admin read" on public.store_list_customised for select using (public.is_admin());
create policy "default_list_changes admin read" on public.default_list_changes for select using (public.is_admin());
create policy "store_list_decisions admin read" on public.store_list_decisions for select using (public.is_admin());

-- 2. Helpers --------------------------------------------------------------------------------------

-- While on, inventory changes are the default list's own (following, taking a change, stock coming
-- in) and never make a store customised.
create or replace function public.list_sync_set(p_on boolean)
returns text language sql as $$
  select set_config('ration.list_sync', case when p_on then 'on' else '' end, true);
$$;

create or replace function public.store_follows_list(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stores s where s.id = p_store_id and s.kind in ('dark_store', 'godown'))
     and not exists (select 1 from public.store_list_customised c where c.store_id = p_store_id);
$$;

-- Brings the given products (null: all of them) at the given stores in line with the section's
-- active list: the list's price; offered as the list says, except that a product with no stock that
-- is not offered yet waits for its first stock; added (no stock) when missing. RATION products not
-- on the list stop being offered and keep their stock. Returns the rows changed or added.
create or replace function public.list_sync(p_store_ids uuid[], p_section text, p_product_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
  v_n integer;
  v_total integer := 0;
begin
  if coalesce(cardinality(p_store_ids), 0) = 0 then
    return 0;
  end if;
  perform public.list_sync_set(true);
  update public.inventory i
     set price_override = l.price_override,
         listed = l.listed and (i.listed or i.quantity > 0),
         waiting_for_stock = l.listed and not i.listed and i.quantity = 0,
         updated_at = now()
    from public.active_default_list(p_section) l
   where i.store_id = any (p_store_ids) and i.product_id = l.product_id
     and (p_product_ids is null or l.product_id = any (p_product_ids))
     and (i.price_override is distinct from l.price_override
          or i.listed is distinct from (l.listed and (i.listed or i.quantity > 0))
          or i.waiting_for_stock is distinct from (l.listed and not i.listed and i.quantity = 0));
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  insert into public.inventory (store_id, product_id, quantity, price_override, listed, waiting_for_stock)
  select s, l.product_id, 0, l.price_override, false, l.listed
    from unnest(p_store_ids) s cross join public.active_default_list(p_section) l
   where p_product_ids is null or l.product_id = any (p_product_ids)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  update public.inventory i set listed = false, waiting_for_stock = false, updated_at = now()
    from public.products p
   where p.id = i.product_id and p.owner_store_id is null
     and i.store_id = any (p_store_ids) and (p_product_ids is null or i.product_id = any (p_product_ids))
     and (i.listed or i.waiting_for_stock)
     and not exists (select 1 from public.active_default_list(p_section) l where l.product_id = i.product_id);
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  perform set_config('ration.list_sync', v_prev, true);
  return v_total;
end;
$$;

-- The stores following a section's list take a change to these products.
create or replace function public.list_sync_following(p_section text, p_product_ids uuid[])
returns integer language sql security definer set search_path = public as $$
  select public.list_sync(
    (select array_agg(s.id) from public.stores s
      where s.kind = p_section and s.kind in ('dark_store', 'godown')
        and not exists (select 1 from public.store_list_customised c where c.store_id = s.id)),
    p_section, p_product_ids);
$$;

-- How far a store's RATION products are from its section's active list: list products it lacks,
-- list products offered or priced differently, and products it offers that are not on the list.
create or replace function public.store_list_differences(p_store_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  with s as (select kind from public.stores where id = p_store_id),
  list as (select l.* from s, public.active_default_list(s.kind) l)
  select (select count(*)::int from list l
           left join public.inventory i on i.store_id = p_store_id and i.product_id = l.product_id
          where i.product_id is null or (i.listed or i.waiting_for_stock) <> l.listed or i.price_override is distinct from l.price_override)
       + (select count(*)::int from public.inventory i
           join public.products p on p.id = i.product_id and p.owner_store_id is null and p.is_active
          where i.store_id = p_store_id and (i.listed or i.waiting_for_stock)
            and not exists (select 1 from list l where l.product_id = i.product_id));
$$;

-- Stock came in: a product waiting for its first stock is offered.
create or replace function public.offer_when_stocked(p_store_id uuid, p_product_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  if exists (select 1 from public.inventory where store_id = p_store_id and product_id = p_product_id and waiting_for_stock and quantity > 0) then
    perform public.list_sync_set(true);
    update public.inventory set listed = true, waiting_for_stock = false, updated_at = now()
     where store_id = p_store_id and product_id = p_product_id and waiting_for_stock;
    perform set_config('ration.list_sync', v_prev, true);
  end if;
end;
$$;

create or replace function public.stock_movements_offer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.offer_when_stocked(new.store_id, new.product_id);
  return null;
end;
$$;
create trigger stock_movements_offer after insert on public.stock_movements
  for each row when (new.quantity > 0 and new.kind in ('intake', 'opening', 'transfer_in'))
  execute function public.stock_movements_offer();

-- 3. Becoming customised --------------------------------------------------------------------------

-- An inventory change at a following dark store or godown that departs from the default list (and
-- is not the list's own) makes the store customised. Stock and rack positions never do.
create or replace function public.inventory_note_customised()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := coalesce(new.store_id, old.store_id);
  v_product uuid := coalesce(new.product_id, old.product_id);
  v_kind text;
  v_name text;
  v_list record;
  v_on_list boolean;
  v_reason text;
begin
  if coalesce(current_setting('ration.list_sync', true), '') = 'on' then
    return null;
  end if;
  if tg_op = 'UPDATE' and (new.listed or new.waiting_for_stock) = (old.listed or old.waiting_for_stock)
     and new.price_override is not distinct from old.price_override then
    return null;
  end if;
  select kind into v_kind from public.stores where id = v_store;
  if v_kind is null or v_kind not in ('dark_store', 'godown')
     or exists (select 1 from public.store_list_customised where store_id = v_store) then
    return null;
  end if;
  select name || ' ' || unit_label into v_name from public.products where id = v_product and owner_store_id is null;
  if v_name is null then
    return null;
  end if;
  select * into v_list from public.active_default_list(v_kind) l where l.product_id = v_product;
  v_on_list := found;
  if tg_op = 'DELETE' then
    if v_on_list then
      v_reason := 'Removed ' || v_name || ', which is on the default list';
    end if;
  elsif v_on_list then
    if (new.listed or new.waiting_for_stock) and not v_list.listed then
      v_reason := 'Offered ' || v_name || ', which the default list does not offer';
    elsif not (new.listed or new.waiting_for_stock) and v_list.listed then
      v_reason := 'Stopped offering ' || v_name;
    elsif new.price_override is distinct from v_list.price_override then
      v_reason := 'Set its own price for ' || v_name;
    end if;
  elsif new.listed or new.waiting_for_stock then
    v_reason := 'Offered ' || v_name || ', which is not on the default list';
  end if;
  if v_reason is not null then
    insert into public.store_list_customised (store_id, customised_by, reason)
    values (v_store, (select id from public.profiles where id = auth.uid()), v_reason)
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger inventory_note_customised after insert or update of listed, price_override, waiting_for_stock or delete on public.inventory
  for each row execute function public.inventory_note_customised();

-- An MRP cut that clamps store prices is not the store's choice.
create or replace function public.products_clamp_store_prices()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  perform public.list_sync_set(true);
  update public.inventory set price_override = new.mrp where product_id = new.id and price_override > new.mrp;
  perform set_config('ration.list_sync', v_prev, true);
  return null;
end;
$$;

-- 4. Changes to an active list reach following stores ---------------------------------------------

create or replace function public.default_list_items_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_by uuid := (select id from public.profiles where id = auth.uid());
  r record;
begin
  if tg_op = 'INSERT' then
    insert into public.default_list_changes (section, product_id, change, listed, price_override, changed_by)
    select n.section, n.product_id, 'add', n.listed, n.price_override, v_by from newrows n where n.slot = 'active';
    for r in select n.section, array_agg(n.product_id) as ids from newrows n where n.slot = 'active' group by n.section loop
      perform public.list_sync_following(r.section, r.ids);
    end loop;
  elsif tg_op = 'DELETE' then
    -- (a product deleted from the catalogue takes its list rows with it: nothing to log)
    insert into public.default_list_changes (section, product_id, change, changed_by)
    select o.section, o.product_id, 'remove', v_by from oldrows o
     where o.slot = 'active' and exists (select 1 from public.products p where p.id = o.product_id);
    for r in select o.section, array_agg(o.product_id) as ids from oldrows o
              where o.slot = 'active' and exists (select 1 from public.products p where p.id = o.product_id) group by o.section loop
      perform public.list_sync_following(r.section, r.ids);
    end loop;
  else
    insert into public.default_list_changes (section, product_id, change, listed, price_override, changed_by)
    select n.section, n.product_id,
           case when o.listed is distinct from n.listed and o.price_override is distinct from n.price_override then 'change'
                when o.listed is distinct from n.listed then case when n.listed then 'offer' else 'stop' end
                else 'price' end,
           n.listed, n.price_override, v_by
      from newrows n join oldrows o on o.section = n.section and o.slot = n.slot and o.product_id = n.product_id
     where n.slot = 'active' and (o.listed is distinct from n.listed or o.price_override is distinct from n.price_override);
    for r in select n.section, array_agg(n.product_id) as ids
               from newrows n join oldrows o on o.section = n.section and o.slot = n.slot and o.product_id = n.product_id
              where n.slot = 'active' and (o.listed is distinct from n.listed or o.price_override is distinct from n.price_override)
              group by n.section loop
      perform public.list_sync_following(r.section, r.ids);
    end loop;
  end if;
  return null;
end;
$$;
create trigger default_list_items_added after insert on public.default_list_items
  referencing new table as newrows for each statement execute function public.default_list_items_changed();
create trigger default_list_items_removed after delete on public.default_list_items
  referencing old table as oldrows for each statement execute function public.default_list_items_changed();
create trigger default_list_items_edited after update on public.default_list_items
  referencing old table as oldrows new table as newrows for each statement execute function public.default_list_items_changed();

-- Filling a list from a copy changes only what differs (so following stores see real changes, not
-- every product taken off and put back). Waiting products count as offered.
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

  create temp table if not exists default_list_source (product_id uuid primary key, price_override bigint, listed boolean) on commit drop;
  truncate default_list_source;
  if p_source = 'locations' then
    insert into default_list_source
    select i.product_id,
           case when count(distinct i.price_override) = 1 and bool_and(i.price_override is not null)
                then min(i.price_override) end,
           bool_or(i.listed or i.waiting_for_stock)
      from public.inventory i
      join public.stores s on s.id = i.store_id and s.kind = p_section
      join public.products p on p.id = i.product_id and p.owner_store_id is null
     group by i.product_id;
  elsif p_source = 'location' then
    insert into default_list_source
    select i.product_id, i.price_override, i.listed or i.waiting_for_stock
      from public.inventory i
      join public.products p on p.id = i.product_id and p.owner_store_id is null
     where i.store_id = p_store_id;
  elsif p_source = 'list' then
    insert into default_list_source
    select product_id, price_override, listed from public.default_list_items where section = p_from_section and slot = p_from_slot;
  elsif p_source = 'catalogue' then
    insert into default_list_source
    select p.id, null, true from public.products p where p.owner_store_id is null and p.is_active;
  end if;
  select count(*) into v_count from default_list_source;

  delete from public.default_list_items d
   where d.section = p_section and d.slot = p_slot
     and not exists (select 1 from default_list_source x where x.product_id = d.product_id);
  insert into public.default_list_items (section, slot, product_id, price_override, listed)
  select p_section, p_slot, x.product_id, x.price_override, x.listed from default_list_source x
  on conflict (section, slot, product_id) do update set price_override = excluded.price_override, listed = excluded.listed
   where (default_list_items.price_override, default_list_items.listed) is distinct from (excluded.price_override, excluded.listed);
  truncate default_list_source;
  update public.default_lists set note = p_note, updated_at = now(), updated_by = p_actor where section = p_section and slot = p_slot;
  return v_count;
end;
$$;
revoke execute on function public.default_list_replace(text, text, text, uuid, text, text, text, uuid) from public, anon, authenticated;

-- The six lists, and for the active dark-store and godown lists how many stores follow them.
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
             'offered', (select count(*) from public.default_list_items i where i.section = l.section and i.slot = l.slot and i.listed),
             'following', case when l.slot = 'active' and l.section in ('dark_store', 'godown') then
                            (select count(*) from public.stores s where s.kind = l.section
                              and not exists (select 1 from public.store_list_customised c where c.store_id = s.id)) end,
             'customised', case when l.slot = 'active' and l.section in ('dark_store', 'godown') then
                             (select count(*) from public.stores s join public.store_list_customised c on c.store_id = s.id where s.kind = l.section) end)
           order by array_position(array['dark_store', 'godown', 'retailer'], l.section), l.slot)
      from public.default_lists l
      left join public.profiles pr on pr.id = l.updated_by), '[]');
end;
$$;

-- 5. Locations start from, fill from and fit to their list ----------------------------------------

-- A dark store or godown gets the list's offered products waiting for their first stock; a shop
-- gets them offered, as before.
create or replace function public.fill_from_default_list(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_added integer;
begin
  if not exists (select 1 from public.default_list_items where section = v_kind and slot = 'active') then
    return null;
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override, listed, waiting_for_stock)
  select p_store_id, l.product_id, 0, l.price_override,
         l.listed and v_kind = 'retailer', l.listed and v_kind <> 'retailer'
    from public.active_default_list(v_kind) l
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke execute on function public.fill_from_default_list(uuid) from public, anon, authenticated;

-- A new dark store or godown starts from its list (an empty list: nothing yet); a new shop from its
-- list or, while that is empty, the whole catalogue.
create or replace function public.stores_fill_catalogue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or old.kind is distinct from new.kind then
    if public.fill_from_default_list(new.id) is null and new.kind = 'retailer' then
      perform public.fill_shop_catalogue(new.id);
    end if;
  end if;
  return null;
end;
$$;

-- "Add all RATION products not here": at a dark store or godown they wait for their first stock.
create or replace function public.fill_shop_catalogue(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_shop boolean := (select kind = 'retailer' from public.stores where id = p_store_id);
  v_added integer;
begin
  insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
  select p_store_id, p.id, 0, coalesce(v_shop, true), not coalesce(v_shop, true)
    from public.products p
   where p.owner_store_id is null and p.is_active
     and not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p.id)
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke execute on function public.fill_shop_catalogue(uuid) from public, anon, authenticated;

drop trigger products_fill_locations on public.products;
drop function public.products_fill_locations();

-- What each way would change (waiting products count as offered).
create or replace function public.location_default_list(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    with list as (select * from public.active_default_list(v_kind)),
    other as (
      select i.* from public.inventory i
        join public.products p on p.id = i.product_id and p.owner_store_id is null
       where i.store_id = p_store_id and not exists (select 1 from list l where l.product_id = i.product_id)
    )
    select jsonb_build_object(
      'section', v_kind,
      'products', (select count(*) from list),
      'missing', (select count(*) from list l where not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = l.product_id)),
      'to_update', (select count(*) from list l join public.inventory i on i.store_id = p_store_id and i.product_id = l.product_id
                     where i.price_override is distinct from l.price_override or (i.listed or i.waiting_for_stock) is distinct from l.listed),
      'not_on_list', (select count(*) from other),
      'not_on_list_offered', (select count(*) from other where listed or waiting_for_stock),
      'not_on_list_held', (select count(*) from other where reserved > 0),
      'not_on_list_stock', (select count(*) from other where quantity > 0 and reserved = 0),
      'own_items', (select count(*) from public.inventory i join public.products p on p.id = i.product_id and p.owner_store_id = p_store_id where i.store_id = p_store_id))
  );
end;
$$;

-- Fit or replace (0044). A dark store or godown then follows its list again: list products with
-- no stock that are not offered yet wait for their first stock, and the changes it had not taken
-- are no longer waiting for review. Shops work as before.
create or replace function public.partner_apply_default_list(p_store_id uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_added integer;
  v_updated integer;
  v_stopped integer := 0;
  v_removed jsonb := '{"changed": 0, "skipped": 0}';
  v_other uuid[];
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_mode not in ('fit', 'replace') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.active_default_list(v_kind)) then
    raise exception 'LIST_EMPTY' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(i.product_id), '{}') into v_other
    from public.inventory i
    join public.products p on p.id = i.product_id and p.owner_store_id is null
   where i.store_id = p_store_id and not exists (select 1 from public.active_default_list(v_kind) l where l.product_id = i.product_id);

  if v_kind in ('dark_store', 'godown') then
    perform public.list_sync_set(true);
    if p_mode = 'replace' and cardinality(v_other) > 0 then
      v_removed := public.partner_bulk_update(p_store_id, v_other, 'remove');
    end if;
    select count(*) into v_updated from public.active_default_list(v_kind) l
      join public.inventory i on i.store_id = p_store_id and i.product_id = l.product_id
     where i.price_override is distinct from l.price_override or (i.listed or i.waiting_for_stock) is distinct from l.listed;
    select count(*) into v_added from public.active_default_list(v_kind) l
     where not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = l.product_id);
    select count(*) into v_stopped from public.inventory i
     where i.store_id = p_store_id and i.product_id = any (v_other) and (i.listed or i.waiting_for_stock);
    perform public.list_sync(array[p_store_id], v_kind, null);
    delete from public.store_list_customised where store_id = p_store_id;
    delete from public.store_list_decisions where store_id = p_store_id;
    perform set_config('ration.list_sync', v_prev, true);
  else
    update public.inventory i set price_override = l.price_override, listed = l.listed, updated_at = now()
      from public.active_default_list(v_kind) l
     where i.store_id = p_store_id and i.product_id = l.product_id
       and (i.price_override is distinct from l.price_override or i.listed is distinct from l.listed);
    get diagnostics v_updated = row_count;
    insert into public.inventory (store_id, product_id, quantity, price_override, listed)
    select p_store_id, l.product_id, 0, l.price_override, l.listed from public.active_default_list(v_kind) l
    on conflict do nothing;
    get diagnostics v_added = row_count;
    if p_mode = 'replace' and cardinality(v_other) > 0 then
      v_removed := public.partner_bulk_update(p_store_id, v_other, 'remove');
    end if;
    update public.inventory set listed = false, updated_at = now()
     where store_id = p_store_id and product_id = any (v_other) and listed;
    get diagnostics v_stopped = row_count;
  end if;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'stopped', v_stopped,
                            'removed', (v_removed->>'changed')::int, 'kept_for_orders', (v_removed->>'skipped')::int);
end;
$$;

-- 6. Listing tools: waiting products --------------------------------------------------------------

-- A stock change from a register line for a product the location does not have yet: at a following
-- dark store or godown the list decides whether it is offered (not on the list: not offered).
create or replace function public.apply_stock_change(p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text, p_cost bigint default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_inv public.inventory%rowtype;
  v_kind text;
begin
  if not exists (select 1 from public.inventory where store_id = p_store_id and product_id = p_product_id) then
    if public.store_follows_list(p_store_id) then
      v_kind := (select kind from public.stores where id = p_store_id);
      perform public.list_sync(array[p_store_id], v_kind, array[p_product_id]);
      insert into public.inventory (store_id, product_id, quantity, listed) values (p_store_id, p_product_id, 0, false) on conflict do nothing;
    else
      insert into public.inventory (store_id, product_id, quantity) values (p_store_id, p_product_id, 0) on conflict do nothing;
    end if;
  end if;
  select * into v_inv from public.inventory where store_id = p_store_id and product_id = p_product_id for update;
  if v_inv.quantity + p_delta < v_inv.reserved and not p_force then
    raise exception 'STOCK_BELOW_RESERVED:%', v_inv.reserved using errcode = 'P0001';
  end if;
  if v_inv.quantity + p_delta < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  perform public.set_stock_context(p_kind, p_ref, p_note, p_cost);
  update public.inventory set quantity = quantity + p_delta, updated_at = now() where store_id = p_store_id and product_id = p_product_id;
  perform public.set_stock_context(null);
  return v_inv.quantity + p_delta;
end;
$$;
revoke execute on function public.apply_stock_change(uuid, uuid, integer, text, text, text, bigint, boolean) from public, anon, authenticated;

-- Offering a product (or stopping it) ends its wait; at a dark store or godown a product added with
-- no stock waits for its first stock, and stock an admin enters for a waiting product offers it.
create or replace function public.partner_set_listing(p_store_id uuid, p_product_id uuid, p_quantity integer, p_price bigint default null, p_listed boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current integer;
  v_owner uuid := (select owner_store_id from public.products where id = p_product_id);
  v_shop boolean := (select kind = 'retailer' from public.stores where id = p_store_id);
  v_wait boolean := not coalesce(v_shop, true) and coalesce(p_listed, true) and p_quantity = 0;
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_owner is not null and v_owner <> p_store_id then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.inventory (store_id, product_id, quantity, price_override, listed, waiting_for_stock)
  values (p_store_id, p_product_id, 0, p_price, coalesce(p_listed, true) and not v_wait, v_wait)
  on conflict (store_id, product_id) do update
    set price_override = excluded.price_override,
        listed = coalesce(p_listed, true),
        waiting_for_stock = public.inventory.waiting_for_stock and not coalesce(p_listed, true),
        updated_at = now();
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  if p_quantity <> v_current then
    perform public.apply_stock_change(p_store_id, p_product_id, p_quantity - v_current, 'count', null, 'Listing update', null, true);
  end if;
  perform public.offer_when_stocked(p_store_id, p_product_id);
end;
$$;

create or replace function public.partner_bulk_update(p_store_id uuid, p_product_ids uuid[], p_action text, p_value numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_changed integer := 0;
  v_skipped integer := 0;
  v_price bigint;
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_action not in ('offer', 'stop', 'remove', 'price_ration', 'price_off_mrp', 'price_vs_ration', 'stock')
     or (p_action = 'price_off_mrp' and (p_value is null or p_value < 0 or p_value >= 100))
     or (p_action = 'price_vs_ration' and (p_value is null or p_value <= -100 or p_value > 1000))
     or (p_action = 'stock' and (p_value is null or p_value < 0 or p_value <> trunc(p_value))) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(array_length(p_product_ids, 1), 0) > 20000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;

  for v_row in
    select i.product_id, i.quantity, i.reserved, p.mrp, p.price, p.owner_store_id
      from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and i.product_id = any (p_product_ids)
     for update of i
  loop
    if p_action = 'offer' then
      update public.inventory set listed = true, waiting_for_stock = false where store_id = p_store_id and product_id = v_row.product_id;
    elsif p_action = 'stop' then
      update public.inventory set listed = false, waiting_for_stock = false where store_id = p_store_id and product_id = v_row.product_id;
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
      perform public.offer_when_stocked(p_store_id, v_row.product_id);
    end if;
    v_changed := v_changed + 1;
  end loop;
  return jsonb_build_object('changed', v_changed, 'skipped', v_skipped);
end;
$$;

-- The spreadsheet import (0029): "offered" yes or no ends a product's wait; stock offers a waiting
-- product; a product new to a dark store or godown with no stock waits.
create or replace function public.partner_import_listing(p_store_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_row jsonb;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_ids uuid[];
  v_shelves uuid[];
  v_new_id uuid;
  v_price bigint;
  v_mrp bigint;
  v_stock integer;
  v_name text;
  v_unit text;
  v_offered boolean;
  v_new_row boolean;
  v_created boolean;
  v_added integer := 0;
  v_updated integer := 0;
  v_created_items integer := 0;
  v_errors jsonb := '[]';
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    begin
      v_created := false;
      v_new_row := false;
      v_price := nullif(v_row->>'price', '')::bigint;
      v_mrp := nullif(v_row->>'mrp', '')::bigint;
      v_stock := nullif(v_row->>'stock', '')::integer;
      v_name := nullif(trim(v_row->>'name'), '');
      v_unit := nullif(trim(v_row->>'unit'), '');
      v_offered := (v_row->>'offered')::boolean;
      if v_stock is not null and v_stock < 0 then
        raise exception 'INVALID_QUANTITY';
      end if;

      if nullif(v_row->>'product_id', '') is not null then
        select * into v_product from public.products where id = (v_row->>'product_id')::uuid;
        if not found then
          raise exception 'UNKNOWN_PRODUCT';
        end if;
      elsif v_name is not null then
        select array_agg(p.id) into v_ids from public.products p
         where lower(p.name) = lower(v_name) and (v_unit is null or lower(p.unit_label) = lower(v_unit))
           and ((p.owner_store_id is null and p.is_active) or p.owner_store_id = p_store_id);
        if coalesce(array_length(v_ids, 1), 0) > 1 then
          raise exception 'AMBIGUOUS';
        elsif coalesce(array_length(v_ids, 1), 0) = 1 then
          select * into v_product from public.products where id = v_ids[1];
        elsif v_kind = 'retailer' and v_mrp is not null and v_price is not null and nullif(trim(v_row->>'sub_category'), '') is not null then
          -- the shop's own item, on the named sub category (within the named category when given)
          select array_agg(c.id) into v_shelves from public.store_categories(p_store_id, true) c
           where lower(c.name) = lower(trim(v_row->>'sub_category'))
             and (nullif(trim(v_row->>'category'), '') is null
                  or exists (select 1 from public.store_categories(p_store_id, true) pc where pc.id = c.parent_id and lower(pc.name) = lower(trim(v_row->>'category'))));
          if coalesce(array_length(v_shelves, 1), 0) <> 1 then
            raise exception 'UNKNOWN_CATEGORY';
          end if;
          if v_unit is null then
            raise exception 'UNIT_REQUIRED';
          end if;
          v_new_id := public.partner_add_item(p_store_id, v_name, v_unit, v_shelves[1], v_mrp, v_price, 0, 0);
          select * into v_product from public.products where id = v_new_id;
          v_created := true;
        else
          raise exception 'NOT_IN_CATALOGUE';
        end if;
      else
        raise exception 'UNKNOWN_PRODUCT';
      end if;

      if v_product.owner_store_id is not null and v_product.owner_store_id <> p_store_id then
        raise exception 'UNKNOWN_PRODUCT';
      end if;
      if v_price is not null and (v_price <= 0 or v_price > v_product.mrp) then
        raise exception 'PRICE_ABOVE_MRP';
      end if;
      select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_product.id for update;
      if not found then
        if not v_product.is_active and v_product.owner_store_id is null then
          raise exception 'UNKNOWN_PRODUCT';
        end if;
        insert into public.inventory (store_id, product_id, quantity, price_override, listed, waiting_for_stock)
        values (p_store_id, v_product.id, 0, case when v_product.owner_store_id is null then v_price end,
                coalesce(v_offered, true) and (v_kind = 'retailer' or coalesce(v_stock, 0) > 0),
                coalesce(v_offered, true) and v_kind <> 'retailer' and coalesce(v_stock, 0) = 0)
        returning * into v_inv;
        v_new_row := true;
        v_added := v_added + 1;
      elsif v_created then
        v_created_items := v_created_items + 1;
      else
        v_updated := v_updated + 1;
      end if;
      if v_product.owner_store_id is not null then
        -- the shop's own item: its price is the item's own price, and empty keeps it
        if v_price is not null then
          update public.products set price = v_price where id = v_product.id;
        end if;
        update public.inventory set listed = coalesce(v_offered, listed) where store_id = p_store_id and product_id = v_product.id;
      elsif v_offered is null or v_new_row then
        update public.inventory set price_override = v_price where store_id = p_store_id and product_id = v_product.id;
      else
        update public.inventory set price_override = v_price, listed = v_offered, waiting_for_stock = false
         where store_id = p_store_id and product_id = v_product.id;
      end if;
      if v_stock is not null and v_stock <> v_inv.quantity then
        perform public.apply_stock_change(p_store_id, v_product.id, v_stock - v_inv.quantity, 'count', null, 'Spreadsheet import', null, true);
      end if;
      perform public.offer_when_stocked(p_store_id, v_product.id);
    exception when others then
      v_errors := v_errors || jsonb_build_object('line', v_row->'line', 'error', split_part(sqlerrm, ':', 1));
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'created', v_created_items, 'errors', v_errors);
end;
$$;

-- 7. "+ Add a new product": where it goes ---------------------------------------------------------

-- p_placement: 'store' (this store only), 'stores' (this store and p_store_ids, dark stores and
-- godowns) or 'everywhere' (onto the active default list of each section in p_lists, default this
-- store's: every store following that list gets it; this store gets it too). Wherever it goes it
-- waits for its first stock; the opening stock goes in at this store and offers it here.
drop function public.admin_add_product(uuid, text, text, uuid, bigint, bigint, numeric, integer, text);
create function public.admin_add_product(
  p_store_id uuid,
  p_name text,
  p_unit_label text,
  p_category_id uuid,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_quantity integer default 0,
  p_description text default null,
  p_placement text default 'store',
  p_store_ids uuid[] default null,
  p_lists text[] default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_id uuid;
  v_targets uuid[] := array[p_store_id];
  v_lists text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind = 'retailer' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null
     or coalesce(p_placement, '') not in ('store', 'stores', 'everywhere') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_placement = 'stores' then
    if exists (select 1 from unnest(coalesce(p_store_ids, '{}')) x left join public.stores s on s.id = x where s.id is null or s.kind = 'retailer') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    v_targets := array(select distinct x from unnest(array[p_store_id] || coalesce(p_store_ids, '{}')) x);
  elsif p_placement = 'everywhere' then
    v_lists := coalesce(p_lists, array[v_store.kind]);
    if cardinality(v_lists) = 0 or exists (select 1 from unnest(v_lists) k where k not in ('dark_store', 'godown')) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end if;
  -- A sub category of RATION's tree: a category below a department, with no categories under it.
  if not exists (select 1 from public.categories c where c.id = p_category_id and c.owner_store_id is null and c.parent_id is not null)
     or exists (select 1 from public.categories c where c.parent_id = p_category_id) then
    raise exception 'NEEDS_SUB_CATEGORY' using errcode = 'P0001';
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
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate)
  values (p_category_id, trim(p_name),
          trim(both '-' from regexp_replace(lower(trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
          nullif(trim(p_description), ''), trim(p_unit_label), p_mrp, p_price, coalesce(p_tax_rate, 0))
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  if p_placement = 'everywhere' then
    -- offered at RATION's price on each list; following stores get it, waiting for stock
    insert into public.default_list_items (section, slot, product_id) select k, 'active', v_id from unnest(v_lists) k on conflict do nothing;
    update public.default_lists set updated_at = now(), updated_by = auth.uid(), note = 'Edited' where slot = 'active' and section = any (v_lists);
  end if;
  insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
  select t, v_id, 0, false, true from unnest(v_targets) t
  on conflict (store_id, product_id) do nothing;
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (new product)');
  end if;
  return v_id;
end;
$$;
revoke execute on function public.admin_add_product(uuid, text, text, uuid, bigint, bigint, numeric, integer, text, text, uuid[], text[]) from public, anon;
grant execute on function public.admin_add_product(uuid, text, text, uuid, bigint, bigint, numeric, integer, text, text, uuid[], text[]) to authenticated;

-- 8. Following, review and follow again (admins, from the inventory tab) --------------------------

-- The list changes a customised store has not taken: per product, the latest change since the store
-- was customised, where the store differs from the list and has not answered that change.
create or replace function public.pending_list_changes(p_store_id uuid)
returns table (product_id uuid, change_id bigint, change text, changed_at timestamptz, changed_by uuid,
               on_list boolean, list_listed boolean, list_price bigint,
               at_store boolean, store_listed boolean, store_waiting boolean, store_price bigint, quantity integer)
language sql stable security definer set search_path = public as $$
  with st as (
    select s.kind, c.customised_at from public.stores s join public.store_list_customised c on c.store_id = s.id
     where s.id = p_store_id and s.kind in ('dark_store', 'godown')
  ), latest as (
    select distinct on (ch.product_id) ch.product_id, ch.id, ch.change, ch.changed_at, ch.changed_by
      from public.default_list_changes ch join st on ch.section = st.kind and ch.changed_at > st.customised_at
     order by ch.product_id, ch.id desc
  ), list as (
    select l.* from st cross join public.active_default_list(st.kind) l
  )
  select x.product_id, x.id, x.change, x.changed_at, x.changed_by,
         l.product_id is not null, l.listed, l.price_override,
         i.product_id is not null, i.listed, i.waiting_for_stock, i.price_override, i.quantity
    from latest x
    join public.products p on p.id = x.product_id and p.is_active
    left join list l on l.product_id = x.product_id
    left join public.inventory i on i.store_id = p_store_id and i.product_id = x.product_id
    left join public.store_list_decisions d on d.store_id = p_store_id and d.product_id = x.product_id
   where (d.change_id is null or d.change_id < x.id)
     and case when l.product_id is not null
              then i.product_id is null or (i.listed or i.waiting_for_stock) <> l.listed or i.price_override is distinct from l.price_override
              else i.product_id is not null and (i.listed or i.waiting_for_stock) end;
$$;
revoke execute on function public.pending_list_changes(uuid) from public, anon, authenticated;

-- A dark store's or godown's place against its default list: following, or customised (when, by
-- whom, why) with the number of list changes since then that it has not taken.
create or replace function public.location_following(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_c public.store_list_customised%rowtype;
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_kind not in ('dark_store', 'godown') then
    return jsonb_build_object('section', v_kind, 'follows', null);
  end if;
  select * into v_c from public.store_list_customised where store_id = p_store_id;
  return jsonb_build_object(
    'section', v_kind,
    'follows', not found,
    'list_products', (select count(*) from public.active_default_list(v_kind)),
    'customised_at', v_c.customised_at,
    'customised_by', (select full_name from public.profiles where id = v_c.customised_by),
    'reason', v_c.reason,
    'new_changes', case when found then (select count(*) from public.pending_list_changes(p_store_id)) else 0 end,
    'differences', case when found then public.store_list_differences(p_store_id) else 0 end);
end;
$$;

-- The changes for the Review view, newest first, with the list's and the store's side.
create or replace function public.location_list_changes(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'product_id', c.product_id, 'name', p.name, 'unit_label', p.unit_label, 'mrp', p.mrp, 'ration_price', p.price,
             'change', c.change, 'changed_at', c.changed_at, 'changed_by', pr.full_name,
             'on_list', c.on_list, 'list_listed', c.list_listed, 'list_price', c.list_price,
             'at_store', c.at_store, 'store_listed', c.store_listed, 'store_waiting', c.store_waiting, 'store_price', c.store_price, 'quantity', c.quantity)
           order by c.change_id desc)
      from public.pending_list_changes(p_store_id) c
      join public.products p on p.id = c.product_id
      left join public.profiles pr on pr.id = c.changed_by), '[]');
end;
$$;

-- Take one change (the store gets the list's state of that product: offered or not, price, added
-- with no stock waiting for it) or keep the store's own. The store stays customised.
create or replace function public.admin_decide_list_change(p_store_id uuid, p_product_id uuid, p_take boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_change bigint;
begin
  if not public.can_edit_listing(p_store_id) or v_kind not in ('dark_store', 'godown') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select c.change_id into v_change from public.pending_list_changes(p_store_id) c where c.product_id = p_product_id;
  if v_change is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_take then
    perform public.list_sync(array[p_store_id], v_kind, array[p_product_id]);
  end if;
  insert into public.store_list_decisions (store_id, product_id, change_id, decision, decided_by)
  values (p_store_id, p_product_id, v_change, case when p_take then 'taken' else 'kept' end, (select id from public.profiles where id = auth.uid()))
  on conflict (store_id, product_id) do update
    set change_id = excluded.change_id, decision = excluded.decision, decided_at = now(), decided_by = excluded.decided_by;
  return jsonb_build_object('taken', p_take, 'left', (select count(*) from public.pending_list_changes(p_store_id)));
end;
$$;

revoke execute on function public.list_sync_set(boolean) from public, anon, authenticated;
revoke execute on function public.store_follows_list(uuid) from public, anon, authenticated;
revoke execute on function public.list_sync(uuid[], text, uuid[]) from public, anon, authenticated;
revoke execute on function public.list_sync_following(text, uuid[]) from public, anon, authenticated;
revoke execute on function public.store_list_differences(uuid) from public, anon, authenticated;
revoke execute on function public.offer_when_stocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.stock_movements_offer() from public, anon, authenticated;
revoke execute on function public.inventory_note_customised() from public, anon, authenticated;
revoke execute on function public.inventory_offered_ends_wait() from public, anon, authenticated;
revoke execute on function public.default_list_items_changed() from public, anon, authenticated;
revoke execute on function public.location_following(uuid) from public, anon;
revoke execute on function public.location_list_changes(uuid) from public, anon;
revoke execute on function public.admin_decide_list_change(uuid, uuid, boolean) from public, anon;
grant execute on function public.location_following(uuid) to authenticated;
grant execute on function public.location_list_changes(uuid) to authenticated;
grant execute on function public.admin_decide_list_change(uuid, uuid, boolean) to authenticated;

-- 9. Existing data --------------------------------------------------------------------------------

-- Offered at a dark store or godown with no stock ever in (the new-product trigger put them there):
-- not offered until their first stock comes in.
update public.inventory i set listed = false, waiting_for_stock = true
  from public.stores s
 where s.id = i.store_id and s.kind in ('dark_store', 'godown')
   and i.listed and i.quantity = 0 and i.reserved = 0
   and not exists (select 1 from public.stock_movements m where m.store_id = i.store_id and m.product_id = i.product_id and m.quantity > 0);

-- Stores that already match their active list follow it; the others start customised, for an
-- admin to review and follow again.
insert into public.store_list_customised (store_id, reason)
select s.id, 'Its inventory differed from the default list when following began'
  from public.stores s
 where s.kind in ('dark_store', 'godown') and public.store_list_differences(s.id) > 0;
