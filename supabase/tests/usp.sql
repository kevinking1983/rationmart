-- Runs after the other tests. Telugu and Hindi search and names, shopping-list matching, complete
-- my basket, the monthly ration plan, and the freshness promise (picking and the control room).
\set ON_ERROR_STOP on
-- A second customer (the earlier tests may not have made one).
insert into auth.users (phone) select '919999900071' where not exists (select 1 from auth.users where phone = '919999900071');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_addr2 uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900071') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_bread uuid;
  v_usual uuid;
  v_order uuid;
  v_fresh uuid;
  v_stale uuid;
  v jsonb;
  i integer;
  v_short integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_bread := (select p.id from public.products p join public.inventory inv on inv.product_id = p.id and inv.store_id = v_store
               where p.id not in (v_dal, v_milk) and p.orderable and p.is_active order by p.name limit 1);
  perform public.staff_record_stock(v_store, v_bread, 'intake', 20, null, 'BILL-USP', 1000);
  -- An item this customer has never bought (earlier tests ordered dal and milk for them).
  v_usual := (select p.id from public.products p join public.inventory inv on inv.product_id = p.id and inv.store_id = v_store
               where p.id not in (v_dal, v_milk, v_bread) and p.orderable and p.is_active
                 and not exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id where oi.product_id = p.id and o.user_id = v_user)
               order by p.name desc limit 1);
  perform public.staff_record_stock(v_store, v_usual, 'intake', 20, null, 'BILL-USP', 1000);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 20, null, 'BILL-USP', 9000);

  -- 1. Telugu and Hindi
  if not exists (select 1 from public.search_products(v_store, 'kandi pappu', 5) s where s.id = v_dal) then raise exception 'kandi pappu did not find toor dal'; end if;
  if not exists (select 1 from public.search_products(v_store, 'పాలు', 10) s where s.id = v_milk) then raise exception 'పాలు did not find milk'; end if;
  if not exists (select 1 from public.search_products(v_store, 'दूध', 10) s where s.id = v_milk) then raise exception 'दूध did not find milk'; end if;
  if (select name from public.local_names('te', array[v_milk])) <> 'పాలు' then raise exception 'Telugu name wrong'; end if;
  insert into public.product_names (product_id, lang, name) values (v_milk, 'hi', 'टोंड दूध');
  if (select name from public.local_names('hi', array[v_milk])) <> 'टोंड दूध' then raise exception 'own Hindi name not used'; end if;
  if not exists (select 1 from public.search_products(v_store, 'टोंड', 10) s where s.id = v_milk) then raise exception 'own Hindi name not searchable'; end if;
  v := public.match_shopping_list(v_store, E'1 kg kandi pappu\n- doodh x2\n\n');
  if jsonb_array_length(v->'lines') <> 2 or (v->'lines'->0->>'quantity')::numeric <> 1 or v->'lines'->0->>'unit' <> 'kg'
     or (v->'lines'->1->>'packs')::int <> 2
     or not exists (select 1 from jsonb_array_elements(v->'lines'->0->'candidates') c where (c->>'product_id')::uuid = v_dal) then
    raise exception 'shopping list matching wrong: %', v;
  end if;

  -- 2. Complete my basket: v_usual is the customer's usual (every 10 days, last 10 days ago);
  -- milk and the other item are often bought together.
  for i in 1 .. 2 loop
    v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_usual, 'quantity', 1)), 'cod')->>'order_id')::uuid;
    perform public.advance_order(v_order, 'delivered', v_admin, null);
    update public.orders set delivered_at = now() - make_interval(days => 10 * (3 - i)) where id = v_order;
  end loop;
  if v_addr2 is null then
    insert into public.addresses
    select (jsonb_populate_record(null::public.addresses, to_jsonb(a) || jsonb_build_object('id', gen_random_uuid(), 'user_id', v_other))).*
      from public.addresses a where a.id = v_addr
    returning id into v_addr2;
  end if;
  for i in 1 .. 3 loop
    v_order := (public.place_order(v_other, v_store, v_addr2, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1), jsonb_build_object('product_id', v_bread, 'quantity', 1)), 'cod')->>'order_id')::uuid;
    perform public.advance_order(v_order, 'delivered', v_admin, null);
  end loop;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if not exists (select 1 from public.basket_suggestions(v_store, array[v_milk]) s where s.product_id = v_usual and s.kind = 'usual' and s.reason like 'You buy this about every 10 days%') then
    raise exception 'usual item not suggested: %', (select jsonb_agg(s) from public.basket_suggestions(v_store, array[v_milk]) s);
  end if;
  if not exists (select 1 from public.basket_suggestions(v_store, array[v_milk]) s where s.product_id = v_bread and s.kind = 'together' and s.reason like 'Often bought with%') then
    raise exception 'bought-together item not suggested';
  end if;
  if exists (select 1 from public.basket_suggestions(v_store, array[v_milk, v_bread]) s where s.product_id = v_bread) then raise exception 'suggested what is already in the cart'; end if;
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_user, false)
  on conflict (user_id) do update set personal_suggestions = false;
  if exists (select 1 from public.basket_suggestions(v_store, array[v_milk]) s where s.kind = 'usual') then raise exception 'personal suggestions not turned off'; end if;
  update public.customer_preferences set personal_suggestions = true where user_id = v_user;

  -- 3. Monthly ration plan
  v := public.ration_plan_suggest(v_store, 500000, 3);
  if jsonb_array_length(v->'items') < 1 or (v->>'total')::bigint > 500000 then raise exception 'plan wrong: %', v; end if;
  if (select sum((x->>'price')::bigint * (x->>'quantity')::int) from jsonb_array_elements(v->'items') x) <> (v->>'total')::bigint then raise exception 'plan total wrong: %', v; end if;
  v := public.ration_plan_suggest(v_store, 100, 3);
  if jsonb_array_length(v->'items') <> 0 or not exists (select 1 from jsonb_array_elements(v->'left_out') x where x->>'why' = 'Over the budget') then
    raise exception 'tiny budget plan wrong: %', v;
  end if;
  if (select amount || base from public.unit_amount('3 x 125 g')) <> '375g' or (select amount || base from public.unit_amount('1 L')) <> '1000ml' then
    raise exception 'unit amounts wrong';
  end if;
  perform public.ration_plan_save('two_day', 400000, 3, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 99)));
  if (select (items->0->>'quantity')::int from public.ration_plans where user_id = v_user and section = 'two_day') <> 50 then raise exception 'plan not saved'; end if;
  begin
    perform public.ration_plan_save('two_day', 0, 3, '[]');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- 4. Freshness promise: milk promises 1 day. A batch expiring today is skipped for orders.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.product_freshness_days(v_milk) <> 1 then raise exception 'milk freshness days wrong'; end if;
  update public.stock_batches set expiry_date = current_date + 30 where store_id = v_store and product_id = v_milk and expiry_date is not null;
  perform public.staff_record_stock(v_store, v_milk, 'intake', 3, null, 'BILL-F', 2500, false, 'MILK-TODAY', current_date);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 3, null, 'BILL-F', 2500, false, 'MILK-FRESH', current_date + 3);
  v_stale := (select id from public.stock_batches where store_id = v_store and product_id = v_milk and batch_code = 'MILK-TODAY');
  v_fresh := (select id from public.stock_batches where store_id = v_store and product_id = v_milk and batch_code = 'MILK-FRESH');
  v := public.product_freshness(v_store, v_milk);
  if (v->>'days')::int <> 1 or (v->>'fresh_until')::date <> current_date + 3 then raise exception 'product freshness wrong: %', v; end if;
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  if (select quantity_left from public.stock_batches where id = v_stale) <> 3 or (select quantity_left from public.stock_batches where id = v_fresh) <> 1 then
    raise exception 'picking did not keep the promise: stale %, fresh %', (select quantity_left from public.stock_batches where id = v_stale), (select quantity_left from public.stock_batches where id = v_fresh);
  end if;
  -- Other stock-outs still take the first to expire.
  perform public.staff_record_stock(v_store, v_milk, 'damage', 1, 'spilt');
  if (select quantity_left from public.stock_batches where id = v_stale) <> 2 then raise exception 'non-order stock out skipped the first to expire'; end if;
  -- With nothing fresher left, the order still goes and is flagged.
  for v_fresh in select id from public.stock_batches where store_id = v_store and product_id = v_milk and id <> v_stale and quantity_left > 0 and status = 'active' loop
    perform public.admin_set_batch_status(v_fresh, 'write_off', 'Freshness test');
  end loop;
  -- (earlier tests' open orders hold milk too: when short, more of today's milk comes in, nothing fresher)
  v_short := (select reserved - quantity + 1 from public.inventory where store_id = v_store and product_id = v_milk);
  if v_short > 0 then
    perform public.staff_record_stock(v_store, v_milk, 'intake', v_short, null, 'BILL-F', 2500, false, 'MILK-TODAY', current_date);
  end if;
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  if not exists (select 1 from public.freshness_breaches where batch_id = v_stale and reference = (select order_number from public.orders where id = v_order)) then
    raise exception 'breach not recorded';
  end if;
  v := public.admin_control_room();
  if not exists (select 1 from jsonb_array_elements(v->'items') x where x->>'kind' = 'freshness' and (x->>'count')::int >= 1) then raise exception 'breach not in the control room: %', v; end if;
  -- The promise can be paused.
  update public.admin_settings set settings = settings || '{"freshness_promise": false}' where id;
  if public.product_freshness(v_store, v_milk) is not null then raise exception 'promise not paused'; end if;
  update public.admin_settings set settings = settings - 'freshness_promise' where id;
  if not exists (select 1 from public.support_playbooks where category = 'freshness' and item_issue and photo_required) then raise exception 'freshness playbook missing'; end if;
  -- Batches still add up to stock.
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk)
     <> (select coalesce(sum(quantity_left), 0) from public.stock_batches where store_id = v_store and product_id = v_milk) then
    raise exception 'milk batches do not add up to stock';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'usp OK';
end $$;
