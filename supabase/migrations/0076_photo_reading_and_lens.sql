-- 0076: reading photos and "Lens" product search on RATION's own computer (free, local, no paid
-- service), under the company rule (CLAUDE.md): AI recommends and serves; people decide.
--
-- * The vision service (services/vision, Docker, CPU only; scripts/system/vision.mjs, VISION=on)
--   reads text in a photo line by line (open-source text reader) and makes a picture fingerprint
--   (an open-source image model). The edge function ai-assist calls it; nothing here needs it, and
--   with it off everything works as before.
-- * Two features in the register, both Off:
--   photo_reading  a photo of a handwritten or printed list becomes lines on the photo, each with
--                  the matched product and how sure it is (fixed rules first, the local model for
--                  what they cannot match); lines it cannot read are left for the customer to type.
--                  The customer confirms before anything goes in the cart; the executive's photo
--                  orders show the same marked photo and still build the bill themselves.
--   lens_search    a customer's photo of a product finds the closest-looking products at their
--                  location, the text on the pack (brand, size) putting the exact one first. Search
--                  results (serve). The photo is not kept.
--   Printed documents (supplier bills, delivery slips, price lists) keep their own features
--   (bill_reader, admin_documents): with the vision service on, its text goes to the model with
--   the photo.
-- * product_photo_fingerprints: one fingerprint per catalogue photo (its URL, so a changed photo is
--   indexed again), written only by the database owner (the runner's `vision index` on this
--   computer). The vector is a float4[] at length 1 and the search works out cosine similarity in
--   SQL, so it runs without the pgvector extension (CI's database has none). Upgrade path: a
--   vector(512) column with an HNSW index once pgvector is available, when the catalogue grows past
--   a few tens of thousands of photos.
-- * The AI role can only read the nearest products at a location (ai_lens_candidates); it still
--   writes nothing but ai_record_recommendation.

-- ---------------------------------------------------------------------------------------------
-- 1. The register (both Off). Local only: a budget of 1 US$ that a free provider never spends
--    (ai_begin refuses a feature whose budget is 0).
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance, notes) values
  ('photo_reading', 'Reading list photos',
   'Reads a photo of a handwritten or printed shopping list on RATION''s computer (open-source text reader) and shows it on the photo line by line, each line with the matched product and how sure it is: fixed rules match first, the local model only what they cannot. Lines it cannot read are boxed for the customer to type. The customer confirms before anything goes in the cart. The executive''s photo orders show the same marked photo; the executive still checks and builds the bill. English for now.',
   'Share of lines read and matched that the customer keeps; fewer photo orders the executive types in full.',
   'Lists are typed, read by the shopping list feature, or sent to the store as a photo order.', 1, '{local}', 40,
   'Runs on RATION''s computer: the vision service (VISION=on, npm run prod -- vision prepare) and the local model. No outside provider, no cost. Photos are not kept unless the customer sends them to the store.'),
  ('lens_search', 'Lens: find products by photo',
   'A customer''s photo of a product finds the closest-looking products at their location (a picture fingerprint of every catalogue photo, worked out on RATION''s computer); the text on the pack (brand, size) puts the exact one first. Search results only; the photo is not kept.',
   'Share of Lens searches where the customer adds an item from the first three results.',
   'The customer types a search, or uses Find a product from a photo.', 1, '{local}', 60,
   'Runs on RATION''s computer: the vision service (VISION=on). Index the catalogue photos with npm run prod -- vision index (again after photos change). No outside provider, no cost.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 2. Picture fingerprints of the catalogue photos
-- ---------------------------------------------------------------------------------------------
create table public.product_photo_fingerprints (
  product_id uuid not null references public.products (id) on delete cascade,
  image_url text not null,
  model text not null,                       -- the image model that made it; a new model means a new index
  embedding real[] not null check (array_ndims(embedding) = 1 and cardinality(embedding) between 16 and 2048),
  indexed_at timestamptz not null default now(),
  primary key (product_id, image_url)
);
comment on table public.product_photo_fingerprints is 'A picture fingerprint (length-1 vector) per catalogue photo, for Lens search. Written only by the database owner (vision index).';
alter table public.product_photo_fingerprints enable row level security;
revoke all on table public.product_photo_fingerprints from public, anon, authenticated;
grant all on table public.product_photo_fingerprints to service_role;

-- Cosine similarity of two vectors of the same length (null otherwise). Plain SQL, no extension.
create or replace function public.cosine_similarity(a real[], b real[])
returns double precision language sql immutable strict parallel safe as $$
  select case when cardinality(a) <> cardinality(b) or cardinality(a) = 0 then null
              else (select sum(x::float8 * y) / nullif(sqrt(sum(x::float8 * x)) * sqrt(sum(y::float8 * y)), 0)
                      from unnest(a, b) as t(x, y)) end;
$$;
grant execute on function public.cosine_similarity(real[], real[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Lens: the nearest products at a location (the AI service's read function)
-- ---------------------------------------------------------------------------------------------
-- The location's listed, orderable products whose catalogue photo looks most like the customer's
-- photo (its fingerprint, p_vector, from the same model), best photo per product, with what the
-- edge function needs to put the exact pack first (name, brand, pack size). Read after the photo's
-- fingerprint was made; nothing is stored.
create or replace function public.ai_lens_candidates(p_store_id uuid, p_vector real[], p_model text, p_limit integer default 24)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 24), 60));
  v_norm double precision;
  v_unit real[];
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_store_id is null or p_vector is null or array_ndims(p_vector) <> 1 or cardinality(p_vector) not between 16 and 2048
     or coalesce(trim(p_model), '') = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_norm := (select sqrt(sum(x::float8 * x)) from unnest(p_vector) x);
  if v_norm is null or v_norm = 0 or v_norm = 'NaN'::float8 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Saved fingerprints are at length 1 (lens_save_fingerprint), so with the photo's at length 1 too
  -- the cosine similarity is the dot product: a third of the work over the whole catalogue.
  v_unit := (select array_agg((x / v_norm)::real order by n) from unnest(p_vector) with ordinality t(x, n));
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'product_id', c.id, 'slug', c.slug, 'name', c.name, 'brand', c.brand, 'unit', c.unit_label,
             'price', c.price, 'mrp', c.mrp, 'available', c.available > 0, 'image', c.images[1],
             'similarity', round(c.similarity::numeric, 4)) order by c.similarity desc, c.name), '[]'::jsonb)
      from (select p.id, p.slug, p.name, b.name as brand, p.unit_label, p.mrp, coalesce(i.price_override, p.price) as price,
                   p.images, public.available(i) as available, best.similarity
              from public.products p
              join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
              left join public.brands b on b.id = p.brand_id
              cross join lateral (select max((select sum(x::float8 * y) from unnest(f.embedding, v_unit) t(x, y))) as similarity
                                    from public.product_photo_fingerprints f
                                   where f.product_id = p.id and f.model = p_model
                                     and cardinality(f.embedding) = cardinality(v_unit)) best
             where p.is_active and p.orderable and best.similarity is not null
             order by best.similarity desc, p.name
             limit v_limit) c);
end;
$$;
revoke execute on function public.ai_lens_candidates(uuid, real[], text, integer) from public, anon, authenticated, service_role;
grant execute on function public.ai_lens_candidates(uuid, real[], text, integer) to ai_service;

-- ---------------------------------------------------------------------------------------------
-- 4. Indexing (the database owner only: `vision index` on this computer)
-- ---------------------------------------------------------------------------------------------
-- The catalogue photos (every web address on an active product) without a fingerprint from this
-- model: new products, changed photos, or all of them again with p_all.
create or replace function public.lens_photos_to_index(p_model text, p_all boolean default false)
returns table (product_id uuid, image_url text) language sql stable set search_path = public as $$
  select p.id, u.url
    from public.products p
    cross join lateral (select distinct trim(x) as url from unnest(p.images) x where trim(x) ~* '^https?://') u
   where p.is_active
     and (coalesce(p_all, false)
          or not exists (select 1 from public.product_photo_fingerprints f
                          where f.product_id = p.id and f.image_url = u.url and f.model = p_model))
   order by p.name, u.url;
$$;

-- Saves one photo's fingerprint at length 1 (so similarity is comparable across photos).
create or replace function public.lens_save_fingerprint(p_product_id uuid, p_image_url text, p_model text, p_embedding real[])
returns void language plpgsql set search_path = public as $$
declare
  v_norm double precision;
begin
  if p_product_id is null or coalesce(trim(p_image_url), '') = '' or coalesce(trim(p_model), '') = ''
     or p_embedding is null or array_ndims(p_embedding) <> 1 or cardinality(p_embedding) not between 16 and 2048 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_norm := (select sqrt(sum(x::float8 * x)) from unnest(p_embedding) x);
  if v_norm is null or v_norm = 0 or v_norm = 'NaN'::float8 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.product_photo_fingerprints (product_id, image_url, model, embedding, indexed_at)
  values (p_product_id, trim(p_image_url), trim(p_model), (select array_agg((x / v_norm)::real order by n) from unnest(p_embedding) with ordinality t(x, n)), now())
  on conflict (product_id, image_url) do update set model = excluded.model, embedding = excluded.embedding, indexed_at = now();
end;
$$;

-- Removes fingerprints of photos no longer on their product (changed or removed), of products no
-- longer active, and of other models. Returns how many went.
create or replace function public.lens_prune(p_model text)
returns integer language plpgsql set search_path = public as $$
declare
  n integer;
begin
  delete from public.product_photo_fingerprints f
   using public.products p
   where p.id = f.product_id
     and (not p.is_active or f.model <> p_model
          or not exists (select 1 from unnest(p.images) x where trim(x) = f.image_url));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- For `vision status`: catalogue photos, how many have a fingerprint from this model, the newest.
create or replace function public.lens_index_summary(p_model text)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'photos', (select count(*) from public.products p cross join lateral (select distinct trim(x) from unnest(p.images) x where trim(x) ~* '^https?://') u where p.is_active),
    'indexed', (select count(*) from public.product_photo_fingerprints f join public.products p on p.id = f.product_id where p.is_active and f.model = p_model),
    'to_index', (select count(*) from public.lens_photos_to_index(p_model, false)),
    'last_indexed_at', (select max(indexed_at) from public.product_photo_fingerprints));
$$;

revoke execute on function public.lens_photos_to_index(text, boolean), public.lens_save_fingerprint(uuid, text, text, real[]),
  public.lens_prune(text), public.lens_index_summary(text) from public, anon, authenticated, service_role;
