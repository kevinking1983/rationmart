-- Photos offline (0117, photosoffline build): thumb.wikimedia.org links (which browsers do not load)
-- become the same path on upload.wikimedia.org, in products (every photo, order kept) and category
-- covers, and nothing else changes; the seed has none left. And the test system's photo copy
-- (ration-test photos.mjs), which takes a photo that cannot be copied off its product with
-- array_remove as the database itself: the last photo gone, 0103's products_photo_removed parks the
-- product on the backup list ("no photo" batch of the day), so 0108 never shows it; a product that
-- keeps another photo stays. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_cat uuid := (select id from public.categories where owner_store_id is null and parent_id is not null order by sort_order, slug limit 1);
  v_top uuid;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_thumb text := 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/Champignon.jpg/500px-Champignon.jpg?utm_source=commons.wikimedia.org';
  v_upload text := 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Champignon.jpg/500px-Champignon.jpg?utm_source=commons.wikimedia.org';
  v_other text := 'https://images.openfoodfacts.org/images/products/890/front_en.4.400.jpg';
  v_n integer;
  v_batch integer;
begin
  -- 1. The seed is rebuilt from the rewritten catalogue files (scripts/photo-links.test.mjs checks
  -- it), but hold-list.sql runs 0045 again, as an old database had it, with its thumb.wikimedia.org
  -- photos: the fix leaves none anywhere.
  perform core.fix_wikimedia_photo_links();
  if exists (select 1 from public.products p, unnest(p.images) x where x like '%thumb.wikimedia.org%')
     or exists (select 1 from public.categories where image_url like '%thumb.wikimedia.org%') then
    raise exception 'thumb.wikimedia.org links left after the fix';
  end if;

  -- 2. An existing database: only the thumb.wikimedia.org links change, the photos keep their order.
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'PO Mushroom', 'po-mushroom', '200 g', 5000, 4500, array[v_other, v_thumb, ''])
  returning id into v_a;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'PO Pack', 'po-pack', '1 kg', 9000, 8000, array[v_other])
  returning id into v_b;
  insert into public.categories (name, slug, image_url) values ('PO Cover', 'po-cover', v_thumb) returning id into v_top;
  v_n := core.fix_wikimedia_photo_links();
  if v_n <> 2 then
    raise exception 'expected 2 rows rewritten (one product, one category), got %', v_n;
  end if;
  if (select images from public.products where id = v_a) is distinct from array[v_other, v_upload, ''] then
    raise exception 'product photos not rewritten in order: %', (select images from public.products where id = v_a);
  end if;
  if (select images from public.products where id = v_b) is distinct from array[v_other] then
    raise exception 'a product without a thumb.wikimedia.org photo changed';
  end if;
  if (select image_url from public.categories where id = v_top) is distinct from v_upload then
    raise exception 'category cover not rewritten';
  end if;
  if core.fix_wikimedia_photo_links() <> 0 then
    raise exception 'a second run changed something';
  end if;
  if core.wikimedia_upload_link('http://thumb.wikimedia.org/x') <> 'https://upload.wikimedia.org/x'
     or core.wikimedia_upload_link('https://example.org/thumb.wikimedia.org/x') <> 'https://example.org/thumb.wikimedia.org/x' then
    raise exception 'wikimedia_upload_link rewrites the wrong part';
  end if;

  -- 3. A photo that could not be copied comes off (as photos.mjs does it). The last one gone: parked.
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values (v_cat, 'PO Lost', 'po-lost', '500 g', 6000, 5500, array[v_upload])
  returning id into v_c;
  insert into public.default_list_items (section, slot, product_id) values ('dark_store', 'active', v_c), ('dark_store', 'active', v_a);
  update public.products set images = array_remove(images, v_upload) where slug = 'po-lost' and v_upload = any (images);
  if exists (select 1 from public.default_list_items where product_id = v_c and slot = 'active') then
    raise exception 'a product left without a photo stayed on the active list';
  end if;
  select batch into v_batch from public.default_list_items where product_id = v_c and section = 'dark_store' and slot = 'backup';
  if v_batch is null or (select label from public.default_list_batches where section = 'dark_store' and number = v_batch) not like '% · no photo · %' then
    raise exception 'a product left without a photo is not in the no-photo batch';
  end if;
  -- One photo of several gone: the product still has a photo and stays.
  update public.products set images = array_remove(images, v_upload) where slug = 'po-mushroom' and v_upload = any (images);
  if (select images from public.products where id = v_a) is distinct from array[v_other, ''] then
    raise exception 'array_remove changed the other photos';
  end if;
  if not exists (select 1 from public.default_list_items where product_id = v_a and section = 'dark_store' and slot = 'active') then
    raise exception 'a product that kept a photo was parked';
  end if;
  -- A cover that could not be copied is cleared: the category shows its products' photos instead.
  update public.categories set image_url = null where slug = 'po-cover' and image_url = v_upload;
  if (select image_url from public.categories where id = v_top) is not null then
    raise exception 'cover not cleared';
  end if;

  -- 4. Nobody but the database may call the new functions.
  if has_function_privilege('anon', 'core.fix_wikimedia_photo_links()', 'execute')
     or has_function_privilege('authenticated', 'core.fix_wikimedia_photo_links()', 'execute')
     or has_function_privilege('service_role', 'core.wikimedia_upload_link(text)', 'execute') then
    raise exception 'the photo link functions are callable from outside';
  end if;
  raise notice 'photos-offline: ok';
end;
$$;

rollback;
