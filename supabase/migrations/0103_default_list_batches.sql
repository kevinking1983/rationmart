-- Batches on the backup default lists, and "no photo, no active list" (25 Nov 2026, the new default
-- list from the photo set images-v1, point 5).
--
-- 1. Batches: every product on a section's backup list belongs to one numbered batch with a label
--    ("Batch 2 · no photo · 25 Nov 2026"). What was on the backup lists before this migration is
--    Batch 1 of each section. A batch is made by parking products (default_list_park: off the
--    active list onto the backup list), by parking the products without a photo
--    (default_list_park_without_photos), or by saving a copy onto the backup list (the copy becomes
--    a new batch). "Move back to active" (default_list_unpark) moves a whole batch, or some of its
--    products, back onto the active list; "Restore from the backup list" now restores one chosen
--    batch (the active list becomes a copy of that batch; the batch stays on the backup list).
-- 2. No photo, no active list: from now on a product with no photo never goes onto an active list.
--    Adding one (the list's "Add a product", a copy onto the active list, a restore, "+ Add a new
--    product" everywhere) puts it on the backup list instead, in the section's "no photo" batch of
--    the day; removing a product's last photo parks it the same way; and a product without a photo
--    cannot move back to active. Products already on an active list without a photo stay there
--    until an admin presses "Park products without a photo" (deliberately not run here: the owner
--    runs it from the Console once the photo import is done).
-- Stores following an active list take every change as before (0069): products parked stop being
-- offered there (their stock stays), products moved back are offered (waiting for their first stock).

-- 1. Tables ---------------------------------------------------------------------------------------

create table public.default_list_batches (
  section text not null check (section in ('dark_store', 'godown', 'retailer')),
  number integer not null check (number > 0),
  label text not null,
  created_at timestamptz default now(),
  created_by uuid null references public.profiles (id) on delete set null,
  primary key (section, number)
);
alter table public.default_list_batches enable row level security;
create policy "default_list_batches admin read" on public.default_list_batches for select using (public.is_admin());

-- What is on the backup lists today is Batch 1 of each section (made even when a list is empty, so
-- the next batch is Batch 2 everywhere).
insert into public.default_list_batches (section, number, label)
select s, 1, 'Batch 1 · the backup list of ' || to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY')
  from unnest(array['dark_store', 'godown', 'retailer']) s;

-- For 'backup' rows, the batch the product belongs to; null on 'active' rows.
alter table public.default_list_items add column batch integer;
update public.default_list_items set batch = 1 where slot = 'backup';
alter table public.default_list_items
  add constraint default_list_items_batch_fkey foreign key (section, batch) references public.default_list_batches (section, number),
  add constraint default_list_items_batch_slot check ((slot = 'backup') = (batch is not null));
create index default_list_items_batch_idx on public.default_list_items (section, batch) where batch is not null;
comment on column public.default_list_items.batch is
  'Backup rows: the batch the product belongs to (public.default_list_batches). Null on active rows.';

-- 2. Helpers --------------------------------------------------------------------------------------

-- A photo: at least one non-empty image path.
create or replace function core.has_photo(p_images text[])
returns boolean language sql immutable as $$
  select exists (select 1 from unnest(coalesce(p_images, '{}')) x where nullif(trim(x), '') is not null);
$$;

create or replace function core.default_list_today()
returns text language sql stable as $$
  select to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
$$;

-- The person acting (null for the service key or the database itself).
create or replace function core.default_list_actor()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where id = auth.uid();
$$;

-- A new batch on a section's backup list: the next number, "Batch N · <label>". A label that
-- already starts with "Batch <number>" has that part replaced by the real number.
create or replace function core.default_list_new_batch(p_section text, p_label text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
  v_label text := nullif(trim(regexp_replace(coalesce(p_label, ''), '^\s*batch\s*[0-9]+\s*[·:–-]?\s*', '', 'i')), '');
begin
  -- One numbering at a time per section.
  perform 1 from public.default_lists where section = p_section and slot = 'backup' for update;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(max(number), 0) + 1 into v_n from public.default_list_batches where section = p_section;
  insert into public.default_list_batches (section, number, label, created_by)
  values (p_section, v_n, 'Batch ' || v_n || coalesce(' · ' || v_label, ''), core.default_list_actor());
  return v_n;
end;
$$;

-- The section's "no photo" batch of the day (India time), made when there is none yet: products
-- turned away from the active list for want of a photo gather there.
create or replace function core.default_list_no_photo_batch(p_section text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  perform 1 from public.default_lists where section = p_section and slot = 'backup' for update;
  select number into v_n from public.default_list_batches
   where section = p_section and label = 'Batch ' || number || ' · no photo · ' || core.default_list_today()
   order by number desc limit 1;
  return coalesce(v_n, core.default_list_new_batch(p_section, 'no photo · ' || core.default_list_today()));
end;
$$;

-- Moves the given products that are on the section's active list onto its backup list in the
-- batch (each keeps its list price and offered setting; one already on the backup list moves into
-- this batch with the active list's values). Following stores stop offering them (0069 triggers).
-- Returns how many moved.
create or replace function core.default_list_to_backup(p_section text, p_product_ids uuid[], p_batch integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  insert into public.default_list_items (section, slot, product_id, price_override, listed, batch)
  select d.section, 'backup', d.product_id, d.price_override, d.listed, p_batch
    from public.default_list_items d
   where d.section = p_section and d.slot = 'active' and d.product_id = any (p_product_ids)
  on conflict (section, slot, product_id) do update
    set batch = excluded.batch, price_override = excluded.price_override, listed = excluded.listed;
  delete from public.default_list_items where section = p_section and slot = 'active' and product_id = any (p_product_ids);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Who changed a list last and how (as every other default-list action does).
create or replace function core.default_list_noted(p_section text, p_slot text, p_note text)
returns void language sql security definer set search_path = public as $$
  update public.default_lists set note = p_note, updated_at = now(), updated_by = core.default_list_actor()
   where section = p_section and slot = p_slot;
$$;

-- Admins, and the service key (the catalogue import) or the database itself.
create or replace function core.default_list_admin_or_service()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() and public.current_role() is not null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- A backup row always has a batch, an active row never: a backup row added without one goes into
-- the section's newest batch (e.g. a new size of a product on the backup list, 0072).
create or replace function public.default_list_items_batch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.slot = 'active' then
    new.batch := null;
  elsif new.batch is null then
    new.batch := coalesce((select max(number) from public.default_list_batches where section = new.section),
                          core.default_list_new_batch(new.section, null));
  end if;
  return new;
end;
$$;
create trigger default_list_items_batch before insert on public.default_list_items
  for each row execute function public.default_list_items_batch();

-- 3. Park, move back ------------------------------------------------------------------------------

-- Moves the products from the section's active list to its backup list under a new batch with
-- this label (price and offered setting kept) and returns the batch number. RATION products on
-- neither list go onto the backup list in that batch too (RATION's price, offered), so an import
-- can place new products there; products only on the backup list stay in their batch. Nothing to
-- move: no batch is made and the result is null. Admins and the service key.
create or replace function public.default_list_park(p_section text, p_product_ids uuid[], p_label text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_batch integer;
  v_moved integer;
  v_new integer;
  v_label text;
begin
  perform core.default_list_admin_or_service();
  if p_section is null or p_section not in ('dark_store', 'godown', 'retailer') or p_product_ids is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if cardinality(p_product_ids) > 20000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.products p
                  where p.id = any (p_product_ids) and p.owner_store_id is null
                    and (exists (select 1 from public.default_list_items d where d.section = p_section and d.slot = 'active' and d.product_id = p.id)
                         or not exists (select 1 from public.default_list_items d where d.section = p_section and d.product_id = p.id))) then
    return null;
  end if;
  v_batch := core.default_list_new_batch(p_section, p_label);
  v_moved := core.default_list_to_backup(p_section, p_product_ids, v_batch);
  insert into public.default_list_items (section, slot, product_id, price_override, listed, batch)
  select p_section, 'backup', p.id, null, true, v_batch
    from public.products p
   where p.id = any (p_product_ids) and p.owner_store_id is null
     and not exists (select 1 from public.default_list_items d where d.section = p_section and d.product_id = p.id)
  on conflict do nothing;
  get diagnostics v_new = row_count;
  v_label := (select label from public.default_list_batches where section = p_section and number = v_batch);
  if v_moved > 0 then
    perform core.default_list_noted(p_section, 'active', v_moved || ' moved to the backup list (' || v_label || ')');
  end if;
  perform core.default_list_noted(p_section, 'backup', v_label || ': ' || (v_moved + v_new) || ' product' || case when v_moved + v_new = 1 then '' else 's' end);
  return v_batch;
end;
$$;

-- Moves a whole batch (or just these products of it) back onto the section's active list, each
-- with its list price and offered setting (a product already on the active list takes the batch's
-- values). Products without a photo stay in the batch. Returns how many moved. Admins.
create or replace function public.default_list_unpark(p_section text, p_batch integer, p_product_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_label text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select label into v_label from public.default_list_batches where section = p_section and number = p_batch;
  if v_label is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ids := array(
    select d.product_id
      from public.default_list_items d
      join public.products p on p.id = d.product_id
     where d.section = p_section and d.slot = 'backup' and d.batch = p_batch
       and (p_product_ids is null or d.product_id = any (p_product_ids))
       and core.has_photo(p.images));
  if cardinality(v_ids) = 0 then
    return 0;
  end if;
  insert into public.default_list_items (section, slot, product_id, price_override, listed)
  select d.section, 'active', d.product_id, d.price_override, d.listed
    from public.default_list_items d
   where d.section = p_section and d.slot = 'backup' and d.product_id = any (v_ids)
  on conflict (section, slot, product_id) do update set price_override = excluded.price_override, listed = excluded.listed
   where (default_list_items.price_override, default_list_items.listed) is distinct from (excluded.price_override, excluded.listed);
  delete from public.default_list_items where section = p_section and slot = 'backup' and product_id = any (v_ids);
  perform core.default_list_noted(p_section, 'active', cardinality(v_ids) || ' moved back from ' || v_label);
  perform core.default_list_noted(p_section, 'backup', cardinality(v_ids) || ' moved back to the active list from ' || v_label);
  return cardinality(v_ids);
end;
$$;

-- "Park products without a photo": every product on an active list (one section, or every section
-- when null) without a photo moves to that section's backup list, in one new batch per section
-- ("Batch N · no photo · <date>"). Returns how many moved in all. Admins and the service key.
create or replace function public.default_list_park_without_photos(p_section text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_section text;
  v_ids uuid[];
  v_batch integer;
  v_n integer;
  v_total integer := 0;
begin
  perform core.default_list_admin_or_service();
  if p_section is not null and p_section not in ('dark_store', 'godown', 'retailer') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  foreach v_section in array case when p_section is null then array['dark_store', 'godown', 'retailer'] else array[p_section] end loop
    v_ids := array(select d.product_id from public.default_list_items d join public.products p on p.id = d.product_id
                    where d.section = v_section and d.slot = 'active' and not core.has_photo(p.images));
    continue when cardinality(v_ids) = 0;
    v_batch := core.default_list_new_batch(v_section, 'no photo · ' || core.default_list_today());
    v_n := core.default_list_to_backup(v_section, v_ids, v_batch);
    perform core.default_list_noted(v_section, 'active', v_n || ' without a photo moved to the backup list (Batch ' || v_batch || ')');
    perform core.default_list_noted(v_section, 'backup', (select label from public.default_list_batches where section = v_section and number = v_batch) || ': ' || v_n || ' product' || case when v_n = 1 then '' else 's' end);
    v_total := v_total + v_n;
  end loop;
  return v_total;
end;
$$;

-- A product's last photo removed: it leaves every active list for the backup list (the section's
-- "no photo" batch of the day).
create or replace function public.products_photo_removed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_section text;
begin
  if core.has_photo(old.images) and not core.has_photo(new.images) then
    foreach v_section in array array(select section from public.default_list_items where product_id = new.id and slot = 'active') loop
      perform core.default_list_to_backup(v_section, array[new.id], core.default_list_no_photo_batch(v_section));
      perform core.default_list_noted(v_section, 'active', new.name || ' moved to the backup list: its photo was removed');
    end loop;
  end if;
  return null;
end;
$$;
create trigger products_photo_removed after update of images on public.products
  for each row when (old.images is distinct from new.images) execute function public.products_photo_removed();

-- 4. Filling a list -------------------------------------------------------------------------------

-- 0069's default_list_replace, with batches and the photo rule:
-- * onto an active list: products without a photo are left off it and go to the backup list (the
--   "no photo" batch of the day) unless they are on it already; the result counts only what is on
--   the active list. p_from_batch (with source 'list' from a backup list) copies just that batch.
-- * onto a backup list: the copy becomes a new batch labelled with p_note (a product already in
--   another batch moves into it with the copy's values); the other batches stay. Emptying a backup
--   list is not possible (its batches are kept).
create or replace function core.default_list_fill(p_section text, p_slot text, p_source text, p_store_id uuid, p_from_section text, p_from_slot text, p_from_batch integer, p_note text, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
  v_no_photo integer := 0;
  v_batch integer;
  v_note text := p_note;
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
  if p_source not in ('locations', 'location', 'list', 'catalogue', 'empty') or (p_slot = 'backup' and p_source = 'empty') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_from_batch is not null and (p_source <> 'list' or p_from_slot <> 'backup'
     or not exists (select 1 from public.default_list_batches where section = p_from_section and number = p_from_batch)) then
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
    select product_id, price_override, listed from public.default_list_items
     where section = p_from_section and slot = p_from_slot and (p_from_batch is null or batch = p_from_batch);
  elsif p_source = 'catalogue' then
    insert into default_list_source
    select p.id, null, true from public.products p where p.owner_store_id is null and p.is_active;
  end if;

  if p_slot = 'active' then
    -- No photo, no active list: onto the backup list instead (unless already there).
    select count(*) into v_no_photo from default_list_source x join public.products p on p.id = x.product_id where not core.has_photo(p.images);
    if v_no_photo > 0 then
      if exists (select 1 from default_list_source x join public.products p on p.id = x.product_id
                  where not core.has_photo(p.images)
                    and not exists (select 1 from public.default_list_items d where d.section = p_section and d.slot = 'backup' and d.product_id = x.product_id)) then
        v_batch := core.default_list_no_photo_batch(p_section);
        insert into public.default_list_items (section, slot, product_id, price_override, listed, batch)
        select p_section, 'backup', x.product_id, x.price_override, x.listed, v_batch
          from default_list_source x join public.products p on p.id = x.product_id
         where not core.has_photo(p.images)
        on conflict do nothing;
      end if;
      delete from default_list_source x using public.products p where p.id = x.product_id and not core.has_photo(p.images);
      v_note := v_note || ' · ' || v_no_photo || ' without a photo left on the backup list';
    end if;
    select count(*) into v_count from default_list_source;
    -- Only what differs changes (following stores see real changes, 0069).
    delete from public.default_list_items d
     where d.section = p_section and d.slot = 'active'
       and not exists (select 1 from default_list_source x where x.product_id = d.product_id);
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select p_section, 'active', x.product_id, x.price_override, x.listed from default_list_source x
    on conflict (section, slot, product_id) do update set price_override = excluded.price_override, listed = excluded.listed
     where (default_list_items.price_override, default_list_items.listed) is distinct from (excluded.price_override, excluded.listed);
  else
    select count(*) into v_count from default_list_source;
    if v_count > 0 then
      v_batch := core.default_list_new_batch(p_section, p_note);
      insert into public.default_list_items (section, slot, product_id, price_override, listed, batch)
      select p_section, 'backup', x.product_id, x.price_override, x.listed, v_batch from default_list_source x
      on conflict (section, slot, product_id) do update
        set batch = excluded.batch, price_override = excluded.price_override, listed = excluded.listed;
      v_note := (select label from public.default_list_batches where section = p_section and number = v_batch);
    end if;
  end if;
  truncate default_list_source;
  update public.default_lists set note = v_note, updated_at = now(), updated_by = p_actor where section = p_section and slot = p_slot;
  return v_count;
end;
$$;

create or replace function public.default_list_replace(p_section text, p_slot text, p_source text, p_store_id uuid, p_from_section text, p_from_slot text, p_note text, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  return core.default_list_fill(p_section, p_slot, p_source, p_store_id, p_from_section, p_from_slot, null, p_note, p_actor);
end;
$$;
revoke execute on function public.default_list_replace(text, text, text, uuid, text, text, text, uuid) from public, anon, authenticated;

-- 0043's admin_replace_default_list with readable notes (a copy onto a backup list is labelled
-- with them as its batch).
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
    when 'list' then 'Copied from the ' || coalesce(p_from_slot, '') || ' list of '
                     || coalesce(case p_from_section when 'dark_store' then '10-minute' when 'godown' then '2-day' when 'retailer' then 'B2B' end, '') || ' (' || coalesce(p_from_section, '') || ')'
    when 'catalogue' then 'The whole RATION catalogue'
    when 'empty' then 'Emptied'
  end;
  return core.default_list_fill(p_section, p_slot, p_source, p_store_id, p_from_section, p_from_slot, null, v_note, core.default_list_actor());
end;
$$;

-- "Restore from the backup list": the active list becomes a copy of one batch (its products with a
-- photo; the batch stays on the backup list). Refused when no product of the batch has a photo.
create or replace function public.admin_restore_default_list_batch(p_section text, p_batch integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_label text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select label into v_label from public.default_list_batches where section = p_section and number = p_batch;
  if v_label is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.default_list_items d join public.products p on p.id = d.product_id
                  where d.section = p_section and d.slot = 'backup' and d.batch = p_batch and core.has_photo(p.images)) then
    raise exception 'NO_PHOTOS' using errcode = 'P0001';
  end if;
  return core.default_list_fill(p_section, 'active', 'list', null, p_section, 'backup', p_batch, 'Restored from ' || v_label, core.default_list_actor());
end;
$$;

-- 0043's admin_update_default_list: adding to an active list puts products without a photo on the
-- backup list instead ("no photo" batch of the day; those already on the backup list stay where
-- they are). Adding to a backup list puts products in its newest batch. Returns {changed, skipped,
-- no_photo, no_photo_batch}: no_photo = products turned away from the active list for want of one.
create or replace function public.admin_update_default_list(p_section text, p_slot text, p_product_ids uuid[], p_action text, p_value bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_changed integer := 0;
  v_total integer := coalesce(array_length(p_product_ids, 1), 0);
  v_no_photo integer := 0;
  v_batch integer;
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
  if p_action = 'add' and p_slot = 'active' then
    select count(*) into v_no_photo from public.products p
     where p.id = any (p_product_ids) and p.owner_store_id is null and not core.has_photo(p.images)
       and not exists (select 1 from public.default_list_items d where d.section = p_section and d.slot = 'active' and d.product_id = p.id);
    if v_no_photo > 0 then
      if exists (select 1 from public.products p
                  where p.id = any (p_product_ids) and p.owner_store_id is null and not core.has_photo(p.images)
                    and not exists (select 1 from public.default_list_items d where d.section = p_section and d.product_id = p.id)) then
        v_batch := core.default_list_no_photo_batch(p_section);
        insert into public.default_list_items (section, slot, product_id, batch)
        select p_section, 'backup', p.id, v_batch from public.products p
         where p.id = any (p_product_ids) and p.owner_store_id is null and not core.has_photo(p.images)
        on conflict do nothing;
        perform core.default_list_noted(p_section, 'backup', 'Edited');
      else
        -- all of them are on the backup list already: say which batch the first one is in
        v_batch := (select min(d.batch) from public.default_list_items d join public.products p on p.id = d.product_id
                     where d.section = p_section and d.slot = 'backup' and d.product_id = any (p_product_ids) and not core.has_photo(p.images));
      end if;
    end if;
    insert into public.default_list_items (section, slot, product_id)
    select p_section, p_slot, p.id from public.products p
     where p.id = any (p_product_ids) and p.owner_store_id is null and core.has_photo(p.images)
    on conflict do nothing;
  elsif p_action = 'add' then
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
  update public.default_lists set updated_at = now(), updated_by = core.default_list_actor(), note = 'Edited' where section = p_section and slot = p_slot;
  return jsonb_build_object('changed', v_changed, 'skipped', v_total - v_changed - v_no_photo, 'no_photo', v_no_photo, 'no_photo_batch', v_batch);
end;
$$;

-- 5. The Console's view ---------------------------------------------------------------------------

-- 0069's six lists, with how many products on each have no photo, and how many batches a backup
-- list has.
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
             'no_photo', (select count(*) from public.default_list_items i join public.products p on p.id = i.product_id
                           where i.section = l.section and i.slot = l.slot and not core.has_photo(p.images)),
             'batches', case when l.slot = 'backup' then
                          (select count(distinct i.batch) from public.default_list_items i where i.section = l.section and i.slot = 'backup') end,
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

-- A section's batches, newest first: number, label, when and by whom, how many products (and how
-- many of them have no photo). Batches emptied by moving everything back are listed too.
create or replace function public.admin_default_list_batches(p_section text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'number', b.number, 'label', b.label, 'created_at', b.created_at, 'created_by', pr.full_name,
             'products', (select count(*) from public.default_list_items d where d.section = b.section and d.slot = 'backup' and d.batch = b.number),
             'no_photo', (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
                           where d.section = b.section and d.slot = 'backup' and d.batch = b.number and not core.has_photo(p.images)))
           order by b.number desc)
      from public.default_list_batches b
      left join public.profiles pr on pr.id = b.created_by
     where b.section = p_section), '[]');
end;
$$;

-- 6. "+ Add a new product" everywhere -------------------------------------------------------------

-- 0069's admin_add_product. A new product has no photo yet when it is made (the Console saves its
-- photos just after), so "Everywhere" puts it on the backup list of each section chosen (the "no
-- photo" batch of the day); the Console moves it back onto the active list once its photos are
-- saved. Everything else as in 0069.
create or replace function public.admin_add_product(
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
  v_list text;
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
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
    -- no photo yet: the backup list of each section, until the Console moves it back with its photos
    foreach v_list in array v_lists loop
      insert into public.default_list_items (section, slot, product_id, batch)
      values (v_list, 'backup', v_id, core.default_list_no_photo_batch(v_list))
      on conflict do nothing;
    end loop;
    update public.default_lists set updated_at = now(), updated_by = core.default_list_actor(), note = 'Edited' where slot = 'backup' and section = any (v_lists);
  end if;
  -- Everywhere: this store's row is the list's own (the product joins its list once its photo is
  -- saved), so it does not make the store customised meanwhile.
  if p_placement = 'everywhere' then
    perform public.list_sync_set(true);
  end if;
  insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
  select t, v_id, 0, false, true from unnest(v_targets) t
  on conflict (store_id, product_id) do nothing;
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (new product)');
  end if;
  perform set_config('ration.list_sync', v_prev, true);
  return v_id;
end;
$$;

-- 7. Who may call what ----------------------------------------------------------------------------

revoke execute on function core.has_photo(text[]) from public, anon, authenticated;
revoke execute on function core.default_list_today() from public, anon, authenticated;
revoke execute on function core.default_list_actor() from public, anon, authenticated;
revoke execute on function core.default_list_new_batch(text, text) from public, anon, authenticated, service_role;
revoke execute on function core.default_list_no_photo_batch(text) from public, anon, authenticated, service_role;
revoke execute on function core.default_list_to_backup(text, uuid[], integer) from public, anon, authenticated, service_role;
revoke execute on function core.default_list_noted(text, text, text) from public, anon, authenticated, service_role;
revoke execute on function core.default_list_admin_or_service() from public, anon, authenticated;
revoke execute on function core.default_list_fill(text, text, text, uuid, text, text, integer, text, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.default_list_items_batch() from public, anon, authenticated, service_role;
revoke execute on function public.products_photo_removed() from public, anon, authenticated, service_role;

revoke execute on function public.default_list_park(text, uuid[], text) from public, anon;
grant execute on function public.default_list_park(text, uuid[], text) to authenticated, service_role;
revoke execute on function public.default_list_park_without_photos(text) from public, anon;
grant execute on function public.default_list_park_without_photos(text) to authenticated, service_role;
revoke execute on function public.default_list_unpark(text, integer, uuid[]) from public, anon, service_role;
grant execute on function public.default_list_unpark(text, integer, uuid[]) to authenticated;
revoke execute on function public.admin_restore_default_list_batch(text, integer) from public, anon, service_role;
grant execute on function public.admin_restore_default_list_batch(text, integer) to authenticated;
revoke execute on function public.admin_default_list_batches(text) from public, anon, service_role;
grant execute on function public.admin_default_list_batches(text) to authenticated;
