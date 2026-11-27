-- 0109: product details the law requires, researched values marked "to review", and the "details
-- missing" backup batches (decided 26 Nov 2026, item 19 points 2 to 4 and loading point 1's data).
--
-- Packaged goods sold online show MRP inclusive of all taxes, net quantity, the manufacturer,
-- packer or importer with address, country of origin, best before and consumer care (Legal
-- Metrology and the 2020 e-commerce rules, from memory: the prime review before launch confirms).
--
-- 1. Brand details, inherited. brands get manufacturer (or packer, importer, marketer: maker_kind),
--    address, consumer care and country of origin; each of the brand's products shows them unless
--    the product has its own (a product's own maker comes with its own address, never mixed with the
--    brand's). products get shelf_life_days (a loose item's average shelf life in normal storage).
-- 2. Shelf life by kind (shelf_life_rules, Console > Settings > Shelf life by kind): days per
--    category (and everything under it, as the freshness days), editable by admins, logged in the
--    settings log. A product's best before is its own text from the pack, else its own shelf life,
--    else its kind's ("6 months from packing"). Researched rows carry their source and how sure it
--    is until an admin presses Reviewed or changes the days.
-- 3. Loose and unbranded items (a loose size, "we pack it", or no brand and nobody set as packer):
--    "Packed by RationMart" with the store's address (no store yet: the registered office), and
--    RationMart's own customer care.
-- 4. What is required (core.legal_details): branded or supplier-packed items: manufacturer or packer,
--    address, net quantity, MRP, country of origin, consumer care, best before; loose items: net
--    quantity, price, best before. product_details (the customer's product page) shows them all.
-- 5. "Researched, to review" marks (product_value_marks): every value the research loaded, on a
--    brand or a product, with its source link, how sure it is and the batch it came with. Reviewed
--    (admin_details_mark_reviewed) or an edit of the value clears it, with who and when. Customers
--    never see the marks (admins only). Console > Products > To review lists the open ones by
--    batch, brand or field (admin_details_to_review); the product page shows them next to each value
--    (admin_product_legal).
-- 6. "Details missing" batches: "Park products with details missing" (default_list_park_details_missing)
--    moves every product on an active list that has a photo but lacks a required detail onto the
--    section's backup list, as "Batch N · details missing · <date>" (customers stop seeing it where
--    stores follow the list). Moving back from such a batch (default_list_unpark) takes only the
--    products whose details are complete; the rest stay. The Console's list summary and batches
--    count them. The test system's catalogue import parks its own incomplete products the same way.
-- 7. Loading the research (admin_load_researched_details, the owner's permission of 26 Nov 2026, like
--    the images-v1 list): brand details, loose items' GST rate, price per kg / litre / piece (each
--    size's price from it) and shelf life, and the shelf life by kind; each value marked to review.
--    A value with no source is never loaded; a value a person entered or reviewed is never replaced.
--    Run in the owner's name by the import (as the human path: their checks, their name on the marks).
--
-- Replaced here (latest definitions in brackets): product_details (0102), default_list_unpark (0103),
-- admin_default_lists (0103), admin_default_list_batches (0103).
-- Tables altered: brands (manufacturer, manufacturer_address, customer_care, country_of_origin,
-- maker_kind), products (shelf_life_days; a trigger clearing marks on an edit).
-- New: shelf_life_rules, product_value_marks, core.shelf_life_text, core.legal_details,
-- core.details_marks_edited (triggers on products and brands), default_list_park_details_missing,
-- admin_product_legal, admin_details_to_review, admin_details_mark_reviewed, admin_shelf_life_rules,
-- admin_shelf_life_set, admin_shelf_life_reviewed, admin_load_researched_details.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Columns and tables
-- ---------------------------------------------------------------------------------------------
alter table public.brands
  add column manufacturer text check (manufacturer is null or length(manufacturer) <= 200),
  add column manufacturer_address text check (manufacturer_address is null or length(manufacturer_address) <= 500),
  add column customer_care text check (customer_care is null or length(customer_care) <= 300),
  add column country_of_origin text check (country_of_origin is null or length(country_of_origin) <= 80),
  add column maker_kind text check (maker_kind is null or maker_kind in ('manufacturer', 'packer', 'importer', 'marketer'));
comment on column public.brands.manufacturer is 'Who makes (or packs, imports, markets: maker_kind) the brand''s products; each product shows it unless it has its own.';

alter table public.products
  add column shelf_life_days integer check (shelf_life_days is null or shelf_life_days between 1 and 3650);
comment on column public.products.shelf_life_days is 'Average shelf life in normal storage (days): the best before when the product has no best_before text. Else its kind''s (shelf_life_rules).';

-- Shelf life by kind: days per category slug (and everything under it).
create table public.shelf_life_rules (
  category_slug text primary key,
  days integer not null check (days between 1 and 3650),
  source text check (source is null or length(source) <= 500),
  confidence text check (confidence is null or confidence in ('high', 'medium', 'low')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.shelf_life_rules enable row level security;
-- Read by admins; written only through the admin functions below (so "Reviewed" names the person).
create policy "shelf_life_rules admin read" on public.shelf_life_rules for select using (public.is_admin());
create trigger log_setting_change after insert or update or delete on public.shelf_life_rules
  for each row execute function core.log_setting_change('shelf_life', 'category_slug');

-- "Researched, to review": one row per researched value, on a brand or on a product.
create table public.product_value_marks (
  id bigint generated always as identity primary key,
  product_id uuid references public.products (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete cascade,
  field text not null check (field in ('manufacturer', 'manufacturer_address', 'customer_care', 'country_of_origin', 'maker_kind', 'tax_rate', 'price', 'shelf_life_days')),
  value text not null,
  source text not null check (length(source) between 1 and 1000),
  confidence text check (confidence is null or confidence in ('high', 'medium', 'low')),
  batch text check (batch is null or length(batch) <= 120),
  -- The research's own words on its sources and doubts ("no care line found: check the pack").
  notes text check (notes is null or length(notes) <= 1000),
  -- to_review: waiting; reviewed: a person said it is right; edited: a person changed the value;
  -- replaced: newer research (or a change without a login) took its place.
  status text not null default 'to_review' check (status in ('to_review', 'reviewed', 'edited', 'replaced')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  check ((product_id is null) <> (brand_id is null))
);
create unique index product_value_marks_open on public.product_value_marks (coalesce(product_id, brand_id), field) where status = 'to_review';
create index product_value_marks_product on public.product_value_marks (product_id) where product_id is not null;
create index product_value_marks_brand on public.product_value_marks (brand_id) where brand_id is not null;
alter table public.product_value_marks enable row level security;
-- Customers never see the marks.
create policy "product_value_marks admin read" on public.product_value_marks for select using (public.is_admin());
comment on table public.product_value_marks is 'Researched values waiting for the prime review ("Researched, to review"): source, how sure, batch; who reviewed or edited it and when.';

-- ---------------------------------------------------------------------------------------------
-- 2. What a product shows, and what it still lacks
-- ---------------------------------------------------------------------------------------------
-- "6 months from packing" from a number of days.
create or replace function core.shelf_life_text(p_days integer)
returns text language sql immutable as $$
  select case
    when p_days is null or p_days <= 0 then null
    when p_days < 60 then p_days || case when p_days = 1 then ' day' else ' days' end || ' from packing'
    when p_days % 365 = 0 then (p_days / 365) || case when p_days = 365 then ' year' else ' years' end || ' from packing'
    else round(p_days / 30.0)::int || ' months from packing'
  end;
$$;

-- The legal details of products (all of RATION's when p_ids is null; basins never): loose or
-- packed, the maker (the product's own, else its brand's) with its label and address, country of
-- origin, consumer care, net quantity, best before (own text, own shelf life, else its kind's), the
-- fields taken from the brand, and the required ones still missing (plain words, in page order).
create or replace function core.legal_details(p_ids uuid[])
returns table (product_id uuid, kind text, maker text, maker_label text, address text, country_of_origin text, customer_care text,
               net_quantity text, best_before text, shelf_life_days integer, inherited text[], missing text[])
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id as start, c.id, c.parent_id, c.slug, 0 as depth from public.categories c
    union all
    select up.start, c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  ), kinds as (
    select distinct on (up.start) up.start as category_id, r.days
      from up join public.shelf_life_rules r on r.category_slug = up.slug
     order by up.start, up.depth
  ), base as (
    select p.id, p.mrp, p.price, nullif(trim(p.unit_label), '') as net, p.packed_by,
           coalesce(g.kind = 'loose', false) or p.packed_by = 'we_pack' or (p.packed_by is null and p.brand_id is null) as loose,
           nullif(trim(p.manufacturer), '') as own_maker, nullif(trim(p.manufacturer_address), '') as own_address,
           nullif(trim(b.manufacturer), '') as brand_maker, nullif(trim(b.manufacturer_address), '') as brand_address, b.maker_kind,
           nullif(trim(p.country_of_origin), '') as own_country, nullif(trim(b.country_of_origin), '') as brand_country,
           nullif(trim(p.customer_care), '') as own_care, nullif(trim(b.customer_care), '') as brand_care,
           nullif(trim(p.best_before), '') as own_best_before, coalesce(p.shelf_life_days, k.days) as days
      from public.products p
      left join public.product_groups g on g.id = p.group_id
      left join public.brands b on b.id = p.brand_id
      left join kinds k on k.category_id = p.category_id
     where (p_ids is null or p.id = any (p_ids)) and not p.is_basin and (p_ids is not null or p.owner_store_id is null)
  ), d as (
    select x.*,
           case when x.own_maker is not null then x.own_maker else x.brand_maker end as maker_v,
           case when x.own_maker is not null then x.own_address else x.brand_address end as address_v,
           coalesce(x.own_country, x.brand_country) as country_v,
           coalesce(x.own_care, x.brand_care) as care_v,
           coalesce(x.own_best_before, core.shelf_life_text(x.days)) as best_v
      from base x
  )
  select d.id, case when d.loose then 'loose' else 'packed' end,
         d.maker_v,
         case when d.own_maker is not null then case when d.packed_by = 'supplier' then 'Packer' else 'Manufacturer or packer' end
              else case d.maker_kind when 'manufacturer' then 'Manufacturer' when 'packer' then 'Packer' when 'importer' then 'Importer'
                                     when 'marketer' then 'Marketer' else 'Manufacturer or packer' end end,
         d.address_v, d.country_v, d.care_v, d.net, d.best_v, d.days,
         array_remove(array[
           case when d.own_maker is null and d.brand_maker is not null then 'manufacturer' end,
           case when d.own_maker is null and d.brand_address is not null then 'manufacturer_address' end,
           case when d.own_country is null and d.brand_country is not null then 'country_of_origin' end,
           case when d.own_care is null and d.brand_care is not null then 'customer_care' end], null),
         case when d.loose then array_remove(array[
                case when d.net is null then 'net quantity' end,
                case when not (d.price > 0) then 'price' end,
                case when d.best_v is null then 'best before' end], null)
              else array_remove(array[
                case when d.maker_v is null then 'manufacturer or packer' end,
                case when d.address_v is null then 'address' end,
                case when d.net is null then 'net quantity' end,
                case when not (d.mrp > 0) then 'MRP' end,
                case when d.country_v is null then 'country of origin' end,
                case when d.care_v is null then 'consumer care' end,
                case when d.best_v is null then 'best before' end], null) end
    from d;
$$;

-- The product page (0102's, with the details the law requires): a packed item's maker (or its
-- brand's) with its label and address, country of origin, net quantity, best before and consumer
-- care; a loose or unbranded item "Packed by RationMart" with the store's address (the registered
-- office before a location is set) and RationMart's customer care. Everything else as in 0102.
create or replace function public.product_details(p_store_id uuid, p_product_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', l.kind,
    'packed_by', coalesce(p.packed_by, case when l.kind = 'loose' then 'we_pack' when p.brand_id is not null then 'brand' end),
    'maker_label', case when l.kind = 'loose' then 'Packed by' else l.maker_label end,
    'manufacturer', case when l.kind = 'loose' then 'RationMart' else l.maker end,
    'manufacturer_address', case when l.kind = 'loose' then coalesce(nullif(trim(s.address), ''), c.v ->> 'registered_address') else l.address end,
    'country_of_origin', l.country_of_origin,
    'net_quantity', p.unit_label, 'best_before', l.best_before, 'shelf_life_days', l.shelf_life_days,
    'customer_care', case when l.kind = 'loose'
                          then coalesce(l.customer_care, nullif(concat_ws(' · ',
                                 case when c.v ->> 'support_phone' ~ '^91[0-9]{10}$'
                                      then '+91 ' || substr(c.v ->> 'support_phone', 3, 5) || ' ' || substr(c.v ->> 'support_phone', 8)
                                      else c.v ->> 'support_phone' end,
                                 c.v ->> 'support_email'), ''))
                          else l.customer_care end,
    'basin_best_before', case when g.kind = 'loose' then
       (select min(sb.expiry_date) from public.stock_batches sb
         where sb.store_id = p_store_id and sb.product_id = g.basin_product_id and sb.status = 'active' and sb.quantity_left > 0
           and sb.expiry_date is not null and sb.expiry_date >= core.ist_today()) end,
    'store_fssai', coalesce(s.fssai_number, c.v ->> 'fssai'))
  from public.products p
  cross join lateral core.legal_details(array[p.id]) l
  cross join lateral (select public.company_details() as v) c
  left join public.product_groups g on g.id = p.group_id
  left join public.stores s on s.id = p_store_id
  where p.id = p_product_id and p.is_active and not p.is_basin
    -- A B2B shop's items only after login and a GSTIN (0099; kept when this India-day version replaced it).
    and (p_store_id is null or public.can_see_store(p_store_id))
    and (p.owner_store_id is null or public.can_see_store(p.owner_store_id));
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. An edit clears the mark
-- ---------------------------------------------------------------------------------------------
-- A marked value changed by a person: the mark is "edited" by them (logged with who and when). A
-- change with no login (a script, a timed job) marks it "replaced". The research load itself
-- (ration.details_load) keeps its own marks.
create or replace function core.details_marks_edited()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
begin
  if coalesce(current_setting('ration.details_load', true), '') = 'on' then
    return null;
  end if;
  v_actor := core.default_list_actor();
  update public.product_value_marks m
     set status = case when v_actor is null then 'replaced' else 'edited' end, decided_by = v_actor, decided_at = now()
   where m.status = 'to_review'
     and (case when tg_table_name = 'brands' then m.brand_id else m.product_id end) = new.id
     and (to_jsonb(old) -> m.field) is distinct from (to_jsonb(new) -> m.field);
  return null;
end;
$$;
create trigger details_marks_edited after update of manufacturer, manufacturer_address, customer_care, country_of_origin, tax_rate, price, shelf_life_days on public.products
  for each row execute function core.details_marks_edited();
create trigger details_marks_edited after update of manufacturer, manufacturer_address, customer_care, country_of_origin, maker_kind on public.brands
  for each row execute function core.details_marks_edited();

-- ---------------------------------------------------------------------------------------------
-- 4. "Details missing" batches on the backup lists
-- ---------------------------------------------------------------------------------------------
-- "Park products with details missing": every product on an active list (one section, or every
-- section when null; only these products when p_product_ids is given) with a photo but a required
-- detail missing moves to the section's backup list, in one new batch per section ("Batch N ·
-- details missing · <date>"). Products without a photo are the "no photo" button's. Returns how
-- many moved in all. Admins and the service key.
create or replace function public.default_list_park_details_missing(p_section text default null, p_product_ids uuid[] default null)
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
    v_ids := array(
      select d.product_id
        from public.default_list_items d
        join public.products p on p.id = d.product_id
        join core.legal_details(array(select x.product_id from public.default_list_items x
                                       where x.section = v_section and x.slot = 'active'
                                         and (p_product_ids is null or x.product_id = any (p_product_ids)))) l on l.product_id = d.product_id
       where d.section = v_section and d.slot = 'active' and core.has_photo(p.images) and cardinality(l.missing) > 0);
    continue when cardinality(v_ids) = 0;
    v_batch := core.default_list_new_batch(v_section, 'details missing · ' || core.default_list_today());
    v_n := core.default_list_to_backup(v_section, v_ids, v_batch);
    perform core.default_list_noted(v_section, 'active', v_n || ' with details missing moved to the backup list (Batch ' || v_batch || ')');
    perform core.default_list_noted(v_section, 'backup', (select label from public.default_list_batches where section = v_section and number = v_batch) || ': ' || v_n || ' product' || case when v_n = 1 then '' else 's' end);
    v_total := v_total + v_n;
  end loop;
  return v_total;
end;
$$;

-- 0103's default_list_unpark: from a "details missing" batch only the products whose details are
-- complete move back (the rest stay in the batch). Everything else as in 0103.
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
  if v_label like '% · details missing · %' then
    v_ids := array(select l.product_id from core.legal_details(v_ids) l where cardinality(l.missing) = 0);
  end if;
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

-- 0103's six lists, also with how many products on each have a photo but details missing.
create or replace function public.admin_default_lists()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    with missing as (
      select l.product_id from core.legal_details(array(select distinct product_id from public.default_list_items)) l where cardinality(l.missing) > 0
    )
    select jsonb_agg(jsonb_build_object(
             'section', l.section, 'slot', l.slot, 'note', l.note, 'updated_at', l.updated_at,
             'updated_by', pr.full_name,
             'products', (select count(*) from public.default_list_items i where i.section = l.section and i.slot = l.slot),
             'offered', (select count(*) from public.default_list_items i where i.section = l.section and i.slot = l.slot and i.listed),
             'no_photo', (select count(*) from public.default_list_items i join public.products p on p.id = i.product_id
                           where i.section = l.section and i.slot = l.slot and not core.has_photo(p.images)),
             'details_missing', (select count(*) from public.default_list_items i join public.products p on p.id = i.product_id
                                  where i.section = l.section and i.slot = l.slot and core.has_photo(p.images)
                                    and i.product_id in (select product_id from missing)),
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

-- 0103's batches of a section, also with how many of each batch's products (with a photo) still
-- lack a required detail.
create or replace function public.admin_default_list_batches(p_section text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    with missing as (
      select l.product_id from core.legal_details(array(select product_id from public.default_list_items where section = p_section and slot = 'backup')) l
       where cardinality(l.missing) > 0
    )
    select jsonb_agg(jsonb_build_object(
             'number', b.number, 'label', b.label, 'created_at', b.created_at, 'created_by', pr.full_name,
             'products', (select count(*) from public.default_list_items d where d.section = b.section and d.slot = 'backup' and d.batch = b.number),
             'no_photo', (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
                           where d.section = b.section and d.slot = 'backup' and d.batch = b.number and not core.has_photo(p.images)),
             'details_missing', (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
                                  where d.section = b.section and d.slot = 'backup' and d.batch = b.number and core.has_photo(p.images)
                                    and d.product_id in (select product_id from missing)))
           order by b.number desc)
      from public.default_list_batches b
      left join public.profiles pr on pr.id = b.created_by
     where b.section = p_section), '[]');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The Console: a product's details and marks, To review, Reviewed
-- ---------------------------------------------------------------------------------------------
-- One mark as the Console shows it.
create or replace function core.details_mark_json(m public.product_value_marks)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'target', case when m.brand_id is not null then 'brand' else 'product' end,
    'product_id', m.product_id, 'brand_id', m.brand_id, 'field', m.field, 'value', m.value, 'source', m.source,
    'confidence', m.confidence, 'batch', m.batch, 'notes', m.notes, 'status', m.status, 'created_at', m.created_at,
    'decided_by', (select full_name from public.profiles where id = m.decided_by), 'decided_at', m.decided_at);
$$;

-- The product page in the Console: what the customer's page shows (and what is missing), the
-- brand's own details, the marks on the product and its brand (open ones, and the last decision on
-- each field), and the backup batches it is parked in.
create or replace function public.admin_product_legal(p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_brand uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select brand_id into v_brand from public.products where id = p_product_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'details', (select to_jsonb(l) from core.legal_details(array[p_product_id]) l),
    'brand', (select jsonb_build_object('id', b.id, 'name', b.name, 'manufacturer', b.manufacturer, 'manufacturer_address', b.manufacturer_address,
                                        'customer_care', b.customer_care, 'country_of_origin', b.country_of_origin, 'maker_kind', b.maker_kind,
                                        'products', (select count(*) from public.products x where x.brand_id = b.id and not x.is_basin))
                from public.brands b where b.id = v_brand),
    'marks', coalesce((select jsonb_agg(core.details_mark_json(m) order by m.field, m.brand_id nulls first)
                         from public.product_value_marks m
                        where m.id in (select distinct on (coalesce(x.product_id, x.brand_id), x.field) x.id
                                         from public.product_value_marks x
                                        where x.product_id = p_product_id or (v_brand is not null and x.brand_id = v_brand)
                                        order by coalesce(x.product_id, x.brand_id), x.field, x.status = 'to_review' desc, x.id desc)), '[]'),
    'parked', coalesce((select jsonb_agg(jsonb_build_object('section', d.section, 'batch', d.batch, 'label', b.label) order by d.section)
                          from public.default_list_items d join public.default_list_batches b on b.section = d.section and b.number = d.batch
                         where d.product_id = p_product_id and d.slot = 'backup'), '[]'));
end;
$$;

-- Console > Products > To review: the open marks (optionally of one batch, brand or field), the
-- products' or brand's names, and how many wait per batch, per brand and per field.
create or replace function public.admin_details_to_review(p_batch text default null, p_brand_id uuid default null, p_field text default null, p_limit integer default 100, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    with open as (
      select m.*, coalesce(m.brand_id, p.brand_id) as of_brand, p.name as product_name, p.unit_label, p.slug
        from public.product_value_marks m
        left join public.products p on p.id = m.product_id
       where m.status = 'to_review'
    ), picked as (
      select o.* from open o
       where (p_batch is null or o.batch is not distinct from nullif(p_batch, ''))
         and (p_brand_id is null or o.of_brand = p_brand_id)
         and (p_field is null or o.field = p_field)
    )
    select jsonb_build_object(
      'total', (select count(*) from picked),
      'items', coalesce((select jsonb_agg(core.details_mark_json(m)
                                            || jsonb_build_object('brand', b.name, 'product', x.product_name, 'unit_label', x.unit_label, 'slug', x.slug,
                                                                  'brand_products', case when x.brand_id is not null then (select count(*) from public.products q where q.brand_id = x.brand_id and not q.is_basin) end)
                                            order by x.batch nulls last, b.name nulls last, x.product_name nulls first, x.field, x.id)
                           from (select * from picked order by batch nulls last, of_brand, product_name nulls first, field, id
                                  limit greatest(1, least(coalesce(p_limit, 100), 500)) offset greatest(0, coalesce(p_offset, 0))) x
                           join public.product_value_marks m on m.id = x.id
                           left join public.brands b on b.id = x.of_brand), '[]'),
      'batches', coalesce((select jsonb_agg(jsonb_build_object('batch', t.batch, 'n', t.n) order by t.batch nulls last)
                             from (select batch, count(*) as n from open group by batch) t), '[]'),
      'brands', coalesce((select jsonb_agg(jsonb_build_object('id', t.of_brand, 'name', b.name, 'n', t.n) order by b.name)
                            from (select of_brand, count(*) as n from open where of_brand is not null group by of_brand) t
                            join public.brands b on b.id = t.of_brand), '[]'),
      'fields', coalesce((select jsonb_agg(jsonb_build_object('field', t.field, 'n', t.n) order by t.field)
                            from (select field, count(*) as n from open group by field) t), '[]')));
end;
$$;

-- "Reviewed": the person says these researched values are right. Returns how many were cleared.
create or replace function public.admin_details_mark_reviewed(p_mark_ids bigint[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_mark_ids), 0) > 5000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;
  update public.product_value_marks set status = 'reviewed', decided_by = core.default_list_actor(), decided_at = now()
   where id = any (p_mark_ids) and status = 'to_review';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Console > Settings > Shelf life by kind: every row with its category's name and the research
-- behind it.
create or replace function public.admin_shelf_life_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('category_slug', r.category_slug, 'category', c.name, 'days', r.days, 'best_before', core.shelf_life_text(r.days),
                                        'source', r.source, 'confidence', r.confidence, 'reviewed_by', rv.full_name, 'reviewed_at', r.reviewed_at,
                                        'updated_by', up.full_name, 'updated_at', r.updated_at)
           order by c.name nulls last, r.category_slug)
      from public.shelf_life_rules r
      left join public.categories c on c.slug = r.category_slug and c.owner_store_id is null
      left join public.profiles rv on rv.id = r.reviewed_by
      left join public.profiles up on up.id = r.updated_by), '[]');
end;
$$;

-- Sets a kind's shelf life (null days: removes the row). The admin's own number counts as reviewed.
create or replace function public.admin_shelf_life_set(p_category_slug text, p_days integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := core.default_list_actor();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.categories where slug = p_category_slug and owner_store_id is null) then
    raise exception 'BAD_CATEGORY' using errcode = 'P0001';
  end if;
  if p_days is null then
    delete from public.shelf_life_rules where category_slug = p_category_slug;
    return;
  end if;
  if p_days < 1 or p_days > 3650 then
    raise exception 'BAD_DAYS' using errcode = 'P0001';
  end if;
  insert into public.shelf_life_rules (category_slug, days, reviewed_by, reviewed_at, updated_by)
  values (p_category_slug, p_days, v_actor, now(), v_actor)
  on conflict (category_slug) do update
    set days = excluded.days, reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at, updated_by = excluded.updated_by, updated_at = now()
  where shelf_life_rules.days is distinct from excluded.days or shelf_life_rules.reviewed_at is null;
end;
$$;

-- "Reviewed" on a researched kind's shelf life.
create or replace function public.admin_shelf_life_reviewed(p_category_slug text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.shelf_life_rules set reviewed_by = core.default_list_actor(), reviewed_at = now()
   where category_slug = p_category_slug and reviewed_at is null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Loading the research
-- ---------------------------------------------------------------------------------------------
-- Writes one researched value and its mark. A value a person decided on (reviewed or edited) is
-- kept; for a brand, so is a value a person entered (there is no mark behind it). The same value
-- with an open mark changes nothing. Returns 'set', 'same' or 'kept'.
create or replace function core.details_put(p_brand uuid, p_product uuid, p_field text, p_value text, p_source text, p_confidence text, p_batch text, p_notes text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_cur text;
  v_open public.product_value_marks%rowtype;
  v_table text := case when p_brand is not null then 'brands' else 'products' end;
  v_id uuid := coalesce(p_brand, p_product);
begin
  if exists (select 1 from public.product_value_marks m where coalesce(m.brand_id, m.product_id) = v_id and m.field = p_field and m.status in ('reviewed', 'edited')) then
    return 'kept';
  end if;
  execute format('select (%I)::text from public.%I where id = $1', p_field, v_table) into v_cur using v_id;
  select * into v_open from public.product_value_marks m where coalesce(m.brand_id, m.product_id) = v_id and m.field = p_field and m.status = 'to_review';
  if v_open.id is not null and v_open.value = p_value and v_cur is not distinct from p_value then
    return 'same';
  end if;
  if p_brand is not null and v_cur is not null and v_open.id is null then
    return 'kept';
  end if;
  if v_cur is distinct from p_value then
    if p_field = 'price' then
      update public.products set mrp = p_value::bigint, price = p_value::bigint, updated_at = now() where id = v_id;
    elsif v_table = 'products' then
      execute format('update public.products set %I = $1::%s, updated_at = now() where id = $2', p_field,
                     case p_field when 'tax_rate' then 'numeric' when 'shelf_life_days' then 'integer' else 'text' end) using p_value, v_id;
    else
      execute format('update public.brands set %I = $1 where id = $2', p_field) using p_value, v_id;
    end if;
  end if;
  if v_open.id is not null then
    update public.product_value_marks set status = 'replaced', decided_at = now() where id = v_open.id;
  end if;
  insert into public.product_value_marks (product_id, brand_id, field, value, source, confidence, batch, notes, created_by)
  values (p_product, p_brand, p_field, p_value, left(p_source, 1000), p_confidence, p_batch, left(p_notes, 1000), core.default_list_actor());
  return 'set';
end;
$$;

-- The research (supabase/catalog/images-v1/brand-details.json and loose-details.json), loaded by
-- the catalogue import in the owner's name:
--   p_brands: {"<brand name>": {manufacturer, address, consumer_care, country_of_origin, kind, source, confidence, notes}}
--   p_products: [{slug, tax_rate, price_per: {unit: kg|l|piece, paise}, shelf_life_days, source, confidence, notes}]
--     (one per size; the size's price is the price per kg, litre or piece times its size; MRP = price)
--   p_kinds: [{category_slug, days, source, confidence}] (shelf life by kind; a row the team set stays)
-- Values without a source, or outside what the columns take, are refused (never guessed). Returns
-- the counts. Admins (the owner, through the import) and the service key.
create or replace function public.admin_load_researched_details(p_brands jsonb, p_products jsonb, p_kinds jsonb, p_batch text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_b jsonb;
  v_brand uuid;
  v_p jsonb;
  v_prod public.products%rowtype;
  v_k jsonb;
  v_src text;
  v_conf text;
  v_notes text;
  v_val text;
  v_size record;
  v_per numeric;
  v_res text;
  v_f record;
  v_out jsonb := jsonb_build_object('set', 0, 'same', 0, 'kept', 0, 'refused', 0, 'unknown_brands', 0, 'unknown_products', 0, 'kinds', 0);
  v_bump text;
begin
  perform core.default_list_admin_or_service();
  perform set_config('ration.details_load', 'on', true);

  -- Brands
  for v_name, v_b in select key, value from jsonb_each(coalesce(p_brands, '{}'::jsonb)) loop
    select id into v_brand from public.brands where lower(name) = lower(trim(v_name)) order by name = trim(v_name) desc limit 1;
    if v_brand is null then
      v_out := jsonb_set(v_out, '{unknown_brands}', to_jsonb((v_out->>'unknown_brands')::int + 1));
      continue;
    end if;
    v_src := nullif(trim(v_b->>'source'), '');
    v_conf := case when v_b->>'confidence' in ('high', 'medium', 'low') then v_b->>'confidence' end;
    v_notes := nullif(trim(v_b->>'notes'), '');
    for v_f in select * from (values ('manufacturer', 'manufacturer', 200), ('address', 'manufacturer_address', 500), ('consumer_care', 'customer_care', 300),
                                     ('country_of_origin', 'country_of_origin', 80), ('kind', 'maker_kind', 20)) t(k, col, len) loop
      v_val := nullif(trim(v_b->>v_f.k), '');
      continue when v_val is null;
      if v_src is null or length(v_val) > v_f.len or (v_f.col = 'maker_kind' and v_val not in ('manufacturer', 'packer', 'importer', 'marketer')) then
        v_bump := 'refused';
      else
        v_bump := core.details_put(v_brand, null, v_f.col, v_val, v_src, v_conf, p_batch, v_notes);
      end if;
      v_out := jsonb_set(v_out, array[v_bump], to_jsonb((v_out->>v_bump)::int + 1));
    end loop;
  end loop;

  -- Loose and unbranded sizes
  for v_p in select value from jsonb_array_elements(coalesce(p_products, '[]'::jsonb)) loop
    select * into v_prod from public.products where slug = v_p->>'slug' and owner_store_id is null and not is_basin;
    if v_prod.id is null then
      v_out := jsonb_set(v_out, '{unknown_products}', to_jsonb((v_out->>'unknown_products')::int + 1));
      continue;
    end if;
    v_src := nullif(trim(v_p->>'source'), '');
    v_conf := case when v_p->>'confidence' in ('high', 'medium', 'low') then v_p->>'confidence' end;
    v_notes := nullif(trim(v_p->>'notes'), '');
    -- GST: the rates since 22 Sep 2025.
    if v_p ? 'tax_rate' and jsonb_typeof(v_p->'tax_rate') = 'number' then
      if v_src is null or (v_p->>'tax_rate')::numeric not in (0, 5, 18, 40) then v_bump := 'refused';
      else v_bump := core.details_put(null, v_prod.id, 'tax_rate', ((v_p->>'tax_rate')::numeric)::numeric(5,2)::text, v_src, v_conf, p_batch, v_notes);
      end if;
      v_out := jsonb_set(v_out, array[v_bump], to_jsonb((v_out->>v_bump)::int + 1));
    end if;
    -- The price per kg, litre or piece, for this size.
    if jsonb_typeof(v_p->'price_per') = 'object' then
      select * into v_size from public.size_parse(v_prod.unit_label);
      v_per := case when jsonb_typeof(v_p->'price_per'->'paise') = 'number' then (v_p->'price_per'->>'paise')::numeric end;
      v_val := case
        when v_per is null or v_per <= 0 or v_size.amount is null then null
        when v_p->'price_per'->>'unit' = 'kg' and v_size.unit = 'g' then round(v_per * v_size.amount / 1000)::bigint::text
        when v_p->'price_per'->>'unit' = 'l' and v_size.unit = 'ml' then round(v_per * v_size.amount / 1000)::bigint::text
        when v_p->'price_per'->>'unit' = 'piece' and v_size.unit = 'piece' then round(v_per * v_size.amount)::bigint::text
      end;
      if v_src is null or v_val is null or v_val::bigint <= 0 then v_bump := 'refused';
      else v_bump := core.details_put(null, v_prod.id, 'price', v_val, v_src, v_conf, p_batch, v_notes);
      end if;
      v_out := jsonb_set(v_out, array[v_bump], to_jsonb((v_out->>v_bump)::int + 1));
    end if;
    -- The average shelf life in normal storage (the best before).
    if v_p ? 'shelf_life_days' and jsonb_typeof(v_p->'shelf_life_days') = 'number' then
      v_per := (v_p->>'shelf_life_days')::numeric;
      if v_src is null or v_per not between 1 and 3650 or v_per <> round(v_per) then v_bump := 'refused';
      else v_bump := core.details_put(null, v_prod.id, 'shelf_life_days', (v_p->>'shelf_life_days')::int::text, v_src, v_conf, p_batch, v_notes);
      end if;
      v_out := jsonb_set(v_out, array[v_bump], to_jsonb((v_out->>v_bump)::int + 1));
    end if;
  end loop;

  -- Shelf life by kind: a new kind, or a researched row nobody reviewed yet.
  for v_k in select value from jsonb_array_elements(coalesce(p_kinds, '[]'::jsonb)) loop
    v_src := nullif(trim(v_k->>'source'), '');
    v_per := case when jsonb_typeof(v_k->'days') = 'number' then (v_k->>'days')::numeric end;
    continue when v_src is null or v_per is null or v_per not between 1 and 3650
               or not exists (select 1 from public.categories where slug = v_k->>'category_slug' and owner_store_id is null);
    insert into public.shelf_life_rules (category_slug, days, source, confidence, updated_by)
    values (v_k->>'category_slug', round(v_per)::int, left(v_src, 500),
            case when v_k->>'confidence' in ('high', 'medium', 'low') then v_k->>'confidence' end, core.default_list_actor())
    on conflict (category_slug) do update
      set days = excluded.days, source = excluded.source, confidence = excluded.confidence, updated_by = excluded.updated_by, updated_at = now()
    where shelf_life_rules.reviewed_at is null and shelf_life_rules.source is not null
      and (shelf_life_rules.days, shelf_life_rules.source, shelf_life_rules.confidence) is distinct from (excluded.days, excluded.source, excluded.confidence);
    if found then
      v_out := jsonb_set(v_out, '{kinds}', to_jsonb((v_out->>'kinds')::int + 1));
    end if;
  end loop;

  perform set_config('ration.details_load', '', true);
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Who may call what
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.shelf_life_text(integer) from public, anon, authenticated;
revoke execute on function core.legal_details(uuid[]) from public, anon, authenticated;
revoke execute on function core.details_marks_edited() from public, anon, authenticated, service_role;
revoke execute on function core.details_mark_json(public.product_value_marks) from public, anon, authenticated, service_role;
revoke execute on function core.details_put(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated, service_role;

revoke execute on function public.product_details(uuid, uuid) from public;
grant execute on function public.product_details(uuid, uuid) to anon, authenticated, service_role;
revoke execute on function public.default_list_unpark(text, integer, uuid[]) from public, anon, service_role;
grant execute on function public.default_list_unpark(text, integer, uuid[]) to authenticated;
revoke execute on function public.admin_default_lists() from public, anon, service_role;
grant execute on function public.admin_default_lists() to authenticated;
revoke execute on function public.admin_default_list_batches(text) from public, anon, service_role;
grant execute on function public.admin_default_list_batches(text) to authenticated;

revoke execute on function public.default_list_park_details_missing(text, uuid[]) from public, anon;
grant execute on function public.default_list_park_details_missing(text, uuid[]) to authenticated, service_role;
revoke execute on function public.admin_load_researched_details(jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.admin_load_researched_details(jsonb, jsonb, jsonb, text) to authenticated, service_role;
do $$
declare
  f text;
begin
  foreach f in array array['public.admin_product_legal(uuid)', 'public.admin_details_to_review(text, uuid, text, integer, integer)',
                           'public.admin_details_mark_reviewed(bigint[])', 'public.admin_shelf_life_rules()',
                           'public.admin_shelf_life_set(text, integer)', 'public.admin_shelf_life_reviewed(text)'] loop
    execute format('revoke execute on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
