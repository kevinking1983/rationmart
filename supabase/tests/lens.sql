-- Runs after smoke.sql. Reading photos and Lens (0076): the two features start off and run on the
-- local route; picture fingerprints are saved at length 1 by the database owner only; cosine
-- similarity works in plain SQL (no pgvector); the AI role reads the nearest products at a location
-- (listed and orderable there, same model) and nothing else; changed photos are indexed again.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_tomato uuid;
  v_onion uuid;
  v_potato uuid;
  v_elsewhere uuid;
  e1 real[] := array_fill(0::real, array[16]);
  e2 real[] := array_fill(0::real, array[16]);
  v_mix real[];
  v jsonb;
  n integer;
begin
  if v_user is null or v_store is null then raise exception 'test people or RC01 missing (run after smoke.sql)'; end if;

  -- 1. The register: both Off, local only, with a budget a free provider never spends.
  if (select count(*) from public.ai_features where key in ('photo_reading', 'lens_search') and mode = 'off' and route = '{local}' and monthly_budget_usd > 0) <> 2 then
    raise exception 'photo_reading and lens_search must start Off on the local route';
  end if;

  -- 2. Cosine similarity in SQL.
  if public.cosine_similarity(array[1, 0]::real[], array[2, 0]::real[]) <> 1
     or public.cosine_similarity(array[1, 0]::real[], array[0, 3]::real[]) <> 0
     or public.cosine_similarity(array[1, 0]::real[], array[-1, 0]::real[]) <> -1
     or abs(public.cosine_similarity(array[1, 1]::real[], array[1, 0]::real[]) - 0.70710678) > 1e-6
     or public.cosine_similarity(array[1, 0]::real[], array[1, 0, 0]::real[]) is not null
     or public.cosine_similarity(array[0, 0]::real[], array[1, 0]::real[]) is not null then
    raise exception 'cosine similarity wrong';
  end if;

  -- Three products at RC01, and one active product that RC01 does not list.
  select i.product_id into v_tomato from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and i.listed and p.name = 'Tomato' and p.orderable and p.is_active limit 1;
  select i.product_id into v_onion from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and i.listed and p.name = 'Onion' and p.orderable and p.is_active limit 1;
  select i.product_id into v_potato from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and i.listed and p.name = 'Potato' and p.orderable and p.is_active limit 1;
  select p.id into v_elsewhere from public.products p
   where p.is_active and p.orderable and not exists (select 1 from public.inventory i where i.product_id = p.id and i.store_id = v_store and i.listed) limit 1;
  if v_tomato is null or v_onion is null or v_potato is null or v_elsewhere is null then raise exception 'seed products missing'; end if;
  update public.products set images = array['https://img.test/tomato-1.jpg', 'https://img.test/tomato-2.jpg'] where id = v_tomato;
  update public.products set images = array['https://img.test/onion.jpg'] where id = v_onion;
  update public.products set images = array['https://img.test/potato.jpg', '', 'not-a-link'] where id = v_potato;
  update public.products set images = array['https://img.test/elsewhere.jpg'] where id = v_elsewhere;

  -- 3. Indexing (the database owner): what is missing, saved at length 1, changed photos again.
  delete from public.product_photo_fingerprints;
  if exists (select 1 from public.lens_photos_to_index('clip-test') t where t.image_url !~ '^https?://') then
    raise exception 'only web addresses are indexed';
  end if;
  if (select count(*) from public.lens_photos_to_index('clip-test') t where t.product_id in (v_tomato, v_onion, v_potato, v_elsewhere)) <> 5 then
    raise exception 'photos to index wrong: %', (select jsonb_agg(t) from public.lens_photos_to_index('clip-test') t where t.product_id in (v_tomato, v_onion, v_potato, v_elsewhere));
  end if;
  e1[1] := 5;    -- "looks like a tomato"
  e2[2] := 0.5;  -- "looks like an onion"
  v_mix := e1;
  v_mix[2] := 2; -- a potato photo between the two, nearer the tomato
  perform public.lens_save_fingerprint(v_tomato, 'https://img.test/tomato-1.jpg', 'clip-test', e1);
  perform public.lens_save_fingerprint(v_tomato, 'https://img.test/tomato-2.jpg', 'clip-test', e2);
  perform public.lens_save_fingerprint(v_onion, 'https://img.test/onion.jpg', 'clip-test', e2);
  perform public.lens_save_fingerprint(v_potato, 'https://img.test/potato.jpg', 'clip-test', v_mix);
  perform public.lens_save_fingerprint(v_elsewhere, 'https://img.test/elsewhere.jpg', 'clip-test', e1);
  if exists (select 1 from public.product_photo_fingerprints f
              where abs((select sum(x::float8 * x) from unnest(f.embedding) x) - 1) > 1e-5) then
    raise exception 'fingerprints are not saved at length 1';
  end if;
  -- Saving again replaces (one row per photo).
  perform public.lens_save_fingerprint(v_onion, 'https://img.test/onion.jpg', 'clip-test', e2);
  if (select count(*) from public.product_photo_fingerprints where product_id = v_onion) <> 1 then raise exception 'saving again added a row'; end if;
  if exists (select 1 from public.lens_photos_to_index('clip-test') t where t.product_id in (v_tomato, v_onion, v_potato, v_elsewhere)) then
    raise exception 'indexed photos listed again';
  end if;
  if (select count(*) from public.lens_photos_to_index('clip-test', true) t where t.product_id = v_tomato) <> 2 then raise exception 'p_all should list every photo'; end if;
  if (select count(*) from public.lens_photos_to_index('clip-other') t where t.product_id = v_tomato) <> 2 then raise exception 'another model means a new index'; end if;
  begin
    perform public.lens_save_fingerprint(v_onion, 'https://img.test/onion.jpg', 'clip-test', array_fill(0::real, array[16]));
    raise exception 'expected BAD_REQUEST (an empty fingerprint)';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.lens_save_fingerprint(v_onion, 'https://img.test/onion.jpg', 'clip-test', array[1, 2]::real[]);
    raise exception 'expected BAD_REQUEST (too short)';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- 4. Lens as the AI role: nearest first, best photo per product, only what RC01 lists, same model.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  v := public.ai_lens_candidates(v_store, e1, 'clip-test', 10);
  if (v->0->>'product_id')::uuid <> v_tomato or (v->1->>'product_id')::uuid <> v_potato or (v->2->>'product_id')::uuid <> v_onion
     or (v->0->>'similarity')::numeric <> 1 or (v->2->>'similarity')::numeric <> 0
     or (v->1->>'similarity')::numeric not between 0.9 and 0.95
     or v->0->>'name' <> 'Tomato' or (v->0->>'price')::bigint <= 0 or not (v->0 ? 'available') or not (v->0 ? 'unit') then
    raise exception 'lens order wrong: %', v;
  end if;
  if exists (select 1 from jsonb_array_elements(v) c where (c->>'product_id')::uuid = v_elsewhere) then raise exception 'a product RC01 does not list was found'; end if;
  -- The onion photo of the tomato counts: the tomato is also nearest to an onion-looking photo.
  v := public.ai_lens_candidates(v_store, e2, 'clip-test', 2);
  if jsonb_array_length(v) <> 2 or (v->0->>'similarity')::numeric <> 1 or (v->1->>'similarity')::numeric <> 1 then raise exception 'best photo per product wrong: %', v; end if;
  if jsonb_array_length(public.ai_lens_candidates(v_store, e1, 'clip-other', 10)) <> 0 then raise exception 'another model''s fingerprints were compared'; end if;
  if jsonb_array_length(public.ai_lens_candidates(v_store, array_fill(1::real, array[32]), 'clip-test', 10)) <> 0 then raise exception 'vectors of another length were compared'; end if;
  begin
    perform public.ai_lens_candidates(v_store, array[1, 2]::real[], 'clip-test');
    raise exception 'expected BAD_REQUEST';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- The AI role reads through the function only, and writes nothing.
  begin
    perform 1 from public.product_photo_fingerprints;
    raise exception 'expected permission denied (fingerprints for the AI role)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lens_save_fingerprint(v_onion, 'https://img.test/onion.jpg', 'clip-test', e1);
    raise exception 'expected permission denied (lens_save_fingerprint for the AI role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- 5. A customer cannot run the search or the indexing, nor read the fingerprints.
  execute 'set local role authenticated';
  begin
    perform public.ai_lens_candidates(v_store, e1, 'clip-test');
    raise exception 'expected permission denied (ai_lens_candidates for a customer)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.product_photo_fingerprints;
    raise exception 'expected permission denied (fingerprints for a customer)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lens_prune('clip-test');
    raise exception 'expected permission denied (lens_prune for a customer)';
  exception when insufficient_privilege then null;
  end;
  if public.cosine_similarity(array[1, 0]::real[], array[1, 0]::real[]) <> 1 then raise exception 'cosine for a signed-in person'; end if;
  execute 'reset role';
  -- Without a person behind the request, nothing.
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role ai_service';
  begin
    perform public.ai_lens_candidates(v_store, e1, 'clip-test');
    raise exception 'expected UNAUTHENTICATED';
  exception when others then if sqlerrm <> 'UNAUTHENTICATED' then raise; end if;
  end;
  execute 'reset role';

  -- 6. A changed photo: the old fingerprint goes, the new photo is to index.
  update public.products set images = array['https://img.test/tomato-3.jpg', 'https://img.test/tomato-1.jpg'] where id = v_tomato;
  update public.products set is_active = false where id = v_elsewhere;
  n := public.lens_prune('clip-test');
  if n < 2 or exists (select 1 from public.product_photo_fingerprints where image_url in ('https://img.test/tomato-2.jpg', 'https://img.test/elsewhere.jpg'))
     or not exists (select 1 from public.product_photo_fingerprints where image_url = 'https://img.test/tomato-1.jpg') then
    raise exception 'prune wrong (% removed)', n;
  end if;
  if (select array_agg(t.image_url) from public.lens_photos_to_index('clip-test') t where t.product_id = v_tomato) <> array['https://img.test/tomato-3.jpg'] then
    raise exception 'the changed photo is not to index';
  end if;
  v := public.lens_index_summary('clip-test');
  if (v->>'indexed')::int < 3 or (v->>'to_index')::int < 1 or v->>'last_indexed_at' is null then raise exception 'summary wrong: %', v; end if;
  n := public.lens_prune('clip-other');
  if n < 3 or exists (select 1 from public.product_photo_fingerprints) then raise exception 'a new model''s prune keeps the old ones (% removed, % left)', n, (select count(*) from public.product_photo_fingerprints); end if;
end $$;
rollback;
