-- 0129: the backup lines (decided 28 Nov 2026, the backuplines build).
--
-- Console > Default lists gets a "Backup lines" tab: for one section's backup list (10 min, 2-day or
-- Shops), every product once, sorted into five lines by what it still needs, inside the batch it was
-- parked in. The line follows the product as it is now (add a description and it moves by itself);
-- the batch is the one it was parked in, never repeated (one backup row per product per section: the
-- primary key of default_list_items, section + slot + product, already says so).
--
--   1  No photo (with or without a description).
--   2  A photo not yet judged fit for the approvals (Play, Cashfree), and no description. A photo
--      nobody has judged yet but with a description is here too: what it needs first is the same, a
--      judgement of its photo (lines 4 and 5 are only for photos judged fit).
--   3  A photo judged not fit for the approvals, with or without a description.
--   4  A photo fit for the approvals, but no description (anything else missing is listed too).
--   5  A photo fit and a description, but something else missing or wrong: manufacturer, address,
--      customer care, country of origin, best before, net quantity, MRP or price (0109), a licence
--      check (its batch says so), a banned word or a medicine without the OTC mark (0110), or the
--      product is off sale in the catalogue. Nothing missing: "ready to go back to active", and a
--      person presses the button (the existing default_list_unpark; nothing moves by itself).
--
-- The photo verdict is stored per product (public.product_photo_verdicts): fit, not fit or not judged,
-- the reason, where it came from (the photo sort, a batch label, or a person) and the photo it judged.
-- A new photo is not judged until someone (or the next photo sort) judges it, so a verdict never
-- follows a product onto a different photo. Before this migration the only trace was the label of the
-- "not fit for application" batches, which a product leaves when it moves; those products get a "not
-- fit" verdict from their batch label here. From now on the test system's catalogue import records
-- the photo sort's verdicts (supabase/catalog/images-v1/photo-sort-*.json) for every photo it shows,
-- and a person can judge a photo in the Backup lines tab. The photo sort was an AI's reading of the
-- photos (the owner's one-time permission of 26 Nov 2026), so the Console marks its verdicts as AI;
-- a person's verdict always wins over it.
--
-- Replaced or altered here: nothing existing is replaced or altered.
-- New: product_photo_verdicts, core.photo_key, core.photo_verdict_now, core.photo_verdicts_from_batches, public.admin_backup_lines,
-- public.admin_set_photo_verdicts.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- 1. The photo verdict ------------------------------------------------------------------------------

create table public.product_photo_verdicts (
  product_id uuid primary key references public.products (id) on delete cascade,
  verdict text not null check (verdict in ('fit', 'not_fit', 'not_judged')),
  reason text check (reason is null or length(reason) <= 500),
  -- photo_sort: the photo sort's files (an AI's reading, loaded by the catalogue import);
  -- batch_label: read from the "not fit for application" batch it was parked in (this migration);
  -- person: an admin in the Console (or the owner's choice on the import's review sheet).
  source text not null check (source in ('photo_sort', 'batch_label', 'person')),
  -- The photo judged (the product's first photo then). Another photo now: not judged.
  photo text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz not null default now()
);
alter table public.product_photo_verdicts enable row level security;
create policy "product_photo_verdicts admin read" on public.product_photo_verdicts for select using (public.is_admin());
revoke all on table public.product_photo_verdicts from public, anon, authenticated;
grant select on table public.product_photo_verdicts to service_role;
comment on table public.product_photo_verdicts is
  'Whether a product''s photo is fit for the approvals (Play, Cashfree): verdict, reason, source (photo_sort = AI, batch_label, person) and the photo judged.';

-- The same photo at any address: the path inside our own storage (the API's host changes between the
-- test system, the preview and production), else the link itself.
create or replace function core.photo_key(p_url text)
returns text language sql immutable as $$
  select nullif(regexp_replace(trim(coalesce(p_url, '')), '^.*/storage/v1/object/(public/)?product-images/', ''), '');
$$;

-- A product's verdict on the photo it has now: fit / not_fit / not_judged (null without a photo).
create or replace function core.photo_verdict_now(p_images text[], v public.product_photo_verdicts)
returns text language sql immutable as $$
  select case
    when not core.has_photo(p_images) then null
    when v.product_id is null or core.photo_key(v.photo) is distinct from core.photo_key(p_images[1]) then 'not_judged'
    else v.verdict end;
$$;

-- What is parked as "not fit for application" (any section's backup list) and has no verdict yet: "not
-- fit" from its batch label, on the photo it has now (the photo sort parked it for that photo). Run
-- once here; returns how many it recorded.
create or replace function core.photo_verdicts_from_batches()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  insert into public.product_photo_verdicts (product_id, verdict, reason, source, photo)
  select distinct on (p.id) p.id, 'not_fit', 'Parked as not fit for application (' || b.label || ')', 'batch_label', p.images[1]
    from public.default_list_items d
    join public.default_list_batches b on b.section = d.section and b.number = d.batch
    join public.products p on p.id = d.product_id
   where d.slot = 'backup' and b.label like '% · not fit for application · %' and core.has_photo(p.images)
   order by p.id, b.number desc
  on conflict (product_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
select core.photo_verdicts_from_batches();

-- Records verdicts: p_rows [{product_id, verdict: fit|not_fit|not_judged, reason}], each on the photo
-- the product has now. p_source 'person' (the Console; the catalogue import for the owner's own
-- review-sheet choices) or 'photo_sort' (the catalogue import, from the photo sort's files): the photo
-- sort never replaces a person's verdict on the same photo. Products without a photo are skipped.
-- Returns how many were recorded. Admins only (the import runs as the owner).
create or replace function public.admin_set_photo_verdicts(p_rows jsonb, p_source text default 'person')
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or coalesce(p_source, '') not in ('person', 'photo_sort') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_rows) > 20000 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where coalesce(r ->> 'verdict', '') not in ('fit', 'not_fit', 'not_judged')
                 or coalesce(r ->> 'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 or length(coalesce(r ->> 'reason', '')) > 500) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.product_photo_verdicts as v (product_id, verdict, reason, source, photo, decided_by, decided_at)
  select distinct on (p.id) p.id, r ->> 'verdict', nullif(trim(r ->> 'reason'), ''), p_source, p.images[1], core.default_list_actor(), now()
    from jsonb_array_elements(p_rows) r
    join public.products p on p.id = (r ->> 'product_id')::uuid
   where core.has_photo(p.images)
   order by p.id
  on conflict (product_id) do update
    set verdict = excluded.verdict, reason = excluded.reason, source = excluded.source, photo = excluded.photo,
        decided_by = excluded.decided_by, decided_at = excluded.decided_at
   where not (excluded.source = 'photo_sort' and v.source = 'person' and core.photo_key(v.photo) is not distinct from core.photo_key(excluded.photo))
     and (v.verdict, v.reason, v.source, v.photo) is distinct from (excluded.verdict, excluded.reason, excluded.source, excluded.photo);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- 2. The backup lines -------------------------------------------------------------------------------

-- One section's backup list, every product once: its line (1..5, above), its batch (number, label,
-- when), the photo and its verdict now (with reason and source), whether it has a description, the
-- details the law asks for (0109) with what is missing, and the other reasons it is held back, as keys:
--   description, manufacturer, address, customer_care, country_of_origin, best_before, net_quantity,
--   mrp, price, licence_check, banned_word, medicine_otc, inactive.
-- ready: line 5 with nothing missing (the Console's "Ready to go back to active"). on_active: the
-- product is on the section's active list as well (a move back merges the two). sources: the research
-- sources of its researched details (0109's marks, the product's and its brand's). batches: every batch
-- with products, newest first. Admins only.
create or replace function public.admin_backup_lines(p_section text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_section is null or p_section not in ('dark_store', 'godown', 'retailer') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ids := array(select product_id from public.default_list_items where section = p_section and slot = 'backup');
  return jsonb_build_object(
    'section', p_section,
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object('number', b.number, 'label', b.label, 'created_at', b.created_at, 'products', x.n) order by b.number desc)
        from public.default_list_batches b
        join (select batch, count(*) as n from public.default_list_items where section = p_section and slot = 'backup' group by batch) x on x.batch = b.number
       where b.section = p_section), '[]'),
    'products', coalesce((
      with legal as (
        select * from core.legal_details(v_ids)
      ), base as (
        select d.product_id, d.batch, b.label as batch_label, b.created_at as batch_at,
               p.name, p.unit_label, p.item_code, p.is_active, p.images,
               br.name as brand, c.name as category,
               nullif(trim(coalesce(p.description, '')), '') is not null as has_description,
               core.has_photo(p.images) as has_photo,
               core.photo_verdict_now(p.images, v) as verdict,
               v.reason as verdict_reason, v.source as verdict_source,
               l.kind, l.maker, l.address, l.country_of_origin, l.customer_care, l.best_before,
               array_remove(array[
                 case when nullif(trim(coalesce(p.description, '')), '') is null then 'description' end,
                 case when 'manufacturer or packer' = any (l.missing) then 'manufacturer' end,
                 case when 'address' = any (l.missing) then 'address' end,
                 case when 'consumer care' = any (l.missing) then 'customer_care' end,
                 case when 'country of origin' = any (l.missing) then 'country_of_origin' end,
                 case when 'best before' = any (l.missing) then 'best_before' end,
                 case when 'net quantity' = any (l.missing) then 'net_quantity' end,
                 case when 'MRP' = any (l.missing) then 'mrp' end,
                 case when 'price' = any (l.missing) then 'price' end,
                 -- An entry the catalogue holds back for a licence check (its batch says so, catalog.mjs).
                 case when b.label ilike '%licence check%' then 'licence_check' end,
                 case when h.kind = 'banned' then 'banned_word' end,
                 case when h.kind = 'medicine' then 'medicine_otc' end,
                 case when not p.is_active and h.product_id is null then 'inactive' end], null) as missing,
               h.word as held_word,
               exists (select 1 from public.default_list_items a where a.section = p_section and a.slot = 'active' and a.product_id = d.product_id) as on_active,
               (select array_agg(distinct m.source order by m.source) from public.product_value_marks m
                 where m.status <> 'replaced' and (m.product_id = p.id or (p.brand_id is not null and m.brand_id = p.brand_id))) as sources
          from public.default_list_items d
          join public.products p on p.id = d.product_id
          join public.default_list_batches b on b.section = d.section and b.number = d.batch
          left join public.brands br on br.id = p.brand_id
          left join public.categories c on c.id = p.category_id
          left join public.product_photo_verdicts v on v.product_id = p.id
          left join legal l on l.product_id = p.id
          left join public.banned_goods_hidden h on h.product_id = p.id
         where d.section = p_section and d.slot = 'backup'
      ), lined as (
        select r.*,
               case when not r.has_photo then 1
                    when r.verdict = 'not_fit' then 3
                    when r.verdict = 'not_judged' then 2
                    when not r.has_description then 4
                    else 5 end as line
          from base r
      )
      select jsonb_agg(jsonb_build_object(
               'product_id', x.product_id, 'line', x.line,
               'batch', x.batch, 'batch_label', x.batch_label, 'batch_at', x.batch_at,
               'name', x.name, 'size', x.unit_label, 'brand', x.brand, 'category', x.category, 'item_code', x.item_code,
               'photo', case when x.has_photo then x.images[1] end,
               'photo_verdict', x.verdict,
               'photo_reason', case when x.verdict in ('fit', 'not_fit') then x.verdict_reason end,
               'photo_source', case when x.verdict in ('fit', 'not_fit') then x.verdict_source end,
               'description', x.has_description,
               'kind', x.kind, 'manufacturer', x.maker, 'address', x.address, 'country_of_origin', x.country_of_origin,
               'customer_care', x.customer_care, 'best_before', x.best_before,
               'missing', to_jsonb(x.missing), 'held_word', x.held_word,
               'sources', coalesce(to_jsonb(x.sources), '[]'),
               'on_active', x.on_active,
               'ready', x.line = 5 and cardinality(x.missing) = 0)
             order by x.line, x.batch, x.name, x.unit_label, x.product_id)
        from lined x), '[]'));
end;
$$;

-- 3. Who may call what ----------------------------------------------------------------------------

revoke execute on function core.photo_key(text) from public, anon, authenticated;
revoke execute on function core.photo_verdict_now(text[], public.product_photo_verdicts) from public, anon, authenticated;
revoke execute on function core.photo_verdicts_from_batches() from public, anon, authenticated, service_role;
revoke execute on function public.admin_set_photo_verdicts(jsonb, text) from public, anon, service_role;
grant execute on function public.admin_set_photo_verdicts(jsonb, text) to authenticated;
revoke execute on function public.admin_backup_lines(text) from public, anon, service_role;
grant execute on function public.admin_backup_lines(text) to authenticated;
