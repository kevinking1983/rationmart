-- Runs after the other tests. The admin assistant (0055): its features start off; the AI role reads
-- only through functions that check what the asking person may see, and writes nothing but its
-- recommendations; Accept goes through the same function a person calls and is logged under that
-- person; personal details stay out of what the AI may read.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_support uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_rc uuid := (select id from public.stores where code = 'RC01');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_order uuid := (select id from public.orders where store_id = (select id from public.stores where code = 'RC01') order by created_at desc limit 1);
  v_order_was public.order_status;  -- riders build (0163): see the hand-given rider below
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_supplier uuid := (select id from public.suppliers order by created_at limit 1);
  v_ticket uuid := (select id from public.support_tickets where status not in ('resolved', 'closed') order by created_at limit 1);
  v_order_number text := (select order_number from public.orders where store_id = (select id from public.stores where code = 'RC01') order by created_at desc limit 1);
  v_po uuid;
  v_line uuid;
  v_rec uuid;
  v jsonb;
  v_n integer;
  v_text text;
begin
  -- The register: four new features, all off.
  if (select count(*) from public.ai_features where key in ('admin_assistant', 'admin_reorder', 'admin_pricing', 'admin_documents') and mode = 'off') <> 4 then
    raise exception 'admin assistant features missing or not off';
  end if;
  if (select route from public.ai_features where key = 'admin_documents') <> '{local}' then raise exception 'documents route wrong (local only, 0097)'; end if;

  -- Off: nobody can use it.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('admin_assistant');
    raise exception 'expected AI_OFF';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';

  -- The AI role may run read-only functions only, plus ai_begin and ai_record_recommendation; no table at all.
  select count(*), string_agg(p.oid::regprocedure::text, ', ') into v_n, v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('ai_service', p.oid, 'execute')
     and p.provolatile = 'v' and p.proname not in ('ai_begin', 'ai_record_recommendation');
  if v_n <> 0 then raise exception 'the AI role can run functions that may write: %', v_text; end if;
  if exists (select 1 from pg_tables t where t.schemaname = 'public'
              and (has_table_privilege('ai_service', format('%I.%I', t.schemaname, t.tablename), 'select')
                   or has_table_privilege('ai_service', format('%I.%I', t.schemaname, t.tablename), 'insert, update, delete'))) then
    raise exception 'the AI role has a table privilege';
  end if;
  -- People cannot run the AI role's read functions directly.
  execute 'set local role authenticated';
  begin
    perform public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
    raise exception 'expected permission denied (ai_admin_sales as a person)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Admins only (testing).
  perform public.admin_update_ai_feature('admin_assistant', '{"mode": "admins_only", "owner": "Ops lead"}');
  perform public.admin_update_ai_feature('admin_reorder', '{"mode": "admins_only", "owner": "Buying lead"}');
  perform public.admin_update_ai_feature('admin_pricing', '{"mode": "admins_only", "owner": "Commercial lead"}');
  perform public.admin_update_ai_feature('admin_documents', '{"mode": "admins_only"}');
  execute 'set local role ai_service';
  v := public.ai_begin('admin_assistant');
  if v->'route' <> '["local"]'::jsonb or v->>'local_model' <> 'qwen3.5:4b' then raise exception 'ai_begin wrong (local only, qwen3.5:4b, 0097): %', v; end if;
  perform public.ai_begin('admin_reorder');

  -- What the admin may read: every location; no customer names, phone numbers or addresses.
  v := public.ai_admin_context();
  if v->>'role' <> 'admin' or jsonb_array_length(v->'stores') < 3 then raise exception 'admin context wrong: %', v; end if;
  v := public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, null);
  if (v->'totals'->>'orders')::int < 1 then raise exception 'sales empty: %', v; end if;
  v := public.ai_admin_tickets((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date);
  if v::text ~ '9848022338|919999900001' then raise exception 'phone number in the ticket figures'; end if;
  v := public.ai_admin_ticket_queue(50);
  if v::text ~ '"user_id"|919999900001' then raise exception 'customer in the ticket queue'; end if;
  v := public.ai_admin_supplier_facts('');
  if v::text ~ '"phone"|"email"|"address"|"gstin"|"contact_name"' then raise exception 'supplier contact details in the facts: %', v; end if;
  v := public.ai_admin_register_explain(v_rc, 'GK02-0001', (now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date);
  if v->'product'->>'product_id' is null or v->'net' is null or v::text ~ 'recorded_by|raised_by|full_name' then raise exception 'register explain wrong: %', v; end if;
  v := public.ai_admin_price_facts(v_rc, 'toor dal', 5);
  if jsonb_array_length(v) < 1 then raise exception 'price facts empty'; end if;
  v := public.ai_admin_rider_options(v_order_number);
  if v->'order'->>'store_code' <> 'RC01' then raise exception 'rider options wrong: %', v; end if;
  perform public.ai_admin_busy_hours(v_rc, 28);
  perform public.ai_admin_expiring(null, 30);
  perform public.ai_admin_low_stock(null, 5, 10);
  perform public.ai_admin_period_figures((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
  perform public.ai_admin_item_margins((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, null);
  perform public.ai_admin_stock_lost((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, null);
  perform public.ai_admin_ratings((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date);
  perform public.ai_admin_register_mismatches(null, 10);
  perform public.ai_admin_duplicate_products(10);
  perform public.ai_admin_product_facts('toor dal');
  perform public.admin_supplier_scorecard(90);
  perform public.admin_failed_deliveries((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
  perform count(*) from public.admin_reorder_suggestions(v_rc);

  -- The AI role cannot do what Accept does, nor decide, nor change its own record.
  begin
    perform public.admin_save_purchase_order(null, v_supplier, v_rc, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 5)));
    raise exception 'expected permission denied (admin_save_purchase_order)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.partner_bulk_update(v_rc, array[v_dal], 'price_off_mrp', 10);
    raise exception 'expected permission denied (partner_bulk_update)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.staff_assign_rider(v_order, v_rider);
    raise exception 'expected permission denied (staff_assign_rider)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.support_update_ticket(v_ticket, null, null, 'urgent');
    raise exception 'expected permission denied (support_update_ticket)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_receive_purchase_order(gen_random_uuid(), '[]');
    raise exception 'expected permission denied (admin_receive_purchase_order)';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.supplier_products (supplier_id, product_id, last_price) values (v_supplier, v_dal, 100);
    raise exception 'expected permission denied (supplier_products)';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.product_names (product_id, lang, name) values (v_dal, 'te', 'x');
    raise exception 'expected permission denied (product_names)';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.products set is_active = false where id = v_dal;
    raise exception 'expected permission denied (products)';
  exception when insufficient_privilege then null;
  end;
  v_rec := public.ai_record_recommendation('admin_reorder', 'reorder', v_rc::text, '{"intent": "recommend", "topic": "reorder"}',
             jsonb_build_object('kind', 'recommendation', 'recommendation', jsonb_build_object('type', 'reorder',
               'orders', jsonb_build_array(jsonb_build_object('supplier_id', v_supplier, 'store_id', v_rc,
                 'lines', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 12, 'why', 'Sells 1.5 a day')))))),
             'qwen3:4b', 'ai-assist 5', 'pending', null, 800, 300, 80, 0, 'local', '[]');
  begin
    perform public.ai_decide(v_rec, 'accepted');
    raise exception 'expected permission denied (ai_decide by the AI)';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ai_recommendations set status = 'accepted' where id = v_rec;
    raise exception 'expected permission denied (ai_recommendations update)';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.ai_recommendations where id = v_rec;
    raise exception 'expected permission denied (ai_recommendations delete)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if (select requested_by from public.ai_recommendations where id = v_rec) <> v_admin
     or (select status from public.ai_recommendations where id = v_rec) <> 'pending' then
    raise exception 'recommendation not stored as pending for the person who asked';
  end if;

  -- 1. Reorder: Accept is the admin's own "create purchase order", logged under the admin.
  execute 'set local role authenticated';
  v_po := public.admin_save_purchase_order(null, v_supplier, v_rc, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 12)), null, 'From the assistant');
  perform public.ai_decide(v_rec, 'accepted', null, jsonb_build_object('purchase_order_id', v_po));
  execute 'reset role';
  if (select created_by from public.purchase_orders where id = v_po) <> v_admin then raise exception 'purchase order not logged under the admin'; end if;
  if (select status || ':' || decided_by::text || ':' || (applied->>'purchase_order_id') from public.ai_recommendations where id = v_rec)
     <> 'accepted:' || v_admin || ':' || v_po then
    raise exception 'reorder decision not recorded: %', (select to_jsonb(r) from public.ai_recommendations r where id = v_rec);
  end if;
  begin
    perform public.ai_decide(v_rec, 'rejected');
    raise exception 'expected INVALID_TRANSITION twice';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- 2. Price cut near expiry: Accept is Inventory's own bulk price action (percent off MRP).
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('admin_pricing', 'expiry_price_cut', v_rc::text, '{}',
             jsonb_build_object('recommendation', jsonb_build_object('type', 'expiry_price_cut', 'items', jsonb_build_array(
               jsonb_build_object('store_id', v_rc, 'product_id', v_dal, 'percent_off_mrp', 20)))), null, 'ai-assist 5', 'pending', null, 10, 0, 0, 0, 'rules', '[]');
  execute 'reset role';
  execute 'set local role authenticated';
  begin
    perform public.ai_decide(v_rec, 'rejected', null, '{"changed": 1}');
    raise exception 'expected BAD_REQUEST: a rejection applies nothing';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v := public.partner_bulk_update(v_rc, array[v_dal], 'price_off_mrp', 25);   -- the admin edited 20 % to 25 %
  perform public.ai_decide(v_rec, 'edited', '25 % instead of 20 %', jsonb_build_object('store_id', v_rc, 'product_id', v_dal, 'percent_off_mrp', 25));
  execute 'reset role';
  if (select price_override from public.inventory where store_id = v_rc and product_id = v_dal) <> round((select mrp from public.products where id = v_dal) * 75 / 10000.0) * 100 then
    raise exception 'price not changed by the accepted suggestion';
  end if;
  if (select status from public.ai_recommendations where id = v_rec) <> 'edited' then raise exception 'price decision not recorded'; end if;
  update public.inventory set price_override = null where store_id = v_rc and product_id = v_dal;

  -- 3. Which ticket first: Accept is the desk's own priority change, in the ticket's log under the admin.
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('admin_assistant', 'ticket_priority', null, '{}', jsonb_build_object('recommendation',
             jsonb_build_object('type', 'ticket_priority', 'tickets', jsonb_build_array(jsonb_build_object('ticket_id', v_ticket, 'priority', 'urgent')))),
             null, 'ai-assist 5', 'pending', null, 10, 0, 0, 0, 'rules', '[]');
  execute 'reset role';
  execute 'set local role authenticated';
  perform public.support_update_ticket(v_ticket, null, null, 'urgent');
  perform public.ai_decide(v_rec, 'accepted', null, jsonb_build_object('ticket_ids', jsonb_build_array(v_ticket)));
  execute 'reset role';
  if (select actor_id from public.support_actions where ticket_id = v_ticket and kind = 'updated' order by created_at desc limit 1) <> v_admin
     or (select priority from public.support_tickets where id = v_ticket) <> 'urgent' then
    raise exception 'ticket priority not changed under the admin';
  end if;

  -- 4. Delivery slip: Accept records the goods received as the admin.
  execute 'set local role authenticated';
  v_po := public.admin_save_purchase_order(null, v_supplier, v_rc, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 4)));
  perform public.admin_set_purchase_order_status(v_po, 'sent');
  execute 'reset role';
  v_line := (select id from public.purchase_order_lines where purchase_order_id = v_po);
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('admin_documents', 'receive_goods', v_po::text, '{"photo": true}', jsonb_build_object('recommendation',
             jsonb_build_object('type', 'receive_goods', 'purchase_order_id', v_po, 'lines', jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 4)))),
             'gemini-flash-latest', 'ai-assist 5', 'pending', null, 2000, 900, 200, 0, 'gemini', '[]');
  execute 'reset role';
  execute 'set local role authenticated';
  v := public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 4)), 'SLIP-77');
  perform public.ai_decide(v_rec, 'accepted', null, jsonb_build_object('purchase_order_id', v_po));
  execute 'reset role';
  if (select received_by from public.purchase_receipts where purchase_order_id = v_po order by received_at desc limit 1) <> v_admin then
    raise exception 'goods received not logged under the admin';
  end if;

  -- 5. Supplier price list, regional names and a duplicate product: the admin's own edits (RLS as the admin).
  execute 'set local role authenticated';
  insert into public.supplier_products (supplier_id, product_id, last_price, price_updated_at) values (v_supplier, v_dal, 9100, now())
  on conflict (supplier_id, product_id) do update set last_price = excluded.last_price, price_updated_at = excluded.price_updated_at;
  insert into public.product_names (product_id, lang, name) values (v_dal, 'te', 'కందిపప్పు')
  on conflict (product_id, lang) do update set name = excluded.name;
  execute 'reset role';
  if (select last_price from public.supplier_products where supplier_id = v_supplier and product_id = v_dal) <> 9100 then raise exception 'supplier price not saved'; end if;

  -- 6. Store staff: only their own location, only with the feature On; Accept a rider as themselves.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('admin_assistant');
    raise exception 'expected AI_OFF for staff while admins only';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';
  update public.ai_features set mode = 'on' where key = 'admin_assistant';
  execute 'set local role ai_service';
  perform public.ai_begin('admin_assistant');
  begin
    perform public.ai_begin('admin_reorder');
    raise exception 'expected AI_OFF for staff (reorder is admins only)';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  v := public.ai_admin_context();
  if v->>'role' <> 'store_staff' or jsonb_array_length(v->'stores') <> 1 or v->'stores'->0->>'code' <> 'RC01' then raise exception 'staff context wrong: %', v; end if;
  v := public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, null);
  if jsonb_array_length(v->'stores') <> 1 or v->'stores'->0->>'code' <> 'RC01' then raise exception 'staff sales not limited to their location: %', v; end if;
  begin
    perform public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, v_gd);
    raise exception 'expected FORBIDDEN for another location';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.ai_admin_tickets((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date);
    raise exception 'expected FORBIDDEN (tickets) for staff';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.ai_admin_expiring(null, 7);
    raise exception 'expected FORBIDDEN (stock) for staff';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_margin_report((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
    raise exception 'expected FORBIDDEN (margins) for staff';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform public.ai_admin_rider_performance((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date, v_rc);
  v := public.ai_admin_rider_options(v_order_number);
  v_rec := public.ai_record_recommendation('admin_assistant', 'rider_for_order', v_order::text, '{}', jsonb_build_object('recommendation',
             jsonb_build_object('type', 'rider_for_order', 'order_id', v_order, 'rider_id', v_rider)), null, 'ai-assist 5', 'pending', null, 10, 0, 0, 0, 'rules', '[]');
  execute 'reset role';
  -- Someone else (a customer) cannot decide it; a purchase order the staff did not create cannot be claimed.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  begin
    perform public.ai_decide(v_rec, 'accepted');
    raise exception 'expected INVALID_TRANSITION for a customer';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role authenticated';
  begin
    perform public.ai_decide(v_rec, 'accepted', null, jsonb_build_object('purchase_order_id', v_po));
    raise exception 'expected APPLIED_NOT_FOUND';
  exception when others then
    if sqlerrm <> 'APPLIED_NOT_FOUND' then raise; end if;
  end;
  -- riders build (0163): a rider is given by hand only before pickup, and this order may have moved on
  -- in the earlier tests: it waits at the store for this step (no triggers) and goes back after.
  execute 'reset role';
  select status into v_order_was from public.orders where id = v_order;
  set local session_replication_role = replica;
  update public.orders set status = 'ready' where id = v_order;
  set local session_replication_role = origin;
  execute 'set local role authenticated';
  perform public.staff_assign_rider(v_order, v_rider);
  perform public.ai_decide(v_rec, 'accepted', null, jsonb_build_object('order_id', v_order, 'rider_id', v_rider));
  execute 'reset role';
  set local session_replication_role = replica;
  update public.orders set status = v_order_was where id = v_order;
  set local session_replication_role = origin;
  if (select actor_id from public.order_events where order_id = v_order and note = 'Rider assigned' order by created_at desc limit 1) <> v_staff
     or (select rider_id from public.orders where id = v_order) <> v_rider then
    raise exception 'rider not assigned under the staff member';
  end if;
  if (select decided_by from public.ai_recommendations where id = v_rec) <> v_staff then raise exception 'rider decision not under the staff member'; end if;

  -- Support agents: tickets yes, sales no.
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  execute 'set local role ai_service';
  perform public.ai_admin_ticket_queue(10);
  begin
    perform public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
    raise exception 'expected FORBIDDEN (sales) for support';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';

  -- Customers: nothing.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('admin_assistant');
    perform public.ai_admin_sales((now() at time zone 'Asia/Kolkata')::date - 7, (now() at time zone 'Asia/Kolkata')::date, null);
    raise exception 'expected FORBIDDEN for a customer';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if jsonb_array_length(public.ai_admin_context()->'stores') <> 0 then raise exception 'customer sees locations'; end if;
  execute 'reset role';

  -- Decided suggestions keep their text; the register counts them per feature.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (select accepted from public.admin_ai_feature_stats(30) where feature = 'admin_reorder') <> 1 then raise exception 'stats wrong'; end if;

  update public.ai_features set mode = 'off';
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'admin assistant OK';
end $$;
