-- Runs after the other tests (the 10-minute active list holds the loose list from hold-list.sql).
-- Following the default list (0069): new stores start from the list waiting for stock, first stock
-- in offers a product, list changes reach following stores at once, a store becomes customised by
-- departing from the list (not by stock or racks), review (take or keep) and follow again, the three
-- places "+ Add a new product" puts a product, and store staff refused. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_owner uuid := (select id from public.profiles where phone = '919999900081');
  v_rc01 uuid := (select id from public.stores where code = 'RC01');
  v_shop uuid := (select id from public.stores where code = 'RTT1');
  v_sub uuid;
  s1 uuid; s2 uuid; s3 uuid; g1 uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; off uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid;
  v jsonb;
  n integer;
  v_changes bigint;
begin
  if v_admin is null or v_staff is null or v_rc01 is null then raise exception 'test people missing (run after smoke.sql)'; end if;
  if (select count(*) from public.active_default_list('dark_store') where listed) < 10 then raise exception 'the 10-minute list should be filled (hold-list.sql)'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- (0103: no photo, no active list. The products without one leave the list first, as the owner's
  -- "Park products without a photo" does.)
  perform public.default_list_park_without_photos('dark_store');
  select product_id into a from public.active_default_list('dark_store') where listed order by product_id limit 1;
  select product_id into b from public.active_default_list('dark_store') where listed order by product_id limit 1 offset 1;
  select product_id into c from public.active_default_list('dark_store') where listed order by product_id limit 1 offset 2;
  select product_id into d from public.active_default_list('dark_store') where listed order by product_id limit 1 offset 3;
  select product_id into e from public.active_default_list('dark_store') where listed order by product_id limit 1 offset 4;
  select p.id into off from public.products p where p.owner_store_id is null and p.is_active
     and not exists (select 1 from public.default_list_items x where x.section = 'dark_store' and x.slot = 'active' and x.product_id = p.id)
     and core.has_photo(p.images)
   order by p.id limit 1;

  -- 1. New dark stores start from the list: every list product, none offered until stock comes in.
  insert into public.stores (name, code, address, kind, lat, lng, location)
  select 'Follow test ' || x, 'FLT0' || x, address, 'dark_store', lat, lng, location from public.stores, generate_series(1, 3) x where id = v_rc01;
  s1 := (select id from public.stores where code = 'FLT01');
  s2 := (select id from public.stores where code = 'FLT02');
  s3 := (select id from public.stores where code = 'FLT03');
  insert into public.stores (name, code, address, kind, lat, lng, location)
  select 'Follow test godown', 'FLTG1', address, 'godown', lat, lng, location from public.stores where id = v_rc01 returning id into g1;
  if (select count(*) from public.inventory where store_id = s1) <> (select count(*) from public.active_default_list('dark_store')) then
    raise exception 'a new dark store should hold every product on its list';
  end if;
  if exists (select 1 from public.inventory where store_id = s1 and listed)
     or (select count(*) from public.inventory where store_id = s1 and waiting_for_stock) <> (select count(*) from public.active_default_list('dark_store') where listed) then
    raise exception 'list products with no stock should wait for their first stock, not be offered';
  end if;
  if exists (select 1 from public.store_categories(s1)) then
    raise exception 'customers should see no category while every product waits for stock';
  end if;
  if not (public.location_following(s1)->>'follows')::boolean then raise exception 'a new dark store should follow its list'; end if;

  -- 2. First stock in offers it: intake, opening, transfer_in; a count does not.
  perform public.apply_stock_change(s1, a, 6, 'intake', null, 'Test delivery');
  perform public.apply_stock_change(s1, b, 3, 'transfer_in', null, 'Test transfer');
  perform public.apply_stock_change(s1, c, 2, 'count', null, 'Test count', null, true);
  if (select not listed or waiting_for_stock from public.inventory where store_id = s1 and product_id = a)
     or (select not listed from public.inventory where store_id = s1 and product_id = b) then
    raise exception 'first stock in should offer a waiting product';
  end if;
  if (select listed or not waiting_for_stock from public.inventory where store_id = s1 and product_id = c) then
    raise exception 'a stock count is not stock coming in';
  end if;
  if not exists (select 1 from public.store_categories(s1) sc join public.product_categories pc on pc.category_id = sc.id where pc.product_id = a) then
    raise exception 'the category of a product with stock in should show';
  end if;
  -- An admin entering stock for a waiting product on the inventory screen offers it.
  perform public.partner_set_listing(s1, d, 4, null, false);
  if (select not listed from public.inventory where store_id = s1 and product_id = d) then raise exception 'stock entered by an admin should offer a waiting product'; end if;
  -- Stock and racks never customise a store.
  perform public.partner_bulk_update(s1, array[a], 'stock', 9);
  perform public.set_item_bin(s1, a, 'A-1');
  if exists (select 1 from public.store_list_customised where store_id = s1) then raise exception 'stock or rack changes made the store customised'; end if;

  -- 3. List changes reach following stores at once.
  perform public.admin_update_default_list('dark_store', 'active', array[a], 'price', (select price - 100 from public.products where id = a));
  if (select count(*) from public.inventory where product_id = a and store_id in (s1, s2, s3) and price_override = (select price - 100 from public.products where id = a)) <> 3 then
    raise exception 'a list price should reach every following store';
  end if;
  perform public.admin_update_default_list('dark_store', 'active', array[a, e], 'stop');
  if (select listed or waiting_for_stock from public.inventory where store_id = s1 and product_id = a)
     or (select listed or waiting_for_stock from public.inventory where store_id = s2 and product_id = e) then
    raise exception 'stopping on the list should stop it at following stores';
  end if;
  if (select quantity from public.inventory where store_id = s1 and product_id = a) <> 9 then raise exception 'stock must stay'; end if;
  perform public.admin_update_default_list('dark_store', 'active', array[a, e], 'offer');
  if (select not listed from public.inventory where store_id = s1 and product_id = a)
     or (select listed or not waiting_for_stock from public.inventory where store_id = s2 and product_id = e) then
    raise exception 'offering again: offered where it has stock, waiting where it has none';
  end if;
  select coalesce(max(id), 0) into v_changes from public.default_list_changes;
  perform public.admin_update_default_list('dark_store', 'active', array[off], 'add');
  if (select count(*) from public.inventory where product_id = off and store_id in (s1, s2, s3) and waiting_for_stock and price_override is null) <> 3
     or exists (select 1 from public.inventory where product_id = off and store_id = g1) then
    raise exception 'a product added to the 10-minute list should reach following dark stores (waiting), not godowns';
  end if;
  perform public.admin_update_default_list('dark_store', 'active', array[off], 'remove');
  if exists (select 1 from public.inventory where product_id = off and store_id in (s1, s2, s3) and (listed or waiting_for_stock)) then
    raise exception 'a product taken off the list should stop at following stores';
  end if;
  if (select count(*) from public.default_list_changes where section = 'dark_store' and product_id = off and id > v_changes) <> 2 then raise exception 'list changes not logged'; end if;
  -- Copying a list onto itself (save to backup, restore) changes nothing, so nothing is logged.
  select max(id) into v_changes from public.default_list_changes;
  perform public.admin_replace_default_list('dark_store', 'backup', 'list', null, 'dark_store', 'active');
  -- (0103: the copy is a new batch on the backup list; restoring restores that one batch)
  perform public.admin_restore_default_list_batch('dark_store', (select max(number) from public.default_list_batches where section = 'dark_store'));
  if exists (select 1 from public.default_list_changes where id > v_changes) then raise exception 'a copy with no differences logged changes'; end if;

  -- 4. Becoming customised: a different store price (or offering / stopping) at the store.
  perform public.partner_set_listing(s2, b, 0, (select price - 200 from public.products where id = b), true);
  v := public.location_following(s2);
  if (v->>'follows')::boolean or v->>'reason' not like 'Set its own price for %' or (v->>'new_changes')::int <> 0 then
    raise exception 'a store price should customise the store: %', v;
  end if;
  perform public.partner_bulk_update(s3, array[c], 'stop');
  if (public.location_following(s3)->>'reason') not like 'Stopped offering %' then raise exception 'stopping an item should customise the store'; end if;
  perform public.partner_fill_default_list(s1);
  if not (public.location_following(s1)->>'follows')::boolean then raise exception 'adding what is missing from the list is not a departure'; end if;

  -- A customised store keeps its list; the changes wait for review.
  perform public.admin_update_default_list('dark_store', 'active', array[d], 'price', (select price - 100 from public.products where id = d));
  perform public.admin_update_default_list('dark_store', 'active', array[e], 'stop');
  if (select price_override from public.inventory where store_id = s2 and product_id = d) is not null
     or (select not waiting_for_stock from public.inventory where store_id = s2 and product_id = e) then
    raise exception 'a customised store should not take list changes by itself';
  end if;
  if (select price_override from public.inventory where store_id = s1 and product_id = d) is null then raise exception 'the following store should take it'; end if;
  v := public.location_following(s2);
  if (v->>'new_changes')::int <> 2 or jsonb_array_length(public.location_list_changes(s2)) <> 2 then raise exception 'two new changes expected: %', v; end if;
  v := public.admin_decide_list_change(s2, d, true);
  if (select price_override from public.inventory where store_id = s2 and product_id = d) <> (select price - 100 from public.products where id = d) then raise exception 'taking a change should apply it'; end if;
  v := public.admin_decide_list_change(s2, e, false);
  if (v->>'left')::int <> 0 or (select not waiting_for_stock from public.inventory where store_id = s2 and product_id = e) then raise exception 'keeping ours should leave the store as it is: %', v; end if;
  if (public.location_following(s2)->>'follows')::boolean then raise exception 'taking one change does not make the store follow'; end if;
  begin
    perform public.admin_decide_list_change(s2, e, true);
    raise exception 'decided a change that is no longer waiting';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  perform public.admin_update_default_list('dark_store', 'active', array[e], 'offer');
  if (public.location_following(s2)->>'new_changes')::int <> 0 then
    raise exception 'offering again matches what the store kept: nothing to review';
  end if;
  perform public.admin_update_default_list('dark_store', 'active', array[e], 'price', (select price - 100 from public.products where id = e));
  if (public.location_following(s2)->>'new_changes')::int <> 1 then raise exception 'a later change should wait for review again'; end if;

  -- Follow the default list again (fit): the store matches the list and takes changes again.
  v := public.partner_apply_default_list(s2, 'fit');
  v := public.location_following(s2);
  if not (v->>'follows')::boolean or public.store_list_differences(s2) <> 0 then raise exception 'follow again failed: %', v; end if;
  if (select price_override from public.inventory where store_id = s2 and product_id = b) is not null then raise exception 'fit should give back the list price'; end if;
  if (select listed or not waiting_for_stock from public.inventory where store_id = s2 and product_id = e) then
    raise exception 'after fit, a list product with no stock should wait for it';
  end if;
  perform public.admin_update_default_list('dark_store', 'active', array[e], 'price', null);
  if (select price_override from public.inventory where store_id = s2 and product_id = e) is not null then raise exception 'a store following again should take list changes'; end if;
  -- Replace: RATION products not on the list leave the store.
  perform public.partner_set_listing(s3, off, 0, null, true);
  v := public.partner_apply_default_list(s3, 'replace');
  if exists (select 1 from public.inventory where store_id = s3 and product_id = off) or not (public.location_following(s3)->>'follows')::boolean then
    raise exception 'replace should remove what is not on the list and follow again: %', v;
  end if;

  -- 5. "+ Add a new product": this store only, selected stores, everywhere.
  select c.id into v_sub from public.categories c where c.owner_store_id is null and c.parent_id is not null
     and not exists (select 1 from public.categories x where x.parent_id = c.id) order by c.id limit 1;
  p1 := public.admin_add_product(s1, 'Follow Test Everywhere', '1 kg', v_sub, 10000, 9000, 0, 5, null, 'everywhere');
  -- (0103: no photo, no active list. As the Console does: the photo is saved, then it moves back.)
  update public.products set images = array['https://example.com/follow-test.jpg'] where id = p1;
  perform public.default_list_unpark(d.section, d.batch, array[p1]) from public.default_list_items d where d.product_id = p1 and d.slot = 'backup';
  if not exists (select 1 from public.default_list_items where section = 'dark_store' and slot = 'active' and product_id = p1 and listed)
     or exists (select 1 from public.default_list_items where section = 'godown' and product_id = p1) then
    raise exception 'everywhere should put it on this store''s section list only (by default)';
  end if;
  if (select not listed or quantity <> 5 from public.inventory where store_id = s1 and product_id = p1)
     or (select not waiting_for_stock from public.inventory where store_id = s2 and product_id = p1)
     or exists (select 1 from public.inventory where store_id = g1 and product_id = p1) then
    raise exception 'everywhere: offered here with its opening stock, waiting at other following stores';
  end if;
  if not (public.location_following(s1)->>'follows')::boolean then raise exception 'everywhere should not customise this store'; end if;
  p2 := public.admin_add_product(s1, 'Follow Test Both Lists', '1 kg', v_sub, 10000, 9000, 0, 0, null, 'everywhere', null, array['dark_store', 'godown']);
  update public.products set images = array['https://example.com/follow-test-2.jpg'] where id = p2;
  perform public.default_list_unpark(d.section, d.batch, array[p2]) from public.default_list_items d where d.product_id = p2 and d.slot = 'backup';
  if (select not waiting_for_stock from public.inventory where store_id = g1 and product_id = p2) then raise exception 'everywhere on both lists should reach following godowns'; end if;
  begin
    perform public.admin_add_product(s1, 'Follow Test Shops', '1 kg', v_sub, 10000, 9000, 0, 0, null, 'everywhere', null, array['retailer']);
    raise exception 'everywhere took the B2B list';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  p3 := public.admin_add_product(s1, 'Follow Test Selected', '1 kg', v_sub, 10000, 9000, 0, 0, null, 'stores', array[s3, g1]);
  if (select count(*) from public.inventory where product_id = p3 and waiting_for_stock) <> 3
     or exists (select 1 from public.inventory where product_id = p3 and store_id = s2)
     or exists (select 1 from public.default_list_items where product_id = p3) then
    raise exception 'selected stores: here and the ticked stores only, waiting, on no list';
  end if;
  if (public.location_following(s3)->>'follows')::boolean or (public.location_following(s1)->>'follows')::boolean then
    raise exception 'a product off the list should customise the stores it went to';
  end if;
  begin
    perform public.admin_add_product(s1, 'Follow Test Shop', '1 kg', v_sub, 10000, 9000, 0, 0, null, 'stores', array[v_shop]);
    raise exception 'selected stores took a B2B shop';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  p4 := public.admin_add_product(s2, 'Follow Test This Store', '1 kg', v_sub, 10000, 9000);
  if (select count(*) from public.inventory where product_id = p4) <> 1 or (public.location_following(s2)->>'follows')::boolean then
    raise exception 'this store only: one store, customised';
  end if;
  if exists (select 1 from public.store_categories(s2) sc join public.product_categories pc on pc.category_id = sc.id where pc.product_id = p4 and sc.id = v_sub
             and not exists (select 1 from public.inventory i join public.product_categories x on x.product_id = i.product_id where i.store_id = s2 and i.listed and x.category_id = v_sub)) then
    raise exception 'a new product with no stock should not open its category';
  end if;
  -- Products made elsewhere (catalogue page, CSV import) go nowhere by themselves.
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_sub, 'Follow Test Catalogue', 'follow-test-catalogue', '1 kg', 1000, 900) returning id into p4;
  if exists (select 1 from public.inventory where product_id = p4) then raise exception 'a catalogue product went into a location by itself'; end if;

  -- 6. Store staff cannot change a dark store's list or prices; they keep racks. Shops keep theirs.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin perform public.partner_set_listing(v_rc01, a, 1, null, true); raise exception 'staff set a listing';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.partner_bulk_update(v_rc01, array[a], 'stop'); raise exception 'staff stopped an item';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.partner_bulk_update(v_rc01, array[a], 'price_ration'); raise exception 'staff changed a price';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.partner_import_listing(v_rc01, jsonb_build_array(jsonb_build_object('line', 2, 'product_id', a, 'offered', false))); raise exception 'staff imported a listing';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.partner_fill_catalogue(v_rc01); raise exception 'staff added the catalogue';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.partner_apply_default_list(v_rc01, 'fit'); raise exception 'staff applied the list';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.admin_add_product(v_rc01, 'Staff Item', '1 kg', v_sub, 1000, 900); raise exception 'staff added a product';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.admin_decide_list_change(v_rc01, a, true); raise exception 'staff took a list change';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.location_following(v_rc01); raise exception 'staff read the following state';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  begin perform public.staff_set_stock(v_rc01, a, 1, 100); raise exception 'staff set a price with the stock';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform public.set_item_bin(v_rc01, a, 'B-2');
  if (select bin from public.inventory where store_id = v_rc01 and product_id = a) is distinct from 'B-2' then raise exception 'staff should still set racks'; end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v := public.partner_bulk_update(v_shop, array[a], 'stop');
  if (v->>'changed')::int <> 1 or exists (select 1 from public.store_list_customised where store_id = v_shop)
     or public.location_following(v_shop)->'follows' <> 'null'::jsonb then
    raise exception 'a shop owner keeps full control and shops never follow: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'default-list-following: ok';
end $$;
rollback;
