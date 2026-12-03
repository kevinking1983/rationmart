-- Runs after the other tests (0072). Sizes under one product and loose stock from a basin: reading
-- pack sizes, kinds of loose items, making a loose group (stock and batches moved into the basin),
-- what each size can sell with the leeway (per group and per store), holds in base units for
-- orders, a second hold that would eat into the leeway, short picks, delivery (sale lines on the
-- basin naming the size), cancellation, missing items, intake through a size and counting refused,
-- adding, removing and filling sizes, proposing branded groups (OK, Split, not proposed again),
-- the product details, and that products without a group behave as before. Everything here is
-- rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');

-- 1. Pack sizes and kinds
do $$
declare
  r record;
begin
  for r in select * from (values ('500 g', 500, 'g'), ('1.5 kg', 1500, 'g'), ('1 L', 1000, 'ml'), ('250ml', 250, 'ml'), ('6 pcs', 6, 'piece'),
                                 ('1 dozen', 12, 'piece'), ('Pack of 3', 3, 'piece'), ('4 x 200 ml', 800, 'ml'), ('1 bunch', 1, 'bunch'),
                                 ('2 KG', 2000, 'g')) v(label, amount, unit) loop
    if (public.size_parse(r.label)).amount is distinct from r.amount or (public.size_parse(r.label)).unit is distinct from r.unit then
      raise exception 'size_parse(%) = %, expected % %', r.label, public.size_parse(r.label), r.amount, r.unit;
    end if;
  end loop;
  if (public.size_parse('Family pack')).amount is not null then raise exception 'a label without a quantity should not parse'; end if;
  if public.size_label(1500, 'g') <> '1.5 kg' or public.size_label(250, 'g') <> '250 g' or public.size_label(1000, 'ml') <> '1 L' or public.size_label(12, 'piece') <> '12 pcs' then
    raise exception 'size_label wrong: % % % %', public.size_label(1500, 'g'), public.size_label(250, 'g'), public.size_label(1000, 'ml'), public.size_label(12, 'piece');
  end if;
  if public.loose_kind_for('Toor Dal (Loose)', 'atta-rice-dal-dal', 'g', 1000) <> 'dals'
     or public.loose_kind_for('Onion', 'vegetables-fruits-fresh-vegetables', 'g', 1000) <> 'onion_potato_tomato'
     or public.loose_kind_for('Coriander', 'vegetables-fruits-coriander-others', 'bunch', 1) <> 'herbs'
     or public.loose_kind_for('Sharbati Atta (Loose)', 'atta-rice-dal-atta', 'g', 1000) <> 'flours'
     or public.loose_kind_for('Aloo Bhujia (Loose)', 'chips-namkeen-bhujia-mixtures', 'g', 250) <> 'snacks'
     or public.loose_kind_for('Organic Banana', 'vegetables-fruits-fresh-fruits', 'piece', 6) <> 'fruits_dozen'
     or public.loose_kind_for('Frozen Green Peas (Unbranded)', 'vegetables-fruits-frozen-veg', 'g', 500) is not null
     or public.loose_kind_for('Coca-Cola Soft Drink', 'drinks-juices-soft-drinks', 'ml', 750) is not null then
    raise exception 'loose_kind_for classified something wrongly';
  end if;
  raise notice 'pack sizes and kinds OK';
end $$;

-- 2. A loose group, the basin, the leeway, orders in base units
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid := (select s.id from public.addresses a, public.find_serving_store(a.lat, a.lng) s where a.id = (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1));
  v_cat uuid := (select category_id from public.products where slug = 'toor-dal');
  v_half uuid;
  v_kg uuid;
  v_quarter uuid;
  v_group uuid;
  v_basin uuid;
  v_o uuid;
  v_o2 uuid;
  v_line uuid;
  v_n integer;
  v_res jsonb;
  v_id uuid;
  v_t uuid;
  v_ap uuid;
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
begin
  if v_admin is null or v_user is null or v_addr is null or v_store is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Test Moong Dal (Loose)', 'test-moong-dal-loose-500g', '500 g', 6500, 6000) returning id into v_half;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Test Moong Dal (Loose)', 'test-moong-dal-loose-1kg', '1 kg', 12000, 11000) returning id into v_kg;
  update public.inventory set listed = true where store_id = v_store and product_id in (v_half, v_kg);
  perform public.staff_record_stock(v_store, v_half, 'intake', 4, 'sizes test', 'BILL-S1', 5000);
  perform public.staff_record_stock(v_store, v_kg, 'intake', 3, 'sizes test', 'BILL-S2', 9000, false, 'LOT-MOONG', current_date + 60);

  -- Making the group moves the stock into the basin: 4 x 500 g + 3 x 1 kg = 5 kg
  v_group := public.admin_size_make_loose('Test Moong Dal', array[v_half, v_kg], 'dals');
  select basin_product_id into v_basin from public.product_groups where id = v_group;
  if (select status || '/' || kind || '/' || base_unit || '/' || loose_kind from public.product_groups where id = v_group) <> 'ok/loose/g/dals'
     or (select default_product_id from public.product_groups where id = v_group) <> v_kg then
    raise exception 'loose group wrong: %', (select to_jsonb(g) from public.product_groups g where id = v_group);
  end if;
  if (select is_active or orderable or not is_basin from public.products where id = v_basin) then raise exception 'the basin must be hidden and not orderable'; end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_basin) <> 5000 then
    raise exception 'basin should hold 5000 g, holds %', (select quantity from public.inventory where store_id = v_store and product_id = v_basin);
  end if;
  if (select listed from public.inventory where store_id = v_store and product_id = v_basin) then raise exception 'a basin is never offered'; end if;
  if (select count(*) from public.stock_movements where store_id = v_store and product_id in (v_half, v_kg) and kind = 'transfer_out') <> 2
     or (select sum(quantity) from public.stock_movements where store_id = v_store and product_id = v_basin and kind = 'transfer_in') <> 5000 then
    raise exception 'moving into the basin should write transfer lines';
  end if;
  if not exists (select 1 from public.stock_batches where store_id = v_store and product_id = v_basin and batch_code = 'LOT-MOONG' and expiry_date = current_date + 60 and quantity_left = 3000) then
    raise exception 'the 1 kg batch should keep its code and expiry in the basin';
  end if;
  if (select last_unit_cost from public.inventory_costs where store_id = v_store and product_id = v_basin) not in (9, 10) then
    raise exception 'the basin should know its cost per gram';
  end if;
  -- No leeway yet: 500 g sells 10, 1 kg sells 5
  if (select public.available(i) from public.inventory i where i.store_id = v_store and i.product_id = v_half) <> 10
     or (select public.available(i) from public.inventory i where i.store_id = v_store and i.product_id = v_kg) <> 5 then
    raise exception 'sizes from the basin wrong: % / %', (select public.available(i) from public.inventory i where i.store_id = v_store and i.product_id = v_half),
      (select public.available(i) from public.inventory i where i.store_id = v_store and i.product_id = v_kg);
  end if;

  -- The leeway: the group's, then a store's own
  perform public.admin_set_leeway(v_group, null, 250);
  if (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_half) <> 9
     or (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_kg) <> 4 then
    raise exception 'leeway 250 g: 500 g should sell 9 and 1 kg 4';
  end if;
  perform public.admin_set_leeway(v_group, v_store, 1200);
  if (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_kg) <> 3
     or (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_half) <> 7 then
    raise exception 'store leeway 1200 g: 1 kg should sell 3, 500 g 7';
  end if;
  perform public.admin_set_leeway(v_group, v_store, null);
  if (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_kg) <> 4 then raise exception 'removing the store leeway should go back to the group''s'; end if;
  begin
    perform public.admin_set_leeway(v_group, null, -1);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- An order: 2 x 1 kg and 3 x 500 g hold 3500 g of the basin
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_kg, 'quantity', 2), jsonb_build_object('product_id', v_half, 'quantity', 3)), 'cod')->>'order_id')::uuid;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_basin) <> 3500 then
    raise exception 'the basin should hold 3500 g for the order, holds %', (select reserved from public.inventory where store_id = v_store and product_id = v_basin);
  end if;
  -- 5000 - 3500 - 250 = 1250 g left: 1 kg sells 1, 500 g sells 2; each size keeps its own holds
  if (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_kg) <> '3/2'
     or (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_half) <> '5/3' then
    raise exception 'size rows after the order: 1 kg %, 500 g %', (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_kg),
      (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_half);
  end if;
  if (select basin_amount || ' ' || basin_unit from public.order_items where order_id = v_o and product_id = v_kg) <> '1000 g' then
    raise exception 'the loose line should remember what to weigh';
  end if;
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_kg, 'quantity', 2)), 'cod');
    raise exception 'expected OUT_OF_STOCK';
  exception when others then
    if sqlerrm not like 'OUT_OF_STOCK:%' then raise; end if;
  end;
  -- A hold that would eat into the leeway (another order's check read an older count) is refused.
  begin
    update public.inventory set reserved = reserved + 3 where store_id = v_store and product_id = v_half;
    raise exception 'expected OUT_OF_STOCK';
  exception when others then
    if sqlerrm not like 'OUT_OF_STOCK:%' then raise; end if;
  end;

  -- The packer weighs from the basin, its batches first
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.packer_pick_list(v_o);
  if not exists (select 1 from jsonb_array_elements(v_res->'lines') l where l->>'product_id' = v_kg::text and l->>'weigh' = 'Weigh 1 kg from the basin'
                   and l->'batches'->0->>'batch_code' = 'LOT-MOONG') then
    raise exception 'pick list should say what to weigh and name the basin''s batch: %', v_res->'lines';
  end if;

  -- Short pick: only 1 of the 3 x 500 g; 1000 g of the hold goes back
  v_line := (select id from public.order_items where order_id = v_o and product_id = v_half);
  perform public.staff_short_pick(v_line, 1);
  if (select reserved from public.inventory where store_id = v_store and product_id = v_basin) <> 2500
     or (select reserved from public.inventory where store_id = v_store and product_id = v_half) <> 1 then
    raise exception 'short pick should release 1000 g of the basin';
  end if;

  -- Delivered: 2 kg and 500 g leave the basin on sale lines that name the sizes
  perform public.advance_order(v_o, 'delivered', v_admin);
  if (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_basin) <> '2500/0' then
    raise exception 'basin after delivery: %', (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_basin);
  end if;
  if (select string_agg(size_product_id::text || ':' || quantity || ':' || size_quantity, ',' order by quantity) from public.stock_movements
       where store_id = v_store and kind = 'sale' and reference = (select order_number from public.orders where id = v_o))
     <> v_kg || ':-2000:-2,' || v_half || ':-500:-1' then
    raise exception 'sale lines on the basin wrong';
  end if;
  if exists (select 1 from public.stock_movements where product_id in (v_kg, v_half) and kind = 'sale') then
    raise exception 'a loose size must not have stock lines of its own';
  end if;
  if (select string_agg(product_id || ':' || quantity, ',' order by quantity) from public.order_stock_out(v_o)) <> v_half || ':1,' || v_kg || ':2' then
    raise exception 'order_stock_out should answer per order line: %', (select jsonb_agg(x) from public.order_stock_out(v_o) x);
  end if;
  -- (2500 - 250) / 1000: the 1 kg sells 2
  if (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_kg) <> 2 then raise exception '1 kg should sell 2 after delivery'; end if;

  -- Missing from the delivered order: back into the basin, into the batch the sale took it from
  v_id := public.ticket_stock_line(gen_random_uuid(), v_store, v_kg, 1, 'missing_return', (select order_number from public.orders where id = v_o), 'sizes test');
  if (select product_id || ':' || quantity || ':' || size_product_id from public.stock_movements where id = v_id) <> v_basin || ':1000:' || v_kg then
    raise exception 'the missing item line should be the basin''s, naming the size';
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_basin) <> 3500 then raise exception 'missing item should come back to the basin'; end if;
  if not exists (select 1 from public.batch_allocations a join public.stock_batches b on b.id = a.batch_id where a.movement_id = v_id and b.batch_code = 'LOT-MOONG') then
    raise exception 'missing item should go back to the batch the sale took';
  end if;

  -- Cancelled: the hold goes back
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_kg, 'quantity', 1), jsonb_build_object('product_id', v_half, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_basin) <> 2000 then raise exception 'second order should hold 2000 g'; end if;
  perform public.cancel_order(v_o2, v_admin, 'sizes test', false);
  if (select reserved from public.inventory where store_id = v_store and product_id = v_basin) <> 0
     or (select reserved from public.inventory where store_id = v_store and product_id in (v_kg, v_half) and reserved <> 0 limit 1) is not null then
    raise exception 'cancelling should release the basin and the sizes';
  end if;

  -- A failed delivery, goods lost on the way: the held 1 kg leaves the basin on a delivery_lost line
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_kg, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'picked_up', v_admin, null);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-SZ-FD', v_user, v_o2, 'other', now() + interval '1 hour') returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ap := (public.support_request_failed_delivery(v_t, 'problem_on_the_way', 'lost', 'Bag lost')->>'approval_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  if (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_basin) <> '2500/0'
     or (select count(*) from public.stock_movements where store_id = v_store and product_id = v_basin and kind = 'delivery_lost'
           and quantity = -1000 and size_product_id = v_kg and size_quantity = -1 and ticket_id = v_t) <> 1
     or jsonb_array_length((select details->'movement_ids' from public.support_approvals where id = v_ap)) <> 1 then
    raise exception 'lost loose goods should leave the basin: basin %', (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_basin);
  end if;

  -- Intake through a size goes to the basin at the cost per gram; counting a size is refused
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_n := public.staff_record_stock(v_store, v_kg, 'intake', 2, 'sizes test', 'BILL-S3', 9000);
  if v_n <> 4 or (select quantity from public.inventory where store_id = v_store and product_id = v_basin) <> 4500 then
    raise exception 'intake of 2 x 1 kg should add 2000 g (answer %)', v_n;
  end if;
  if (select unit_cost || '/' || size_quantity from public.stock_movements where store_id = v_store and product_id = v_basin and reference = 'BILL-S3') <> '9/2' then
    raise exception 'intake through a size: cost per gram and the size on the line';
  end if;
  begin
    perform public.staff_count_stock(v_store, v_kg, 7);
    raise exception 'expected COUNT_THE_BASIN';
  exception when others then
    if sqlerrm <> 'COUNT_THE_BASIN' then raise; end if;
  end;
  perform public.staff_count_stock(v_store, v_basin, 5400, 'Counted the basin');
  if (select quantity from public.inventory where store_id = v_store and product_id = v_basin) <> 5400
     or (select quantity from public.inventory where store_id = v_store and product_id = v_kg) <> 5 then
    raise exception 'counting the basin should refresh the sizes';
  end if;

  -- A new order line costs the basin's cost per gram times its size
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_kg, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  if (select c.unit_cost from public.order_item_costs c join public.order_items i on i.id = c.order_item_id where i.order_id = v_o2) <> 9000 then
    raise exception 'loose line cost should be 9 x 1000';
  end if;
  perform public.cancel_order(v_o2, v_admin, 'sizes test', false);

  -- Sizes: add 250 g (priced from 1 kg per gram), refuse a second 250 g or a size in litres,
  -- remove it, fill the starting sizes for dals (2 kg and 5 kg; the leeway set stays)
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_quarter := public.admin_size_add(v_group, '250 g');
  if (select price || '/' || mrp || '/' || unit_label || '/' || is_active from public.products where id = v_quarter) <> '2800/3000/250 g/true' then
    raise exception 'new size priced wrong: %', (select price || '/' || mrp || '/' || unit_label from public.products where id = v_quarter);
  end if;
  if (select listed from public.inventory where store_id = v_store and product_id = v_quarter) is distinct from true
     or (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_quarter) <> (5400 - 250) / 250 then
    raise exception 'the new size should be offered where the default size is, selling from the basin';
  end if;
  begin
    perform public.admin_size_add(v_group, '250 g');
    raise exception 'expected SIZE_EXISTS';
  exception when others then
    if sqlerrm <> 'SIZE_EXISTS' then raise; end if;
  end;
  begin
    perform public.admin_size_add(v_group, '1 L');
    raise exception 'expected SIZE_UNIT_MISMATCH';
  exception when others then
    if sqlerrm not like 'SIZE_UNIT_MISMATCH:%' then raise; end if;
  end;
  perform public.admin_size_remove(v_quarter);
  if (select is_active from public.products where id = v_quarter) or (select listed from public.inventory where store_id = v_store and product_id = v_quarter) then
    raise exception 'a removed size should be off sale';
  end if;
  v_res := public.admin_sizes_fill_starting(v_group);
  if (v_res->>'sizes_added')::int <> 2 or (v_res->>'leeways_set')::int <> 0
     or (select array_agg(size_amount order by size_amount) from public.products where group_id = v_group and is_active and not is_basin) <> array[500, 1000, 2000, 5000]
     or (select leeway from public.product_groups where id = v_group) <> 250 then
    raise exception 'fill starting sizes wrong: % %', v_res, (select array_agg(unit_label) from public.products where group_id = v_group and is_active);
  end if;
  v_res := public.admin_sizes_fill_starting(v_group);
  if (v_res->>'sizes_added')::int <> 0 then raise exception 'filling twice should add nothing'; end if;
  if (select quantity - reserved from public.inventory where store_id = v_store and product_id = (select id from public.products where group_id = v_group and size_amount = 5000)) <> 1 then
    raise exception '5 kg should sell 1 from 5400 g with 250 g leeway';
  end if;
  -- A loose size cannot leave its basin
  begin
    perform public.admin_size_move(v_kg, null);
    raise exception 'expected LOOSE_SIZE';
  exception when others then
    if sqlerrm <> 'LOOSE_SIZE' then raise; end if;
  end;

  -- Product details: loose items are packed by us, with the store's FSSAI number
  update public.stores set fssai_number = '12345678901234' where id = v_store;
  v_res := public.product_details(v_store, v_kg);
  if v_res->>'kind' <> 'loose' or v_res->>'store_fssai' <> '12345678901234' or (v_res->>'basin_best_before')::date <> current_date + 60 or v_res->>'net_quantity' <> '1 kg' then
    raise exception 'loose product details wrong: %', v_res;
  end if;
  if public.product_details(v_store, v_basin) is not null then raise exception 'the basin has no product page'; end if;

  -- Customers do not see the basin product
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  if exists (select 1 from public.products where id = v_basin) or not exists (select 1 from public.product_groups where id = v_group) then
    execute 'reset role';
    raise exception 'visitors should see the live group but not its basin';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  raise notice 'loose group, basin, leeway and orders OK';
end $$;

-- 3. Products without a group behave as before
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid;
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_o uuid;
  v_before public.inventory%rowtype;
begin
  select s.id into v_store from public.addresses a, public.find_serving_store(a.lat, a.lng) s where a.id = v_addr;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 5, 'sizes test');
  update public.inventory set listed = true where store_id = v_store and product_id = v_milk;
  select * into v_before from public.inventory where store_id = v_store and product_id = v_milk;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_before.reserved + 2 then raise exception 'ungrouped hold changed'; end if;
  perform public.advance_order(v_o, 'delivered', v_admin);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_before.quantity - 2
     or not exists (select 1 from public.stock_movements where product_id = v_milk and kind = 'sale' and quantity = -2 and size_product_id is null and size_quantity is null)
     or (select basin_amount from public.order_items where order_id = v_o) is not null then
    raise exception 'an ungrouped product should sell as before';
  end if;
  if (select string_agg(product_id || ':' || quantity, ',') from public.order_stock_out(v_o)) <> v_milk || ':2' then raise exception 'order_stock_out for ungrouped'; end if;
  if (public.product_details(v_store, v_milk)->>'kind') is distinct from (case when (select brand_id from public.products where id = v_milk) is null then 'loose' else 'packed' end) then
    raise exception 'product details kind for a packed product: %', public.product_details(v_store, v_milk);
  end if;
  raise notice 'ungrouped products OK';
end $$;

-- 4. Finding groups in the catalogue: loose items live, branded ones proposed; OK and Split
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_res jsonb;
  v_coke uuid;
  v_pepsi uuid;
  v_onion uuid;
  v_n integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.admin_sizes_propose();
  if (v_res->>'loose_groups')::int < 100 or (v_res->>'branded_proposed')::int < 5 then
    raise exception 'propose found too little: %', v_res;
  end if;
  select group_id into v_coke from public.products where slug = 'coca-cola-soft-drink-750ml';
  select group_id into v_pepsi from public.products where slug = 'pepsi-soft-drink-750ml';
  select group_id into v_onion from public.products where slug = 'onion-1kg';
  if v_coke is null or v_coke <> (select group_id from public.products where slug = 'coca-cola-soft-drink-300ml')
     or (select status || '/' || kind from public.product_groups where id = v_coke) <> 'proposed/branded' then
    raise exception 'Coca-Cola 750 ml and 300 ml should be one proposed group';
  end if;
  if (select status || '/' || kind || '/' || loose_kind from public.product_groups where id = v_onion) <> 'ok/loose/onion_potato_tomato' then
    raise exception 'onion should be a live loose group';
  end if;
  if exists (select 1 from public.products p where p.brand_id is not null and exists (select 1 from public.product_groups g where g.id = p.group_id and g.kind = 'loose')) then
    raise exception 'a branded product went into a basin';
  end if;
  -- Proposed groups are invisible to customers
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  select count(*) into v_n from public.product_groups where status = 'proposed';
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  if v_n <> 0 then raise exception 'visitors see proposed groups'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_size_group_decide(v_coke, 'ok');
  perform public.admin_size_group_update(v_coke, jsonb_build_object('source_url', 'https://www.coca-cola.com/in/en/brands/coca-cola'));
  if (select status || ' ' || source_url from public.product_groups where id = v_coke) <> 'ok https://www.coca-cola.com/in/en/brands/coca-cola' then
    raise exception 'OK and the source link not saved';
  end if;
  perform public.admin_size_group_decide(v_pepsi, 'split');
  if exists (select 1 from public.products where group_id = v_pepsi) or cardinality((select split_members from public.product_groups where id = v_pepsi)) <> 2 then
    raise exception 'Split should take the products out and remember them';
  end if;
  v_res := public.admin_sizes_propose();
  if (v_res->>'branded_proposed')::int <> 0 or (v_res->>'loose_groups')::int <> 0 then
    raise exception 'proposing again should find nothing new: %', v_res;
  end if;
  -- Moving a branded product to its own product and back
  perform public.admin_size_move((select id from public.products where slug = 'coca-cola-soft-drink-300ml'), null);
  if (select default_product_id from public.product_groups where id = v_coke) is null then raise exception 'the group should keep a default size'; end if;
  perform public.admin_size_move((select id from public.products where slug = 'coca-cola-soft-drink-300ml'), v_coke);
  if (select count(*) from public.products where group_id = v_coke) <> 2 then raise exception 'move back into the group'; end if;
  -- A customer is refused
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900001')::text, true);
  begin
    perform public.admin_sizes_propose();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'propose, OK and Split OK';
end $$;
rollback;
