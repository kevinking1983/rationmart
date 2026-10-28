-- Runs after the other tests. Store accuracy: batches and expiry (first to expire goes out first),
-- tracing and blocking a batch, write-offs, "can't find" reports, count priorities, racks, barcodes,
-- and that every location's batches add up to its stock.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_q0 integer;
  v_soon uuid;
  v_later uuid;
  v_order uuid;
  v_number text;
  v_trace jsonb;
  v_item uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Clear the shelf of other dal batches' order so the test is predictable: give them a late expiry.
  update public.stock_batches set expiry_date = current_date + 365 where store_id = v_store and product_id = v_dal and batch_code is not null;
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_dal;

  -- Goods received in two batches
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, null, 'BILL-9', 9000, false, 'LOT-LATER', current_date + 20);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, null, 'BILL-9', 9000, false, 'LOT-SOON', current_date + 3);
  v_soon := (select id from public.stock_batches where store_id = v_store and product_id = v_dal and batch_code = 'LOT-SOON');
  v_later := (select id from public.stock_batches where store_id = v_store and product_id = v_dal and batch_code = 'LOT-LATER');
  if (select quantity_left from public.stock_batches where id = v_soon) <> 5 or (select reference from public.stock_batches where id = v_later) <> 'BILL-9' then
    raise exception 'batches not recorded';
  end if;

  -- Out goes the batch that expires first
  perform public.staff_record_stock(v_store, v_dal, 'outtake', 3, 'to the godown');
  if (select quantity_left from public.stock_batches where id = v_soon) <> 2 or (select quantity_left from public.stock_batches where id = v_later) <> 5 then
    raise exception 'first-to-expire not used: soon %, later %', (select quantity_left from public.stock_batches where id = v_soon), (select quantity_left from public.stock_batches where id = v_later);
  end if;

  -- A delivered order takes the rest of the soon batch, then the later one; tracing finds it
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 4)), 'cod')->>'order_id')::uuid;
  v_number := (select order_number from public.orders where id = v_order);
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  if (select quantity_left from public.stock_batches where id = v_soon) <> 0 or (select quantity_left from public.stock_batches where id = v_later) <> 3 then
    raise exception 'order did not take from the right batches';
  end if;
  v_trace := public.admin_batch_trace(v_soon);
  if not exists (select 1 from jsonb_array_elements(v_trace->'orders') o where o->>'order_number' = v_number and (o->>'quantity')::int = 2) then
    raise exception 'trace does not show the order: %', v_trace;
  end if;

  -- Blocking a batch takes it out of sale; nothing is sold from it; unblocking puts it back
  perform public.admin_set_batch_status(v_later, 'block', 'Supplier recall');
  if (select status || '/' || held || '/' || quantity_left from public.stock_batches where id = v_later) <> 'blocked/3/0'
     or (select quantity from public.inventory where store_id = v_store and product_id = v_dal) <> v_q0 + 10 - 3 - 4 - 3 then
    raise exception 'block did not take the batch out of stock';
  end if;
  begin
    perform public.admin_set_batch_status(v_later, 'block', 'again');
    raise exception 'expected INVALID_TRANSITION';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  perform public.admin_set_batch_status(v_later, 'unblock', 'Supplier cleared it');
  if (select status || '/' || quantity_left from public.stock_batches where id = v_later) <> 'active/3'
     or (select quantity from public.inventory where store_id = v_store and product_id = v_dal) <> v_q0 + 10 - 3 - 4 then
    raise exception 'unblock did not put it back';
  end if;

  -- Writing off an expired batch
  update public.stock_batches set expiry_date = current_date - 1 where id = v_later;
  perform public.admin_set_batch_status(v_later, 'write_off', 'Expired');
  if (select status || '/' || quantity_left from public.stock_batches where id = v_later) <> 'written_off/0'
     or not exists (select 1 from public.stock_movements where store_id = v_store and product_id = v_dal and kind = 'damage' and quantity = -3) then
    raise exception 'write-off not recorded';
  end if;

  -- "Can't find this item" goes to the top of the count list, and clears when checked
  v_item := (select id from public.order_items where order_id = v_order);
  perform public.report_pick_failure(v_item, 'not on the rack');
  if (select product_id from public.stock_check_priorities(v_store, 5) limit 1) <> v_dal
     or (select cant_find from public.stock_check_priorities(v_store, 500) where product_id = v_dal) <> 1 then
    raise exception 'can''t-find report not prioritised';
  end if;
  if public.resolve_pick_failures(v_store, v_dal, 'Counted') <> 1 then raise exception 'reports not resolved'; end if;

  -- Rack and barcode
  perform public.set_item_bin(v_store, v_dal, ' a3-2 ');
  if (select bin from public.inventory where store_id = v_store and product_id = v_dal) <> 'A3-2' then raise exception 'rack not saved'; end if;
  update public.products set barcode = '8901234567890' where id = v_dal;
  begin
    update public.products set barcode = '8901234567890' where id = (select id from public.products where id <> v_dal limit 1);
    raise exception 'expected a duplicate barcode to be refused';
  exception when unique_violation then null;
  end;

  -- Store staff of another location cannot see this one's count list
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.stock_check_priorities(v_store);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  -- Everywhere, the batches add up to the stock
  if exists (select 1 from public.inventory i
              where i.quantity <> coalesce((select sum(b.quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0)) then
    raise exception 'batches do not add up to stock: %', (select jsonb_agg(jsonb_build_object('store', i.store_id, 'product', i.product_id, 'stock', i.quantity))
      from public.inventory i where i.quantity <> coalesce((select sum(b.quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0));
  end if;
  raise notice 'store accuracy OK';
end $$;
