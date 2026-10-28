-- Runs after the other tests. Buying stock: suppliers, reorder suggestions, purchase orders,
-- receiving (stock, batches, price changes, rejected units as claims), claims and the scorecard.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_supplier uuid;
  v_order uuid;
  v_po uuid;
  v_line uuid;
  v_q integer;
  v_res jsonb;
  v_sug record;
  v_card jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.suppliers (name, gstin, lead_time_days) values ('Test Dairy Distributors', '29AAACT1234K1Z5', 2) returning id into v_supplier;
  insert into public.supplier_products (supplier_id, product_id, case_size, min_order_qty, last_price, is_preferred) values (v_supplier, v_milk, 6, 6, 2000, true);

  -- Real sales, then the shelf runs low: a suggestion in whole cases from the preferred supplier
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 10)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  perform public.staff_count_stock(v_store, v_milk, (select reserved from public.inventory where store_id = v_store and product_id = v_milk) + 1, 'test count', true);
  select * into v_sug from public.admin_reorder_suggestions(v_store) s where s.product_id = v_milk;
  if v_sug.suggested is null or v_sug.suggested < 6 or v_sug.suggested % 6 <> 0 or v_sug.supplier_id <> v_supplier or v_sug.unit_price <> 2000 then
    raise exception 'reorder suggestion wrong: %', to_jsonb(v_sug);
  end if;
  if (select within_budget from public.admin_reorder_suggestions(v_store, 1) s where s.product_id = v_milk) then
    raise exception 'a budget of 1 paisa should leave the suggestion out of budget';
  end if;

  -- A purchase order from it, sent, then received: 5 good (at a higher price), 1 rejected
  v_po := public.admin_save_purchase_order(null, v_supplier, v_store, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 6)));
  if (select status from public.purchase_orders where id = v_po) <> 'draft' or (select unit_price from public.purchase_order_lines where purchase_order_id = v_po) <> 2000
     or (select po_number from public.purchase_orders where id = v_po) !~ '^PO[0-9]{4}-[0-9]{5}$' then
    raise exception 'draft purchase order wrong';
  end if;
  if (select on_order from public.admin_reorder_suggestions(v_store) s where s.product_id = v_milk) is distinct from null
     and (select on_order from public.admin_reorder_suggestions(v_store) s where s.product_id = v_milk) <> 6 then
    raise exception 'the open order should count as on order';
  end if;
  begin
    perform public.admin_receive_purchase_order(v_po, '[]'::jsonb);
    raise exception 'expected INVALID_TRANSITION';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  perform public.admin_set_purchase_order_status(v_po, 'sent');
  select quantity into v_q from public.inventory where store_id = v_store and product_id = v_milk;
  v_line := (select id from public.purchase_order_lines where purchase_order_id = v_po);
  v_res := public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 5, 'rejected', 1, 'unit_price', 2200,
             'batch_code', 'DAIRY-77', 'expiry', (current_date + 6)::text)), 'INV-123');
  if v_res->>'status' <> 'received' or jsonb_array_length(v_res->'price_alerts') <> 1 or (v_res->>'claims')::int <> 1 then
    raise exception 'receipt result wrong: %', v_res;
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q + 5 then raise exception 'received stock not added'; end if;
  if (select quantity_left || '/' || coalesce(reference, '') from public.stock_batches where store_id = v_store and product_id = v_milk and batch_code = 'DAIRY-77')
     not like '5/PO%· bill INV-123' then
    raise exception 'batch from the purchase order wrong';
  end if;
  if (select last_price from public.supplier_products where supplier_id = v_supplier and product_id = v_milk) <> 2200
     or (select last_unit_cost from public.inventory_costs where store_id = v_store and product_id = v_milk) <> 2200 then
    raise exception 'new price not remembered';
  end if;

  -- The claim for the rejected unit
  if (select reason || '/' || amount || '/' || status from public.supplier_claims where purchase_order_id = v_po) <> 'rejected_delivery/2200/open' then
    raise exception 'claim not created';
  end if;
  perform public.admin_set_claim_status((select id from public.supplier_claims where purchase_order_id = v_po), 'claimed');
  perform public.admin_set_claim_status((select id from public.supplier_claims where purchase_order_id = v_po), 'credited', 2200, 'CN-9');
  begin
    perform public.admin_set_claim_status((select id from public.supplier_claims where purchase_order_id = v_po), 'claimed');
    raise exception 'expected INVALID_TRANSITION';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- Scorecard
  v_card := public.admin_supplier_scorecard(90);
  if not exists (select 1 from jsonb_array_elements(v_card->'suppliers') s
                  where (s->>'id')::uuid = v_supplier and (s->>'deliveries')::int = 1 and (s->>'rejected_units')::int = 1 and (s->>'price_changes')::int = 1 and (s->>'credited')::int = 2200)
     or jsonb_array_length(v_card->'price_changes') < 1 then
    raise exception 'scorecard wrong: %', v_card;
  end if;

  -- Only admins
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_reorder_suggestions(v_store);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'buying OK';
end $$;
