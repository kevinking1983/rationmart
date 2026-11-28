-- Runs after the other tests. The backup lines (0129): every product on a section's backup list once,
-- in its line by the rule (1 no photo; 2 photo not judged; 3 photo not fit; 4 fit, no description;
-- 5 fit with a description, other reasons, or ready), inside the batch it was parked in; the line
-- following the product as it is now (a description added, a new photo); the photo verdict stored per
-- product (from a "not fit" batch label, the photo sort, a person, who wins); one place per product
-- (a second park moves it, a second row is refused); "ready" moved back by default_list_unpark; and
-- who may call what. Rolled back.
\set ON_ERROR_STOP on
begin;
-- shelflife build (0131): the migration loads the researched shelf life by kind; these checks start
-- from an empty table (a kind with no shelf life yet), so clear it inside this rolled-back test.
delete from public.shelf_life_rules;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_sub uuid;
  v_brand uuid;
  pa uuid; pb uuid; pc uuid; pd uuid; pe uuid; pf uuid; pg uuid;
  b_mixed integer; b_notfit integer; b_licence integer; b_again integer;
  v jsonb;
  x jsonb;
  n integer;
  url text := 'http://127.0.0.1:54321/storage/v1/object/public/product-images/own/backuplines/';
begin
  if v_admin is null or v_user is null then raise exception 'test people missing (run after smoke.sql)'; end if;
  select c.id into v_sub from public.categories c
   where c.owner_store_id is null and c.parent_id is not null and not exists (select 1 from public.categories y where y.parent_id = c.id)
   order by c.slug limit 1;
  insert into public.brands (name, slug) values ('Backup Lines Brand', 'backup-lines-brand') returning id into v_brand;

  -- Loose items (no brand, nobody set as packer) need net quantity, price and best before (0109): a
  -- shelf life of their own makes them complete. pf is packed by a supplier with no maker: not complete.
  insert into public.products (category_id, name, slug, unit_label, mrp, price, description, shelf_life_days)
  values (v_sub, 'BL No Photo', 'bl-no-photo-1kg', '1 kg', 10000, 9000, 'Has a description', 180) returning id into pa;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, shelf_life_days)
  values (v_sub, 'BL Not Judged', 'bl-not-judged-1kg', '1 kg', 10000, 9000, array[url || 'b.jpg'], 180) returning id into pb;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, shelf_life_days)
  values (v_sub, 'BL Not Fit', 'bl-not-fit-1kg', '1 kg', 10000, 9000, array[url || 'c.jpg'], 180) returning id into pc;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, shelf_life_days)
  values (v_sub, 'BL Fit No Description', 'bl-fit-nodesc-1kg', '1 kg', 10000, 9000, array[url || 'd.jpg'], 180) returning id into pd;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, description, shelf_life_days)
  values (v_sub, 'BL Ready', 'bl-ready-1kg', '1 kg', 10000, 9000, array[url || 'e.jpg'], 'All there', 180) returning id into pe;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, description, packed_by)
  values (v_sub, v_brand, 'BL Details Missing', 'bl-details-missing-1kg', '1 kg', 10000, 9000, array[url || 'f.jpg'], 'Packed by someone', 'supplier') returning id into pf;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, description, shelf_life_days)
  values (v_sub, 'BL Licence', 'bl-licence-20pcs', '20 pcs', 10000, 9000, array[url || 'g.jpg'], 'Held for a licence', 180) returning id into pg;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  -- Parked as the catalogue import parks them (products on neither list go straight into the batch).
  b_mixed := public.default_list_park('dark_store', array[pa, pb, pd, pe, pf], 'Batch 99 · details missing · 1 Dec 2026');
  b_notfit := public.default_list_park('dark_store', array[pc], 'not fit for application · 1 Dec 2026');
  b_licence := public.default_list_park('dark_store', array[pg], 'needs a licence check · 1 Dec 2026');
  if b_mixed is null or b_notfit is null or b_licence is null then raise exception 'parking failed'; end if;

  -- 1. The verdict from the "not fit" batch label (what the migration did for what was parked then).
  perform set_config('request.jwt.claim.sub', '', true);
  n := core.photo_verdicts_from_batches();
  if n < 1 or (select verdict || '/' || source from public.product_photo_verdicts where product_id = pc) is distinct from 'not_fit/batch_label' then
    raise exception 'the not-fit batch label should give a not-fit verdict (%)', n;
  end if;
  if core.photo_verdicts_from_batches() <> 0 then raise exception 'a second run should record nothing'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- The photo sort's verdicts (as the catalogue import records them): pd, pe, pf fit.
  n := public.admin_set_photo_verdicts(jsonb_build_array(
         jsonb_build_object('product_id', pd, 'verdict', 'fit', 'reason', 'right product, Indian pack'),
         jsonb_build_object('product_id', pe, 'verdict', 'fit'),
         jsonb_build_object('product_id', pf, 'verdict', 'fit'),
         jsonb_build_object('product_id', pg, 'verdict', 'fit'),
         jsonb_build_object('product_id', pa, 'verdict', 'fit')), 'photo_sort');
  if n <> 4 then raise exception 'four verdicts expected (no photo skipped), got %', n; end if;
  if exists (select 1 from public.product_photo_verdicts where product_id = pa) then raise exception 'a product without a photo got a verdict'; end if;
  if public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pd, 'verdict', 'fit', 'reason', 'right product, Indian pack')), 'photo_sort') <> 0 then
    raise exception 'the same verdict again should change nothing';
  end if;

  -- 2. The lines.
  v := public.admin_backup_lines('dark_store');
  if v ->> 'section' <> 'dark_store' then raise exception 'section missing'; end if;
  -- Every product on the backup list once.
  if (select count(*) from jsonb_array_elements(v -> 'products')) <> (select count(*) from public.default_list_items where section = 'dark_store' and slot = 'backup')
     or (select count(distinct e ->> 'product_id') from jsonb_array_elements(v -> 'products') e) <> (select count(*) from jsonb_array_elements(v -> 'products')) then
    raise exception 'every backup product exactly once';
  end if;
  if exists (select 1 from jsonb_array_elements(v -> 'products') e where (e ->> 'line')::int not between 1 and 5) then raise exception 'a line outside 1..5'; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pa::text;
  if (x ->> 'line')::int <> 1 or x ->> 'photo' is not null or x ->> 'photo_verdict' is not null or (x ->> 'batch')::int <> b_mixed then raise exception 'no photo: line 1 in its batch (%)', x; end if;
  if x ->> 'batch_label' not like 'Batch ' || b_mixed || ' · details missing · 1 Dec 2026' then raise exception 'batch label: %', x ->> 'batch_label'; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pb::text;
  if (x ->> 'line')::int <> 2 or x ->> 'photo_verdict' <> 'not_judged' or (x -> 'missing') ? 'description' is not true then raise exception 'not judged, no description: line 2 (%)', x; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pc::text;
  if (x ->> 'line')::int <> 3 or x ->> 'photo_verdict' <> 'not_fit' or x ->> 'photo_source' <> 'batch_label' or (x ->> 'batch')::int <> b_notfit then raise exception 'not fit: line 3 (%)', x; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pd::text;
  if (x ->> 'line')::int <> 4 or x -> 'missing' <> '["description"]'::jsonb or x ->> 'photo_reason' <> 'right product, Indian pack' or x ->> 'photo_source' <> 'photo_sort' or (x ->> 'ready')::boolean then
    raise exception 'fit, no description: line 4 (%)', x;
  end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pe::text;
  if (x ->> 'line')::int <> 5 or x -> 'missing' <> '[]'::jsonb or not (x ->> 'ready')::boolean or x ->> 'best_before' is null then raise exception 'complete: line 5, ready (%)', x; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pf::text;
  if (x ->> 'line')::int <> 5 or (x ->> 'ready')::boolean or not ((x -> 'missing') ?& array['manufacturer', 'address', 'customer_care', 'country_of_origin', 'best_before'])
     or (x -> 'missing') ? 'description' or x ->> 'brand' <> 'Backup Lines Brand' then
    raise exception 'details missing: line 5 with its reasons (%)', x;
  end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pg::text;
  if (x ->> 'line')::int <> 5 or x -> 'missing' <> '["licence_check"]'::jsonb or (x ->> 'ready')::boolean then raise exception 'licence check: line 5, not ready (%)', x; end if;
  -- The batches with their counts.
  if (select (e ->> 'products')::int from jsonb_array_elements(v -> 'batches') e where (e ->> 'number')::int = b_mixed) <> 5 then raise exception 'batch count'; end if;

  -- 3. The line follows the product as it is now.
  update public.products set description = 'Now it has one' where id = pd;
  update public.products set images = array[url || 'c2.jpg'] where id = pc;
  v := public.admin_backup_lines('dark_store');
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pd::text;
  if (x ->> 'line')::int <> 5 or not (x ->> 'ready')::boolean or (x ->> 'batch')::int <> b_mixed then raise exception 'a description added: line 5, ready, same batch (%)', x; end if;
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pc::text;
  if (x ->> 'line')::int <> 2 or x ->> 'photo_verdict' <> 'not_judged' or (x ->> 'batch')::int <> b_notfit then raise exception 'a new photo is not judged: line 2, same batch (%)', x; end if;
  -- The same photo at another address (the API's host) keeps its verdict.
  update public.products set images = array['https://api.example.in/storage/v1/object/public/product-images/own/backuplines/e.jpg'] where id = pe;
  v := public.admin_backup_lines('dark_store');
  if (select e ->> 'photo_verdict' from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pe::text) <> 'fit' then raise exception 'the same photo moved host should stay fit'; end if;

  -- 4. A person's verdict wins over the photo sort on the same photo; a new photo starts again.
  n := public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pb, 'verdict', 'fit', 'reason', 'Checked by hand')));
  if n <> 1 or (select source || '/' || decided_by::text from public.product_photo_verdicts where product_id = pb) <> 'person/' || v_admin then raise exception 'a person''s verdict, under the person'; end if;
  if public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pb, 'verdict', 'not_fit', 'reason', 'blurred')), 'photo_sort') <> 0
     or (select verdict from public.product_photo_verdicts where product_id = pb) <> 'fit' then
    raise exception 'the photo sort replaced a person''s verdict';
  end if;
  update public.products set images = array[url || 'b2.jpg'] where id = pb;
  if public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pb, 'verdict', 'not_fit', 'reason', 'blurred')), 'photo_sort') <> 1 then
    raise exception 'on a new photo the photo sort may judge again';
  end if;
  v := public.admin_backup_lines('dark_store');
  select e into x from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pb::text;
  if (x ->> 'line')::int <> 3 or x ->> 'photo_reason' <> 'blurred' then raise exception 'not fit on the new photo: line 3 (%)', x; end if;
  begin
    perform public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pb, 'verdict', 'maybe')));
    raise exception 'a bad verdict was accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.admin_set_photo_verdicts('[]'::jsonb, 'batch_label');
    raise exception 'a bad source was accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- 5. One place per product: parking it again moves it into the new batch (never two rows), and a
  -- second backup row for it is refused by the list's key.
  b_again := public.default_list_park('dark_store', array[pa], 'moved by hand');
  if b_again is not null then raise exception 'a product only on the backup list is not parked again (it stays in its batch)'; end if;
  insert into public.default_list_items (section, slot, product_id) values ('dark_store', 'active', pa)
  on conflict do nothing;
  perform core.default_list_to_backup('dark_store', array[pa], b_licence);
  if (select count(*) from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = pa) <> 1
     or (select batch from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = pa) <> b_licence then
    raise exception 'parked again: one backup row, in the new batch';
  end if;
  begin
    insert into public.default_list_items (section, slot, product_id, batch) values ('dark_store', 'backup', pa, b_mixed);
    raise exception 'a second backup row was accepted';
  exception when unique_violation then null;
  end;
  if exists (select 1 from public.default_list_items where slot = 'backup' group by section, product_id having count(*) > 1) then
    raise exception 'a product in two batches of one section';
  end if;

  -- 6. Ready to go back to active: the person's button is default_list_unpark.
  if public.default_list_unpark('dark_store', b_mixed, array[pe]) <> 1 then raise exception 'the ready product should move back'; end if;
  v := public.admin_backup_lines('dark_store');
  if exists (select 1 from jsonb_array_elements(v -> 'products') e where e ->> 'product_id' = pe::text) then raise exception 'moved back: off the backup lines'; end if;
  if not exists (select 1 from public.default_list_items where section = 'dark_store' and slot = 'active' and product_id = pe) then raise exception 'moved back: on the active list'; end if;
  -- Another section's backup list is its own.
  if exists (select 1 from jsonb_array_elements(public.admin_backup_lines('godown') -> 'products') e where e ->> 'product_id' = pb::text) then raise exception 'the 2-day lines show 10-minute products'; end if;

  -- 7. Who may call what.
  begin
    perform public.admin_backup_lines('nowhere');
    raise exception 'a bad section was accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_backup_lines('dark_store');
    raise exception 'a customer read the backup lines';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_set_photo_verdicts(jsonb_build_array(jsonb_build_object('product_id', pb, 'verdict', 'fit')));
    raise exception 'a customer judged a photo';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  if has_function_privilege('anon', 'public.admin_backup_lines(text)', 'execute')
     or has_function_privilege('anon', 'public.admin_set_photo_verdicts(jsonb, text)', 'execute')
     or has_function_privilege('service_role', 'public.admin_set_photo_verdicts(jsonb, text)', 'execute')
     or has_table_privilege('authenticated', 'public.product_photo_verdicts', 'insert')
     or has_table_privilege('authenticated', 'public.product_photo_verdicts', 'select') then
    raise exception 'grants too wide';
  end if;
end $$;
rollback;
