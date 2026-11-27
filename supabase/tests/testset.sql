-- Runs after the other tests. What the automatic tests and the test system's stock rely on (testset
-- build, 26 Nov 2026: a product without a photo is never shown to customers, so the products the
-- browser tests and the app journeys name must have one, and the test stores are stocked only with
-- the new list's items that do):
-- 1. Toor Dal, Toned Milk and Brown Bread (supabase/catalog/pinned.json), the products tests/e2e and
--    tests/apps order, are in the catalogue with a photo, at their fixed prices, orderable, and
--    customers find them at the seeded dark store the browser tests deliver from.
-- 2. The path the test system's stock-up takes (ration-test stockup.mjs): a dark store and a godown
--    made as the Console makes them (they follow the default lists) get stock of a list item with a
--    photo through Stock in (staff_record_stock) as an admin: an intake with its Influx ID, cost,
--    batch and expiry under that admin, a chilled item recorded as arrived cold, and customers then
--    find it in stock. An item off the location's active list gets no shelf however much arrives
--    (which is why stock-up stocks only the active list), and nobody but an admin enters stock.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  r record;
  p public.products%rowtype;
  v_rc01 uuid := (select id from public.stores where code = 'RC01');
  v_admin uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_dark uuid;
  v_godown uuid;
  v_item uuid;
  v_cold uuid;
  v_off uuid;
  v_two uuid;
  v_n integer;
begin
  if v_rc01 is null then
    raise exception 'the seeded dark store RC01 is missing (run after the seeds)';
  end if;

  -- 1. The products the automatic tests name.
  -- (the price the checkout sums in the browser tests; other test files move MRPs about)
  for r in select * from (values ('toor-dal', 'Toor Dal', 16500::bigint), ('toned-milk', 'Toned Milk', 2700), ('brown-bread', 'Brown Bread', 4500)) v(slug, name, price) loop
    select * into p from public.products where slug = r.slug;
    if not found then
      raise exception 'the tests'' product % is missing from the catalogue', r.slug;
    end if;
    if not core.has_photo(p.images) then
      raise exception '% has no photo: a product without one is never shown, and the browser tests order it', r.name;
    end if;
    if p.name <> r.name or p.price <> r.price or not p.is_active or not p.orderable or p.owner_store_id is not null then
      raise exception '% is not as pinned.json fixes it (name %, price %, active %, orderable %)', r.slug, p.name, p.price, p.is_active, p.orderable;
    end if;
    if not exists (select 1 from public.search_products(v_rc01, r.name, 30) s where s.id = p.id) then
      raise exception 'customers do not find % at RC01', r.name;
    end if;
  end loop;

  -- 2. The test system's stock-up path. Two people: an admin (the owner enters the stock) and a customer.
  insert into auth.users (id, phone) values (v_admin, '919800077001'), (v_customer, '919800077002');
  insert into public.profiles (id, phone, full_name, role) values (v_admin, '919800077001', 'Stock admin', 'admin'), (v_customer, '919800077002', 'A customer', 'customer')
  on conflict (id) do update set role = excluded.role;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Test set dark store', 'TSD1', 'Kondapur', 17.4600, 78.3600, 3000)
  returning id into v_dark;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes) values ('Test set godown', 'TSG1', 'Shamshabad', 17.2500, 78.4300, 40000, 'godown', 2880)
  returning id into v_godown;
  if not public.store_follows_list(v_dark) or not public.store_follows_list(v_godown) then
    raise exception 'a new dark store and godown follow the default lists';
  end if;
  -- Items on the 10-minute active list with a photo (one kept chilled), one with a photo only on the
  -- backup list, one on the 2-day list.
  select p2.id into v_item from public.products p2 join public.default_list_items i on i.product_id = p2.id and i.section = 'dark_store' and i.slot = 'active' and i.listed
   where core.has_photo(p2.images) and p2.group_id is null and p2.cold_chain is null and p2.is_active and p2.orderable order by p2.slug limit 1;
  select p2.id into v_cold from public.products p2 join public.default_list_items i on i.product_id = p2.id and i.section = 'dark_store' and i.slot = 'active' and i.listed
   where core.has_photo(p2.images) and p2.group_id is null and p2.is_active and p2.orderable and p2.id <> v_item order by p2.slug limit 1;
  select p2.id into v_off from public.products p2
   where core.has_photo(p2.images) and p2.group_id is null and p2.is_active and p2.orderable and p2.owner_store_id is null
     and not exists (select 1 from public.default_list_items i where i.product_id = p2.id and i.section = 'dark_store' and i.slot = 'active') order by p2.slug limit 1;
  select p2.id into v_two from public.products p2 join public.default_list_items i on i.product_id = p2.id and i.section = 'godown' and i.slot = 'active' and i.listed
   where core.has_photo(p2.images) and p2.group_id is null and p2.cold_chain is null and p2.is_active and p2.orderable order by p2.slug limit 1;
  if v_item is null or v_cold is null or v_off is null or v_two is null then
    raise exception 'no list items with a photo to stock (run after the seeds)';
  end if;
  update public.products set cold_chain = 'chilled' where id = v_cold;

  -- Nobody but an admin enters stock at a RATION location.
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin
    perform public.staff_record_stock(v_dark, v_item, 'intake', 5, null, null, 1000, false, null, null, null);
    raise exception 'a customer entered stock';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- Stock in as the admin, as stock-up sends it.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_dark, v_item, 'intake', 14, 'Stock for testing: the new list', 'TEST-STOCK-20261127', 9000, false, 'AT2611123', current_date + 200, null);
  perform public.staff_record_stock(v_dark, v_cold, 'intake', 6, 'Stock for testing: the new list', 'TEST-STOCK-20261127', 2500, false, 'DA2611456', current_date + 5, true);
  perform public.staff_record_stock(v_dark, v_off, 'intake', 9, 'Stock for testing: the new list', 'TEST-STOCK-20261127', 4000, false, 'XX2611789', current_date + 300, null);
  perform public.staff_record_stock(v_godown, v_two, 'intake', 72, 'Stock for testing: the new list', 'TEST-STOCK-20261127', 9000, false, 'GD2611100', current_date + 300, null);

  select count(*) into v_n from public.stock_movements m
   where m.store_id in (v_dark, v_godown) and m.kind = 'intake' and m.actor_id = v_admin and m.reference = 'TEST-STOCK-20261127'
     and m.influx_id is not null and m.unit_cost is not null;
  if v_n <> 4 then
    raise exception 'every arrival is an intake line under the admin with its Influx ID and cost (% of 4)', v_n;
  end if;
  if exists (select 1 from public.stock_batches b where b.store_id in (v_dark, v_godown) and (b.batch_code is null or b.expiry_date is null)) then
    raise exception 'every batch keeps its code and expiry';
  end if;
  if not exists (select 1 from public.cold_intake_checks c where c.store_id = v_dark and c.product_id = v_cold and c.arrived_cold and c.checked_by = v_admin) then
    raise exception 'a chilled item is recorded as arrived cold, checked by the admin';
  end if;
  if (select quantity from public.inventory where store_id = v_dark and product_id = v_cold) <> 6 then
    raise exception 'the chilled item that arrived cold is in stock';
  end if;

  -- Customers find it in stock; an item off the active list stays off the shelf.
  if coalesce((select s.available from public.search_products(v_dark, (select name from public.products where id = v_item), 30) s where s.id = v_item), 0) <> 14 then
    raise exception 'customers do not find the stocked item in stock at the new dark store';
  end if;
  if not exists (select 1 from public.inventory where store_id = v_dark and product_id = v_item and listed and not waiting_for_stock and quantity = 14) then
    raise exception 'the stocked list item is offered at the new dark store';
  end if;
  if exists (select 1 from public.inventory where store_id = v_dark and product_id = v_off and listed) then
    raise exception 'an item off the active list must not be offered, whatever stock arrives';
  end if;
  if not exists (select 1 from public.inventory where store_id = v_godown and product_id = v_two and listed and quantity = 72) then
    raise exception 'the 2-day list item is offered at the new godown';
  end if;
end $$;
rollback;
