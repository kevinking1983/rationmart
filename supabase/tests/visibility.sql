-- Runs after the other tests. No photo, never seen (0108): every catalogue function the website and
-- the apps call leaves out a product without a photo (a store's shelves and search, product pages and
-- the cart's refresh through store_stock, categories, explore without a location on the default
-- lists, a B2B shop, similar items, the recommendations, "Buy again", the monthly plan and the
-- assistant's product lookups), while the same product with a photo is there; and the old
-- catalogue's products without a photo are parked as one batch per section, "Batch N · no photo ·
-- <date>", once (a second run makes nothing). Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- Acts as someone: null for the database itself, else a login (or the app key alone for 'anon').
create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_dark uuid;
  v_shop uuid := (select id from public.stores where code = 'RT01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_today text := to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
  v_other uuid;
  v_addr2 uuid;
  v_parent uuid;
  v_shelf uuid;
  v_bare_shelf uuid;
  v_anchor_shelf uuid;
  v_anchor uuid;  -- with a photo, on its own shelf: what the others are bought with
  v_p uuid;       -- with a photo
  v_q uuid;       -- with a photo, the same shelf and size
  v_n uuid;       -- no photo, the same shelf and size, the cheapest
  v_bare uuid;    -- no photo, alone on its shelf
  v_loose uuid;   -- no photo, on no list
  v_parked uuid;  -- no photo, already on the backup list
  v_order uuid;
  v_vec real[] := array_fill(0.25::real, array[16]);
  v_ids uuid[];
  v_r jsonb;
  v_r2 jsonb;
  v_n_batches integer;
  i integer;
begin
  -- The dark store serving the test customer's address (the orders below need it).
  v_dark := (select l.id from public.addresses a, public.find_serving_location('dark_store', a.lat, a.lng) l where a.id = v_addr);
  if v_admin is null or v_user is null or v_dark is null or v_shop is null or v_addr is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;

  -- Shelves under a RATION category, and the products.
  v_parent := (select c.id from public.categories c join public.categories d on d.id = c.parent_id and d.parent_id is null
                where c.owner_store_id is null and c.is_active order by c.sort_order, c.id limit 1);
  insert into public.categories (parent_id, name, slug) values (v_parent, 'Vis shelf', 'vis-shelf') returning id into v_shelf;
  insert into public.categories (parent_id, name, slug) values (v_parent, 'Vis bare shelf', 'vis-bare-shelf') returning id into v_bare_shelf;
  insert into public.categories (parent_id, name, slug) values (v_parent, 'Vis anchor shelf', 'vis-anchor-shelf') returning id into v_anchor_shelf;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_anchor_shelf, 'Vischeck Papad', 'vischeck-papad', '200 g', 6000, 5000, array['https://img.test/vischeck-papad.jpg']) returning id into v_anchor;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_shelf, 'Zyxvis Moong Dal', 'zyxvis-moong-dal', '500 g', 10000, 9000, array['https://img.test/zyxvis-moong-dal.jpg']) returning id into v_p;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_shelf, 'Zyxvis Moong Dal Premium', 'zyxvis-moong-dal-premium', '500 g', 10000, 9500, array['https://img.test/zyxvis-moong-dal-premium.jpg']) returning id into v_q;
  -- An image list with only empty paths counts as no photo (core.has_photo).
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_shelf, 'Zyxvis Moong Dal Loose', 'zyxvis-moong-dal-loose', '500 g', 10000, 5000, array['', '  ']) returning id into v_n;
  insert into public.products (category_id, name, slug, unit_label, mrp, price)
  values (v_bare_shelf, 'Zyxvis Urad Dal Loose', 'zyxvis-urad-dal-loose', '500 g', 10000, 6000) returning id into v_bare;
  insert into public.products (category_id, name, slug, unit_label, mrp, price)
  values (v_bare_shelf, 'Zyxvis Chana Dal Loose', 'zyxvis-chana-dal-loose', '500 g', 10000, 6000) returning id into v_loose;
  insert into public.products (category_id, name, slug, unit_label, mrp, price)
  values (v_bare_shelf, 'Zyxvis Masoor Dal Loose', 'zyxvis-masoor-dal-loose', '500 g', 10000, 6000) returning id into v_parked;
  insert into public.product_categories (product_id, category_id, sort_order)
  values (v_anchor, v_anchor_shelf, 1), (v_p, v_shelf, 1), (v_q, v_shelf, 2), (v_n, v_shelf, 3), (v_bare, v_bare_shelf, 1)
  on conflict do nothing;
  -- In stock and offered at the dark store and at the B2B shop.
  insert into public.inventory (store_id, product_id, quantity, listed)
  select s, x, 30, true from unnest(array[v_dark, v_shop]) s, unnest(array[v_anchor, v_p, v_q, v_n, v_bare]) x
  on conflict (store_id, product_id) do update set quantity = 30, reserved = 0, listed = true;
  -- On the 10-minute active list (as the seed or an old list may have them), and one on its backup list.
  insert into public.default_list_items (section, slot, product_id, listed)
  select 'dark_store', 'active', x, true from unnest(array[v_p, v_q, v_n, v_bare]) x on conflict do nothing;
  insert into public.default_list_items (section, slot, product_id, listed, batch) values ('dark_store', 'backup', v_parked, true, 1);
  -- Lens fingerprints for both of the shelf's look-alikes.
  perform public.lens_save_fingerprint(v_p, 'https://img.test/zyxvis-moong-dal.jpg', 'vis-test', v_vec);
  perform public.lens_save_fingerprint(v_n, 'https://img.test/zyxvis-moong-dal-loose.jpg', 'vis-test', v_vec);
  -- Three orders by another customer, so the anchor is "often bought with" all three shelf products.
  insert into auth.users (phone) values ('919999910801') returning id into v_other;
  insert into public.addresses
  select (jsonb_populate_record(null::public.addresses, to_jsonb(a) || jsonb_build_object('id', gen_random_uuid(), 'user_id', v_other))).*
    from public.addresses a where a.id = v_addr
  returning id into v_addr2;
  for i in 1 .. 3 loop
    v_order := (public.place_order(v_other, v_dark, v_addr2, jsonb_build_array(
                  jsonb_build_object('product_id', v_anchor, 'quantity', 1), jsonb_build_object('product_id', v_p, 'quantity', 1),
                  jsonb_build_object('product_id', v_n, 'quantity', 1)), 'cod') ->> 'order_id')::uuid;
    perform public.advance_order(v_order, 'delivered', v_admin, null);
  end loop;
  -- A staple on the shelf for the monthly plan (the cheapest there has no photo).
  insert into public.ration_staples (label, category_slug, per_person_month, base, priority) values ('Vischeck dal', 'vis-shelf', 500, 'g', 0);

  -- ======================================================== 1. A visitor (no login)
  perform pg_temp.act(null, 'anon');
  execute 'set local role anon';
  -- What the store's product cards, pages, sizes and the cart's refresh read (catalog.ts).
  if not exists (select 1 from public.store_stock where store_id = v_dark and product_id = v_p)
     or exists (select 1 from public.store_stock where store_id = v_dark and product_id in (v_n, v_bare)) then
    raise exception 'store_stock: the photo rule is not applied';
  end if;
  v_ids := array(select s.id from public.search_products(v_dark, 'Zyxvis', 20) s);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) or v_bare = any (v_ids) then raise exception 'search: %', v_ids; end if;
  v_r := public.browse_products(v_dark, array[v_shelf]);
  if not (v_r -> 'ids' ? v_p::text) or v_r -> 'ids' ? v_n::text or (v_r ->> 'total')::int <> 2 then raise exception 'browse a shelf: %', v_r; end if;
  if (public.browse_products(v_dark, array[v_bare_shelf]) ->> 'total')::int <> 0 then raise exception 'browse: a shelf of products without a photo is not empty'; end if;
  v_ids := array(select public.similar_products(v_dark, v_p, 40));
  if not (v_q = any (v_ids)) or v_n = any (v_ids) then raise exception 'similar items: %', v_ids; end if;
  if not exists (select 1 from public.store_categories(v_dark) where id = v_shelf) then raise exception 'categories: the shelf with a photo product is missing'; end if;
  if exists (select 1 from public.store_categories(v_dark) where id = v_bare_shelf) then raise exception 'categories: a shelf of products without a photo is shown'; end if;
  -- Explore without a location: the 10-minute active default list.
  v_ids := array(select l.product_id from public.default_list_prices('dark_store', array[v_p, v_q, v_n, v_bare]) l);
  if not (v_p = any (v_ids) and v_q = any (v_ids)) or v_n = any (v_ids) or v_bare = any (v_ids) then raise exception 'list prices: %', v_ids; end if;
  v_r := public.default_list_browse('dark_store', array[v_shelf]);
  if not (v_r -> 'ids' ? v_p::text) or v_r -> 'ids' ? v_n::text then raise exception 'list browse: %', v_r; end if;
  v_ids := array(select s.id from public.default_list_search('dark_store', 'Zyxvis', 20) s);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) or v_bare = any (v_ids) then raise exception 'list search: %', v_ids; end if;
  v_ids := array(select public.default_list_similar('dark_store', v_p, 40));
  if not (v_q = any (v_ids)) or v_n = any (v_ids) then raise exception 'list similar: %', v_ids; end if;
  if not exists (select 1 from public.default_list_categories('dark_store') where id = v_shelf)
     or exists (select 1 from public.default_list_categories('dark_store') where id = v_bare_shelf) then
    raise exception 'list categories: the photo rule is not applied';
  end if;
  -- A written shopping list (the website's and apps' "Order from a list").
  v_r := public.match_shopping_list(v_dark, 'zyxvis moong dal');
  v_ids := array(select (c ->> 'product_id')::uuid from jsonb_array_elements(v_r -> 'lines' -> 0 -> 'candidates') c);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) then raise exception 'shopping list: %', v_r; end if;
  -- Recommendations (complete my basket, the assistant's "goes with").
  v_ids := array(select s.product_id from public.basket_suggestions(v_dark, array[v_anchor], 20) s);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) then raise exception 'basket suggestions: %', v_ids; end if;
  v_ids := array(select s.product_id from public.assistant_related(v_dark, array[v_anchor], 10) s);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) then raise exception 'assistant related: %', v_ids; end if;
  execute 'reset role';

  -- ======================================================== 2. A B2B shop (seen by RATION's people, the database itself)
  perform pg_temp.act(null, null);
  if not exists (select 1 from public.store_stock where store_id = v_shop and product_id = v_p)
     or exists (select 1 from public.store_stock where store_id = v_shop and product_id = v_n) then
    raise exception 'B2B shop stock: the photo rule is not applied';
  end if;
  v_r := public.browse_products(v_shop, array[v_shelf]);
  if not (v_r -> 'ids' ? v_p::text) or v_r -> 'ids' ? v_n::text then raise exception 'B2B shop browse: %', v_r; end if;

  -- ======================================================== 3. A customer: the assistant, Lens, the plan, Buy again
  perform pg_temp.act(v_user, 'authenticated');
  v_r := public.ai_store_candidates(v_dark, array['zyxvis moong dal'], 10);
  v_ids := array(select (c ->> 'product_id')::uuid from jsonb_array_elements(v_r -> 0 -> 'candidates') c);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) then raise exception 'assistant candidates: %', v_r; end if;
  v_r := public.ai_catalog_candidates(v_dark, array['zyxvis moong dal']);
  v_ids := array(select (c ->> 'product_id')::uuid from jsonb_array_elements(v_r -> 0 -> 'candidates') c);
  if v_n = any (v_ids) then raise exception 'catalogue candidates: %', v_r; end if;
  v_r := public.ai_lens_candidates(v_dark, v_vec, 'vis-test', 60);
  v_ids := array(select (c ->> 'product_id')::uuid from jsonb_array_elements(v_r) c);
  if not (v_p = any (v_ids)) or v_n = any (v_ids) then raise exception 'Lens: %', v_r; end if;
  v_r := public.ration_plan_suggest(v_dark, 100000000, 1);
  if (select (x ->> 'product_id')::uuid from jsonb_array_elements(v_r -> 'items') x where x ->> 'reason' like 'Vischeck dal%') is distinct from v_p then
    raise exception 'monthly plan: the staple should be the cheapest with a photo: %', v_r -> 'items';
  end if;
  perform pg_temp.act(v_other, 'authenticated');
  v_ids := array(select b.product_id from public.customer_buy_again(200) b);
  if not (v_p = any (v_ids) and v_anchor = any (v_ids)) or v_n = any (v_ids) then raise exception 'buy again: %', v_ids; end if;

  -- The store's people still see everything (the Console, the store's own screens).
  perform pg_temp.act(v_admin, 'authenticated');
  if (select count(*) from public.inventory where store_id = v_dark and product_id in (v_n, v_bare)) <> 2 then
    raise exception 'the store lost its inventory rows of products without a photo';
  end if;

  -- ======================================================== 4. The old catalogue parked, once
  -- Not for customers or visitors.
  if has_function_privilege('anon', 'public.default_list_park_catalogue_without_photos()', 'execute') then
    raise exception 'visitors may park the catalogue';
  end if;
  perform pg_temp.act(v_user, 'authenticated');
  begin
    perform public.default_list_park_catalogue_without_photos();
    raise exception 'a customer parked the catalogue';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform pg_temp.act(v_admin, 'authenticated');
  v_r := public.default_list_park_catalogue_without_photos();
  if (select count(*) from jsonb_object_keys(v_r)) <> 3 then raise exception 'parking: a batch on every section expected: %', v_r; end if;
  if exists (select 1 from jsonb_each(v_r) e where e.value ->> 'label' <> 'Batch ' || (e.value ->> 'batch') || ' · no photo · ' || v_today) then
    raise exception 'parking: batch labels %', v_r;
  end if;
  -- Off the active list into the batch; the one on no list in it too, on every section; the one
  -- already on the backup list stays in its batch; the products with a photo stay active.
  if (select batch from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_n) is distinct from (v_r -> 'dark_store' ->> 'batch')::int
     or (select batch from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_bare) is distinct from (v_r -> 'dark_store' ->> 'batch')::int
     or exists (select 1 from public.default_list_items where section = 'dark_store' and slot = 'active' and product_id in (v_n, v_bare)) then
    raise exception 'parking: the active list''s products without a photo did not move into the batch';
  end if;
  if (select count(*) from public.default_list_items where slot = 'backup' and product_id = v_loose) <> 3 then
    raise exception 'parking: a product on no list should be parked on all three sections';
  end if;
  if (select batch from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_parked) <> 1 then
    raise exception 'parking: a product already on the backup list left its batch';
  end if;
  if (select count(*) from public.default_list_items where section = 'dark_store' and slot = 'active' and product_id in (v_p, v_q)) <> 2 then
    raise exception 'parking: products with a photo left the active list';
  end if;
  if exists (select 1 from public.default_list_items d join public.products p on p.id = d.product_id
              where d.slot = 'active' and not core.has_photo(p.images)) then
    raise exception 'parking: a product without a photo is still on an active list';
  end if;
  if ((v_r -> 'dark_store' ->> 'products')::int) <> (select count(*) from public.default_list_items where section = 'dark_store' and slot = 'backup' and batch = (v_r -> 'dark_store' ->> 'batch')::int) then
    raise exception 'parking: the count is wrong: %', v_r;
  end if;
  -- Again: nothing left to park, no new batch (the updates may run it more than once).
  v_n_batches := (select count(*) from public.default_list_batches);
  v_r2 := public.default_list_park_catalogue_without_photos();
  if v_r2 <> '{}'::jsonb or (select count(*) from public.default_list_batches) <> v_n_batches then
    raise exception 'parking again made a batch: %', v_r2;
  end if;
  -- The database itself (the updates run it from the migration) may run it too.
  perform pg_temp.act(null, null);
  if public.default_list_park_catalogue_without_photos() <> '{}'::jsonb then raise exception 'the database itself: not idempotent'; end if;

  raise notice 'visibility: no photo, never seen; the catalogue parked once';
end $$;
rollback;
