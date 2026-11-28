-- Runs after the other tests. Product details the law requires (0109): what a packed and a loose
-- item must show and what they still lack (brand details inherited, a product's own maker with its
-- own address, best before from the shelf life by kind), the customer's product page ("Packed by
-- RationMart" with the store's address), loading the research with "Researched, to review" marks
-- (refused values, a person's values kept, a second load changing nothing), Reviewed and an edit
-- clearing a mark with who and when, Console > Products > To review, the shelf life by kind in
-- Settings (logged), and the "details missing" batches (parking, moving back only once complete).
-- Who may do what. Rolled back.
\set ON_ERROR_STOP on
begin;
-- shelflife build (0131): the migration loads the researched shelf life by kind; these checks start
-- from an empty table (a kind with no shelf life yet), so clear it inside this rolled-back test.
delete from public.shelf_life_rules;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_gd01 uuid := (select id from public.stores where code = 'GD01');
  v_today text := to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
  v_sub uuid;
  v_sub_slug text;
  v_parent_slug text;
  v_brand uuid;
  v_brand2 uuid;
  p_packed uuid; p_own uuid; p_loose uuid; p_nophoto uuid;
  v jsonb;
  r record;
  n integer;
  v_mark bigint;
  v_log bigint;
  b integer;
begin
  if v_admin is null or v_user is null or v_gd01 is null then raise exception 'test people or stores missing (run after smoke.sql)'; end if;

  -- A sub category with a parent (the shelf life by kind is set on the parent).
  select c.id, c.slug, pc.slug into v_sub, v_sub_slug, v_parent_slug
    from public.categories c join public.categories pc on pc.id = c.parent_id
   where c.owner_store_id is null and not exists (select 1 from public.categories x where x.parent_id = c.id)
   order by c.slug limit 1;
  insert into public.brands (name, slug) values ('Details Test Brand', 'details-test-brand') returning id into v_brand;
  insert into public.brands (name, slug, manufacturer) values ('Details Own Brand', 'details-own-brand', 'Set By A Person Pvt Ltd') returning id into v_brand2;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images)
  values (v_sub, v_brand, 'Details Test Packed', 'details-test-packed-500g', '500 g', 10000, 9000, array['https://x.example/a.jpg']) returning id into p_packed;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, manufacturer, packed_by)
  values (v_sub, v_brand, 'Details Test Own Maker', 'details-test-own-1kg', '1 kg', 20000, 18000, array['https://x.example/b.jpg'], 'Co-Packer Foods', 'supplier') returning id into p_own;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, images)
  values (v_sub, 'Details Test Loose (Loose)', 'details-test-loose-500g', '500 g', 5000, 5000, 5, array['https://x.example/c.jpg']) returning id into p_loose;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price)
  values (v_sub, v_brand, 'Details Test No Photo', 'details-test-nophoto-500g', '500 g', 10000, 9000) returning id into p_nophoto;

  -- 1. What is required. A packed item with nothing yet lacks all but net quantity and MRP; a loose
  -- one only its best before.
  select * into r from core.legal_details(array[p_packed]);
  if r.kind <> 'packed' or r.missing <> array['manufacturer or packer', 'address', 'country of origin', 'consumer care', 'best before'] then
    raise exception 'packed item missing list wrong: % %', r.kind, r.missing;
  end if;
  select * into r from core.legal_details(array[p_loose]);
  if r.kind <> 'loose' or r.missing <> array['best before'] then raise exception 'loose item missing list wrong: % %', r.kind, r.missing; end if;
  if core.shelf_life_text(1) <> '1 day from packing' or core.shelf_life_text(45) <> '45 days from packing'
     or core.shelf_life_text(180) <> '6 months from packing' or core.shelf_life_text(365) <> '1 year from packing' or core.shelf_life_text(730) <> '2 years from packing' then
    raise exception 'shelf life wording wrong';
  end if;

  -- 2. Who may load the research: admins and the service key; not a customer, not the no-login key.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_load_researched_details('{}', '[]', '[]', 'x');
    raise exception 'a customer loaded research';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_details_mark_reviewed(array[1::bigint]);
    raise exception 'a customer reviewed a mark';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_shelf_life_set(v_parent_slug, 30);
    raise exception 'a customer set a shelf life';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.default_list_park_details_missing();
    raise exception 'a customer parked products';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_load_researched_details(jsonb, jsonb, jsonb, text)', 'execute')
     or has_function_privilege('anon', 'public.default_list_park_details_missing(text, uuid[])', 'execute')
     or has_function_privilege('anon', 'core.legal_details(uuid[])', 'execute') then
    raise exception 'the no-login key may call the details functions';
  end if;

  -- 3. The load, as the owner (an admin): brand details, the loose item's GST, price and shelf life,
  -- and a kind's shelf life. Refused: GST 12 (not a rate since 22 Sep 2025), no source, a wrong kind.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_load_researched_details(
    jsonb_build_object(
      'Details Test Brand', jsonb_build_object('manufacturer', 'Test Foods Pvt Ltd', 'address', 'Plot 4, Medchal, Telangana 501401', 'consumer_care', '1800 123 4567',
                                               'country_of_origin', 'India', 'kind', 'manufacturer', 'source', 'https://testfoods.example/contact', 'confidence', 'high'),
      'details own brand', jsonb_build_object('manufacturer', 'Research Says Ltd', 'kind', 'wrongkind', 'source', 'https://own.example', 'confidence', 'low'),
      'No Such Brand', jsonb_build_object('manufacturer', 'Nobody', 'source', 'https://x.example')),
    jsonb_build_array(
      jsonb_build_object('slug', 'details-test-loose-500g', 'tax_rate', 0, 'price_per', jsonb_build_object('unit', 'kg', 'paise', 12000), 'shelf_life_days', 180,
                         'source', 'https://gst.example/schedule', 'confidence', 'medium'),
      jsonb_build_object('slug', 'details-test-packed-500g', 'tax_rate', 12, 'source', 'https://x.example'),
      jsonb_build_object('slug', 'details-test-own-1kg', 'shelf_life_days', 30),
      jsonb_build_object('slug', 'no-such-slug', 'tax_rate', 5, 'source', 'https://x.example')),
    jsonb_build_array(jsonb_build_object('category_slug', v_parent_slug, 'days', 270, 'source', 'Shortest of 3 researched products of this kind', 'confidence', 'medium'),
                      jsonb_build_object('category_slug', 'no-such-category', 'days', 10, 'source', 'x')),
    'images-v1 batch 1');
  if (v->>'set')::int <> 8 or (v->>'refused')::int <> 3 or (v->>'kept')::int <> 1 or (v->>'unknown_brands')::int <> 1 or (v->>'unknown_products')::int <> 1 or (v->>'kinds')::int <> 1 then
    raise exception 'load counts wrong: %', v;
  end if;
  if (select concat_ws('|', manufacturer, manufacturer_address, customer_care, country_of_origin, maker_kind) from public.brands where id = v_brand)
     <> 'Test Foods Pvt Ltd|Plot 4, Medchal, Telangana 501401|1800 123 4567|India|manufacturer' then
    raise exception 'brand details not loaded';
  end if;
  if (select manufacturer from public.brands where id = v_brand2) <> 'Set By A Person Pvt Ltd' then raise exception 'a person''s brand value was replaced'; end if;
  if (select concat_ws('|', price, mrp, tax_rate::int, shelf_life_days) from public.products where id = p_loose) <> '6000|6000|0|180' then
    raise exception 'loose values not loaded: %', (select concat_ws('|', price, mrp, tax_rate, shelf_life_days) from public.products where id = p_loose);
  end if;
  if (select tax_rate from public.products where id = p_packed) <> 0 or (select shelf_life_days from public.products where id = p_own) is not null then
    raise exception 'refused values were written';
  end if;
  if (select count(*) from public.product_value_marks where status = 'to_review' and (brand_id = v_brand or product_id = p_loose)) <> 8
     or exists (select 1 from public.product_value_marks where brand_id = v_brand and (batch <> 'images-v1 batch 1' or created_by <> v_admin or confidence <> 'high' or source <> 'https://testfoods.example/contact')) then
    raise exception 'marks wrong';
  end if;
  -- Again: nothing changes.
  select max(id) into v_mark from public.product_value_marks;
  v := public.admin_load_researched_details(
    jsonb_build_object('Details Test Brand', jsonb_build_object('manufacturer', 'Test Foods Pvt Ltd', 'address', 'Plot 4, Medchal, Telangana 501401', 'consumer_care', '1800 123 4567',
                                                               'country_of_origin', 'India', 'kind', 'manufacturer', 'source', 'https://testfoods.example/contact', 'confidence', 'high')),
    jsonb_build_array(jsonb_build_object('slug', 'details-test-loose-500g', 'tax_rate', 0, 'price_per', jsonb_build_object('unit', 'kg', 'paise', 12000), 'shelf_life_days', 180,
                                         'source', 'https://gst.example/schedule', 'confidence', 'medium')),
    jsonb_build_array(jsonb_build_object('category_slug', v_parent_slug, 'days', 270, 'source', 'Shortest of 3 researched products of this kind', 'confidence', 'medium')),
    'images-v1 batch 1');
  if (v->>'set')::int <> 0 or (v->>'same')::int <> 8 or (v->>'kinds')::int <> 0 or (select max(id) from public.product_value_marks) <> v_mark then
    raise exception 'a second load should change nothing: %', v;
  end if;

  -- 4. Inherited: the packed item shows its brand's details and its kind's shelf life; a product
  -- with its own maker keeps its own (and, with no own address, lacks one: never the brand's).
  select * into r from core.legal_details(array[p_packed]);
  if r.maker <> 'Test Foods Pvt Ltd' or r.maker_label <> 'Manufacturer' or r.address <> 'Plot 4, Medchal, Telangana 501401' or r.best_before <> '9 months from packing'
     or cardinality(r.missing) <> 0 or r.inherited <> array['manufacturer', 'manufacturer_address', 'country_of_origin', 'customer_care'] then
    raise exception 'inherited details wrong: %', row_to_json(r);
  end if;
  select * into r from core.legal_details(array[p_own]);
  if r.maker <> 'Co-Packer Foods' or r.maker_label <> 'Packer' or r.address is not null or r.missing <> array['address'] or r.country_of_origin <> 'India' then
    raise exception 'own maker details wrong: %', row_to_json(r);
  end if;
  -- The customer's page, without a login: the packed item's details; the loose one packed by
  -- RationMart at the store's address; RationMart's own customer care.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  execute 'set local role anon';
  v := public.product_details(null, p_packed);
  if v->>'kind' <> 'packed' or v->>'manufacturer' <> 'Test Foods Pvt Ltd' or v->>'maker_label' <> 'Manufacturer' or v->>'best_before' <> '9 months from packing'
     or v->>'customer_care' <> '1800 123 4567' or v->>'country_of_origin' <> 'India' or v->>'net_quantity' <> '500 g' then
    execute 'reset role';
    raise exception 'packed product page wrong: %', v;
  end if;
  v := public.product_details(v_gd01, p_loose);
  if v->>'kind' <> 'loose' or v->>'manufacturer' <> 'RationMart' or v->>'maker_label' <> 'Packed by' or v->>'best_before' <> '6 months from packing'
     or v->>'manufacturer_address' is distinct from (select address from public.stores where id = v_gd01) then
    execute 'reset role';
    raise exception 'loose product page wrong: %', v;
  end if;
  -- Customers never see the marks or the shelf life table.
  if exists (select 1 from public.product_value_marks) or exists (select 1 from public.shelf_life_rules) then
    execute 'reset role';
    raise exception 'visitors see the marks';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  if exists (select 1 from public.product_value_marks) then
    execute 'reset role';
    raise exception 'a customer sees the marks';
  end if;
  execute 'reset role';

  -- 5. To review: by batch, brand and field; Reviewed and an edit clear a mark, with who and when.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_details_to_review(null, v_brand, null, 100, 0);
  if (v->>'total')::int <> 5 or exists (select 1 from jsonb_array_elements(v->'items') x where x->>'brand' <> 'Details Test Brand' or (x->>'brand_products')::int <> 3) then
    raise exception 'to review by brand wrong: %', v;
  end if;
  v := public.admin_details_to_review('images-v1 batch 1', null, 'price', 100, 0);
  if (v->>'total')::int <> 1 or v->'items'->0->>'product' <> 'Details Test Loose (Loose)' or v->'items'->0->>'value' <> '6000' then raise exception 'to review by field wrong: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_details_to_review()->'fields') x where x->>'field' = 'manufacturer' and (x->>'n')::int >= 1) then
    raise exception 'to review counts by field missing';
  end if;
  select id into v_mark from public.product_value_marks where brand_id = v_brand and field = 'country_of_origin' and status = 'to_review';
  if public.admin_details_mark_reviewed(array[v_mark]) <> 1 or public.admin_details_mark_reviewed(array[v_mark]) <> 0 then raise exception 'reviewed twice'; end if;
  if (select concat_ws('|', status, decided_by = v_admin, decided_at is not null) from public.product_value_marks where id = v_mark) <> 'reviewed|t|t' then
    raise exception 'reviewed not logged';
  end if;
  update public.brands set customer_care = 'care@testfoods.example' where id = v_brand;
  if (select concat_ws('|', status, decided_by = v_admin) from public.product_value_marks where brand_id = v_brand and field = 'customer_care' order by id desc limit 1) <> 'edited|t' then
    raise exception 'an edit should clear the mark';
  end if;
  update public.products set price = 5900 where id = p_loose;
  if (select status from public.product_value_marks where product_id = p_loose and field = 'price' order by id desc limit 1) <> 'edited' then raise exception 'a price edit should clear its mark'; end if;
  v := public.admin_product_legal(p_loose);
  if jsonb_array_length(v->'marks') <> 3 or v->'details'->>'kind' <> 'loose' then raise exception 'product page marks wrong: %', v; end if;
  v := public.admin_product_legal(p_packed);
  if (select count(*) from jsonb_array_elements(v->'marks') x where x->>'target' = 'brand') <> 5 or v->'brand'->>'name' <> 'Details Test Brand' then
    raise exception 'the brand''s marks on the product page wrong: %', v;
  end if;
  -- A value a person decided on is never replaced by research.
  v := public.admin_load_researched_details(
    jsonb_build_object('Details Test Brand', jsonb_build_object('consumer_care', '1800 999 9999', 'country_of_origin', 'Nepal', 'source', 'https://newer.example')),
    jsonb_build_array(jsonb_build_object('slug', 'details-test-loose-500g', 'price_per', jsonb_build_object('unit', 'kg', 'paise', 20000), 'source', 'https://newer.example')), '[]', 'images-v1 batch 2');
  if (v->>'kept')::int <> 3 or (select customer_care from public.brands where id = v_brand) <> 'care@testfoods.example' or (select price from public.products where id = p_loose) <> 5900 then
    raise exception 'research replaced a person''s decision: %', v;
  end if;

  -- 6. Shelf life by kind: an admin's number counts as reviewed; Reviewed on a researched row; logged.
  if (select reviewed_at from public.shelf_life_rules where category_slug = v_parent_slug) is not null then raise exception 'a researched kind should wait for review'; end if;
  select max(id) into v_log from public.admin_settings_log;
  perform public.admin_shelf_life_reviewed(v_parent_slug);
  if (select reviewed_by from public.shelf_life_rules where category_slug = v_parent_slug) <> v_admin then raise exception 'shelf life Reviewed not saved'; end if;
  perform public.admin_shelf_life_set(v_sub_slug, 20);
  if (select concat_ws('|', days, reviewed_by = v_admin) from public.shelf_life_rules where category_slug = v_sub_slug) <> '20|t' then raise exception 'shelf life set wrong'; end if;
  if (select count(*) from public.admin_settings_log where id > v_log and setting = 'shelf_life' and admin_id = v_admin) < 2 then raise exception 'shelf life changes not logged'; end if;
  if (select best_before from core.legal_details(array[p_packed])) <> '20 days from packing' then raise exception 'the nearest kind should win'; end if;
  if (select r2->>'category' from jsonb_array_elements(public.admin_shelf_life_rules()) r2 where r2->>'category_slug' = v_sub_slug) is null then raise exception 'shelf life list wrong'; end if;
  begin
    perform public.admin_shelf_life_set(v_sub_slug, 0);
    raise exception 'zero days accepted';
  exception when others then
    if sqlerrm <> 'BAD_DAYS' then raise; end if;
  end;
  perform public.admin_shelf_life_set(v_sub_slug, null);
  if exists (select 1 from public.shelf_life_rules where category_slug = v_sub_slug) then raise exception 'shelf life not removed'; end if;
  -- A reviewed kind stays when the research is loaded again.
  perform public.admin_load_researched_details('{}', '[]', jsonb_build_array(jsonb_build_object('category_slug', v_parent_slug, 'days', 30, 'source', 'newer')), null);
  if (select days from public.shelf_life_rules where category_slug = v_parent_slug) <> 270 then raise exception 'research replaced a reviewed shelf life'; end if;

  -- 7. "Details missing": the 2-day active list's products with a photo and a detail missing are
  -- parked as one new batch; the one without a photo is not (that is the "no photo" button's).
  perform public.admin_update_default_list('godown', 'active', array[p_packed, p_own, p_loose], 'add');
  insert into public.default_list_items (section, slot, product_id) values ('godown', 'active', p_nophoto) on conflict do nothing;
  if (select (x->>'details_missing')::int from jsonb_array_elements(public.admin_default_lists()) x where x->>'section' = 'godown' and x->>'slot' = 'active') < 1 then
    raise exception 'the list summary should count details missing';
  end if;
  n := public.default_list_park_details_missing('godown', array[p_packed, p_own, p_loose, p_nophoto]);
  if n <> 1 then raise exception 'one product (own maker without an address) should be parked, got %', n; end if;
  select batch into b from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p_own;
  if (select label from public.default_list_batches where section = 'godown' and number = b) <> 'Batch ' || b || ' · details missing · ' || v_today then
    raise exception 'details missing batch label wrong: %', (select label from public.default_list_batches where section = 'godown' and number = b);
  end if;
  if not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p_nophoto)
     or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p_packed) then
    raise exception 'complete products and products without a photo should stay';
  end if;
  if (select (x->>'details_missing')::int from jsonb_array_elements(public.admin_default_list_batches('godown')) x where (x->>'number')::int = b) <> 1 then
    raise exception 'the batch should count its products with details missing';
  end if;
  if public.default_list_park_details_missing('godown', array[p_own]) <> 0 then raise exception 'parking again should move nothing'; end if;
  -- Moving back: refused while incomplete, done once complete.
  n := public.default_list_unpark('godown', b);
  if n <> 0 or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p_own) then
    raise exception 'an incomplete product moved back';
  end if;
  update public.products set manufacturer_address = 'Unit 2, Patancheru, Telangana' where id = p_own;
  n := public.default_list_unpark('godown', b, array[p_own]);
  if n <> 1 or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p_own) then
    raise exception 'a complete product should move back';
  end if;
  -- The service key parks too (the import).
  update public.products set manufacturer_address = null where id = p_own;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  if public.default_list_park_details_missing('godown', array[p_own]) <> 1 then raise exception 'the service key should park'; end if;
  perform set_config('request.jwt.claim.role', '', true);
  raise notice 'product details, marks, shelf life by kind and details-missing batches OK';
end $$;
rollback;
