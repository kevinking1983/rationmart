-- Runs after the other tests. Batches on the backup default lists (0103): Batch 1 is what was on
-- the backup lists, parking products into a new batch and moving them (or a whole batch) back,
-- following stores taking both, "no photo, no active list" (adding, a copy, a removed photo, the
-- "Park products without a photo" button, "+ Add a new product" everywhere), restoring one batch,
-- and who may do what. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_gd01 uuid := (select id from public.stores where code = 'GD01');
  v_today text := to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
  v_store uuid;
  v_sub uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; x uuid;
  b integer; b2 integer; k integer; m integer; s integer;
  n integer;
  ng integer;
  v jsonb;
  v_changes bigint;
  v_photo text[];
begin
  if v_admin is null or v_user is null or v_gd01 is null then raise exception 'test people or stores missing (run after smoke.sql)'; end if;

  -- 1. Batch 1 of each section is the old backup list; every backup row has a batch, no active row does.
  if (select count(*) from public.default_list_batches where number = 1 and label like 'Batch 1 · the backup list of %') <> 3 then
    raise exception 'Batch 1 missing';
  end if;
  if exists (select 1 from public.default_list_items where (slot = 'backup') <> (batch is not null)) then
    raise exception 'a backup row without a batch, or an active row with one';
  end if;

  -- A godown that follows the 2-day active list (a new one starts from it and follows it).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, kind, lat, lng, location)
  select 'Batch test godown', 'BTG01', address, 'godown', lat, lng, location from public.stores where id = v_gd01
  returning id into v_store;
  if not public.store_follows_list(v_store) then raise exception 'the new godown should follow its list'; end if;

  select d.product_id into p1 from public.default_list_items d join public.products p on p.id = d.product_id
   where d.section = 'godown' and d.slot = 'active' and d.listed and core.has_photo(p.images) and p.is_active order by d.product_id limit 1;
  select d.product_id into p2 from public.default_list_items d join public.products p on p.id = d.product_id
   where d.section = 'godown' and d.slot = 'active' and d.listed and core.has_photo(p.images) and p.is_active and d.product_id <> p1 order by d.product_id limit 1;
  select p.id into p3 from public.products p
   where p.owner_store_id is null and p.is_active and not core.has_photo(p.images)
     and not exists (select 1 from public.default_list_items d where d.section = 'godown' and d.product_id = p.id) order by p.id limit 1;
  select p.id into p4 from public.products p
   where p.owner_store_id is null and p.is_active and not core.has_photo(p.images) and p.id <> p3
     and not exists (select 1 from public.default_list_items d where d.section = 'godown' and d.product_id = p.id) order by p.id limit 1;
  if p1 is null or p2 is null or p3 is null or p4 is null then raise exception 'test products missing'; end if;
  perform public.admin_update_default_list('godown', 'active', array[p1], 'price', (select mrp - 1 from public.products where id = p1));
  perform public.admin_update_default_list('godown', 'active', array[p2], 'stop');
  if (select price_override from public.inventory where store_id = v_store and product_id = p1) is distinct from (select mrp - 1 from public.products where id = p1) then
    raise exception 'the following godown should have the list price';
  end if;

  -- 2. Who may park: admins and the service key; not a customer or the no-login key.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.default_list_park('godown', array[p1], 'Customer try');
    raise exception 'a customer parked products';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.default_list_park_without_photos();
    raise exception 'a customer parked products without a photo';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.default_list_unpark('godown', 1);
    raise exception 'a customer moved a batch back';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  begin
    perform public.default_list_park('godown', array[p1], 'No login try');
    raise exception 'the no-login key parked products';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- 3. Park (as the service key, like the catalogue import): a new batch with the next number,
  -- each product keeping its list price and offered setting; the following godown stops offering.
  perform set_config('request.jwt.claim.role', 'service_role', true);
  select max(id) into v_changes from public.default_list_changes;
  b := public.default_list_park('godown', array[p1, p2], 'Test park');
  if b <> (select max(number) from public.default_list_batches where section = 'godown') or b < 2 then raise exception 'park should make the next batch, got %', b; end if;
  if (select label from public.default_list_batches where section = 'godown' and number = b) <> 'Batch ' || b || ' · Test park' then
    raise exception 'batch label wrong: %', (select label from public.default_list_batches where section = 'godown' and number = b);
  end if;
  if exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id in (p1, p2)) then
    raise exception 'parked products still on the active list';
  end if;
  if (select price_override from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p1 and batch = b) is distinct from (select mrp - 1 from public.products where id = p1)
     or (select listed from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p2 and batch = b) then
    raise exception 'parking should keep the price and the offered setting';
  end if;
  if (select count(*) from public.default_list_changes where id > v_changes and section = 'godown' and change = 'remove' and product_id in (p1, p2)) <> 2 then
    raise exception 'parking should be logged as list changes';
  end if;
  if exists (select 1 from public.inventory where store_id = v_store and product_id in (p1, p2) and (listed or waiting_for_stock)) then
    raise exception 'the following godown should stop offering parked products';
  end if;
  -- A "Batch <n>" the caller wrote is replaced by the real number; nothing to move makes no batch.
  b2 := public.default_list_park('godown', array[p3], 'Batch 99 · Import test');
  if (select label from public.default_list_batches where section = 'godown' and number = b2) <> 'Batch ' || b2 || ' · Import test' or b2 <> b + 1 then
    raise exception 'label not renumbered';
  end if;
  if (select batch from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p3) <> b2 then
    raise exception 'a product on neither list should be placed on the backup list';
  end if;
  if public.default_list_park('godown', array[p3], 'Again') is not null or (select max(number) from public.default_list_batches where section = 'godown') <> b2 then
    raise exception 'nothing to move should make no batch';
  end if;

  -- 4. Move back (admins): one product, then the rest of the batch; the godown offers them again.
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.default_list_unpark('godown', b, array[p1]) <> 1 then raise exception 'unpark one product'; end if;
  if (select price_override from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p1) is distinct from (select mrp - 1 from public.products where id = p1)
     or exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p1)
     or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p2 and batch = b) then
    raise exception 'moving one product back went wrong';
  end if;
  if not exists (select 1 from public.inventory where store_id = v_store and product_id = p1 and (listed or waiting_for_stock)) then
    raise exception 'the following godown should offer a product moved back';
  end if;
  if not exists (select 1 from public.default_list_changes where section = 'godown' and change = 'add' and product_id = p1 and changed_by = v_admin) then
    raise exception 'moving back should be logged under the admin';
  end if;
  n := public.default_list_unpark('godown', b);
  if n <> 1 or exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and batch = b) then
    raise exception 'unpark the whole batch: % moved, % left', n, (select count(*) from public.default_list_items where section = 'godown' and slot = 'backup' and batch = b);
  end if;
  if (select listed from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p2) then
    raise exception 'p2 should come back not offered, as it was';
  end if;
  begin
    perform public.default_list_unpark('godown', 9999);
    raise exception 'unparked a batch that does not exist';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- 5. No photo, no active list. Adding one puts it on the backup list in the day's "no photo"
  -- batch, and it cannot move back.
  v := public.admin_update_default_list('godown', 'active', array[p4, p1], 'add');
  if (v->>'no_photo')::int <> 1 or (v->>'changed')::int <> 0 or (v->>'skipped')::int <> 1 then raise exception 'add without a photo: %', v; end if;
  k := (v->>'no_photo_batch')::int;
  if (select label from public.default_list_batches where section = 'godown' and number = k) <> 'Batch ' || k || ' · no photo · ' || v_today then
    raise exception 'no-photo batch label wrong';
  end if;
  if exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p4)
     or (select batch from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p4) <> k then
    raise exception 'a product without a photo went onto the active list';
  end if;
  -- p3 is already on the backup list (its own batch): it stays there.
  v := public.admin_update_default_list('godown', 'active', array[p3], 'add');
  if (v->>'no_photo')::int <> 1 or (v->>'no_photo_batch')::int <> b2
     or (select batch from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p3) <> b2 then
    raise exception 'a product already on the backup list should stay in its batch: %', v;
  end if;
  if public.default_list_unpark('godown', k, array[p4]) <> 0 or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p4) then
    raise exception 'a product without a photo moved back';
  end if;
  -- With a photo it can.
  update public.products set images = array['https://example.com/p4.jpg'] where id = p4;
  if public.default_list_unpark('godown', k, array[p4]) <> 1 then raise exception 'a product with its photo now should move back'; end if;

  -- A photo removed: the product leaves the active list for the day's "no photo" batch.
  v_photo := (select images from public.products where id = p1);
  update public.products set images = '{}' where id = p1;
  if exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p1)
     or (select batch from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p1) <> k then
    raise exception 'removing the photo should park the product';
  end if;
  if exists (select 1 from public.inventory where store_id = v_store and product_id = p1 and (listed or waiting_for_stock)) then
    raise exception 'the following godown should stop offering a product whose photo was removed';
  end if;
  update public.products set images = v_photo where id = p1;
  perform public.default_list_unpark('godown', k, array[p1]);

  -- "Park products without a photo": one new batch per section; nothing left without a photo.
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claim.sub', '', true);
  update public.products set images = '{}' where id = p4;  -- p4 is on the active list (moved back above): trigger parks it
  insert into public.default_list_items (section, slot, product_id)  -- as before this rule: on an active list with no photo
  select 'godown', 'active', p.id from public.products p
   where p.owner_store_id is null and not core.has_photo(p.images)
     and not exists (select 1 from public.default_list_items d where d.section = 'godown' and d.product_id = p.id)
   order by p.id limit 3;
  n := (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
         where d.slot = 'active' and not core.has_photo(p.images));
  ng := (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
          where d.section = 'godown' and d.slot = 'active' and not core.has_photo(p.images));
  if ng < 3 then raise exception 'expected products without a photo on the active lists'; end if;
  m := (select max(number) from public.default_list_batches where section = 'godown');
  if public.default_list_park_without_photos() <> n then raise exception 'park without photos count'; end if;
  if exists (select 1 from public.default_list_items d join public.products p on p.id = d.product_id where d.slot = 'active' and not core.has_photo(p.images)) then
    raise exception 'products without a photo left on an active list';
  end if;
  if (select count(*) from public.default_list_batches where section = 'godown' and number > m) <> 1
     or (select label from public.default_list_batches where section = 'godown' and number = m + 1) <> 'Batch ' || (m + 1) || ' · no photo · ' || v_today
     or (select count(*) from public.default_list_items where section = 'godown' and slot = 'backup' and batch = m + 1) <> ng then
    raise exception 'park without photos: one new batch for the godowns with every product without a photo';
  end if;
  if public.default_list_park_without_photos('godown') <> 0 or (select max(number) from public.default_list_batches where section = 'godown') <> m + 1 then
    raise exception 'nothing to park should make no batch';
  end if;
  begin
    perform public.default_list_park_without_photos('nowhere');
    raise exception 'a wrong section was accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- 6. A copy onto an active list leaves out products without a photo (they go to the backup list).
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  n := public.admin_replace_default_list('retailer', 'active', 'list', null, 'godown', 'backup');
  if exists (select 1 from public.default_list_items d join public.products p on p.id = d.product_id where d.section = 'retailer' and d.slot = 'active' and not core.has_photo(p.images)) then
    raise exception 'a copy put products without a photo on an active list';
  end if;
  if n <> (select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
            where d.section = 'godown' and d.slot = 'backup' and core.has_photo(p.images))
     or n <> (select count(*) from public.default_list_items where section = 'retailer' and slot = 'active') then
    raise exception 'copy count wrong: %', n;
  end if;
  if not exists (select 1 from public.default_list_items where section = 'retailer' and slot = 'backup' and product_id = p3)
     or (select note from public.default_lists where section = 'retailer' and slot = 'active') not like '% without a photo left on the backup list' then
    raise exception 'products without a photo should go onto the B2B backup list, and the note say so';
  end if;

  -- 7. A copy onto a backup list is a new batch; "Restore from the backup list" restores one batch.
  n := (select count(*) from public.default_list_items where section = 'godown' and slot = 'active');
  perform public.admin_replace_default_list('godown', 'backup', 'list', null, 'godown', 'active');
  s := (select max(number) from public.default_list_batches where section = 'godown');
  if (select count(*) from public.default_list_items where section = 'godown' and slot = 'backup' and batch = s) <> n
     or (select label from public.default_list_batches where section = 'godown' and number = s) not like 'Batch % · Copied from the active list of 2-day%' then
    raise exception 'saving the active list should make a batch of it';
  end if;
  if (select count(*) from public.default_list_items where section = 'godown' and slot = 'backup' and batch = m + 1) <> ng then
    raise exception 'other batches should stay';
  end if;
  perform public.admin_update_default_list('godown', 'active', array[p1, p2], 'remove');
  select max(id) into v_changes from public.default_list_changes;
  if public.admin_restore_default_list_batch('godown', s) <> n then raise exception 'restore count'; end if;
  if (select count(*) from public.default_list_items where section = 'godown' and slot = 'active') <> n
     or (select count(*) from public.default_list_items where section = 'godown' and slot = 'backup' and batch = s) <> n
     or (select count(*) from public.default_list_changes where id > v_changes and change = 'add' and section = 'godown') <> 2 then
    raise exception 'restoring a batch should bring back exactly its products and keep the batch';
  end if;
  if not exists (select 1 from public.inventory where store_id = v_store and product_id = p1 and (listed or waiting_for_stock)) then
    raise exception 'the following godown should take the restore';
  end if;
  begin
    perform public.admin_restore_default_list_batch('godown', m + 1);
    raise exception 'restored a batch with no photos';
  exception when others then
    if sqlerrm <> 'NO_PHOTOS' then raise; end if;
  end;
  begin
    perform public.admin_replace_default_list('godown', 'backup', 'empty');
    raise exception 'emptied a backup list';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- A backup row added without a batch goes into the newest batch.
  select p.id into x from public.products p
   where p.owner_store_id is null and not exists (select 1 from public.default_list_items d where d.section = 'dark_store' and d.product_id = p.id) order by p.id limit 1;
  insert into public.default_list_items (section, slot, product_id) values ('dark_store', 'backup', x);
  if (select batch from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = x)
     <> (select max(number) from public.default_list_batches where section = 'dark_store') then
    raise exception 'a backup row without a batch should go into the newest batch';
  end if;

  -- 8. "+ Add a new product" everywhere: no photo yet, so onto the backup lists; with its photo saved
  -- the Console moves it back onto the active list.
  select c.id into v_sub from public.categories c
   where c.owner_store_id is null and c.parent_id is not null and not exists (select 1 from public.categories k2 where k2.parent_id = c.id) order by c.id limit 1;
  p5 := public.admin_add_product(v_gd01, 'Batch Test Rice', '1 kg', v_sub, 9000, 8500, 0, 0, null, 'everywhere', null, array['godown', 'dark_store']);
  if exists (select 1 from public.default_list_items where product_id = p5 and slot = 'active')
     or (select count(*) from public.default_list_items d join public.default_list_batches bb on bb.section = d.section and bb.number = d.batch
          where d.product_id = p5 and d.slot = 'backup' and bb.label like '% · no photo · ' || v_today) <> 2 then
    raise exception 'a new product without a photo should wait on the backup lists';
  end if;
  update public.products set images = array['https://example.com/rice.jpg'] where id = p5;
  perform public.default_list_unpark(d.section, d.batch, array[p5]) from public.default_list_items d where d.product_id = p5 and d.slot = 'backup';
  if (select count(*) from public.default_list_items where product_id = p5 and slot = 'active') <> 2
     or not exists (select 1 from public.inventory where store_id = v_store and product_id = p5 and waiting_for_stock) then
    raise exception 'the new product should reach the active lists and the following godown';
  end if;

  -- 9. The Console's view.
  v := public.admin_default_list_batches('godown');
  if (v->0->>'number')::int <> s or (v->0->>'products')::int <> n or v->0->>'created_by' is null then raise exception 'batches view: %', v->0; end if;
  if (select (e->>'no_photo')::int from jsonb_array_elements(v) e where (e->>'number')::int = m + 1) <> ng then raise exception 'batches view no_photo'; end if;
  v := public.admin_default_lists();
  if (select (e->>'no_photo')::int from jsonb_array_elements(v) e where e->>'section' = 'godown' and e->>'slot' = 'active') <> 0
     or (select (e->>'batches')::int from jsonb_array_elements(v) e where e->>'section' = 'godown' and e->>'slot' = 'backup') < 3 then
    raise exception 'lists view: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_default_list_batches('godown');
    raise exception 'a customer read the batches';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_restore_default_list_batch('godown', s);
    raise exception 'a customer restored a batch';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  if has_function_privilege('anon', 'public.default_list_park(text, uuid[], text)', 'execute')
     or has_function_privilege('anon', 'public.default_list_unpark(text, integer, uuid[])', 'execute')
     or not has_function_privilege('service_role', 'public.default_list_park(text, uuid[], text)', 'execute')
     or not has_function_privilege('service_role', 'public.default_list_park_without_photos(text)', 'execute') then
    raise exception 'grants wrong';
  end if;
end $$;
rollback;
