-- Runs after smoke.sql (it reuses its people, addresses and shops). Admin order powers: settings,
-- create, edit (with and without the stock register), void and unvoid, ride simulations (their
-- stock balanced on the most recent stock-in line), item IDs and the B2B GSTIN rule.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_q0 integer;
  v_r0 integer;
  v_dal_q0 integer;
  r jsonb;
  v_order uuid;
  v_number text;
  v_void uuid;
  v_sim uuid;
  v_s jsonb;
  v_t0 timestamptz := date_trunc('second', now());
  v_line uuid;
  v_n text;
  v_in_before integer;
  v_shop2 uuid;
  v_buyer uuid;
  v_ticket uuid;
begin
  -- Only admins
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_settings_get();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_update_order((select id from public.orders limit 1), '{"tip": 1}'::jsonb);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Settings: defaults, unknown keys and wrong types dropped
  v_s := public.admin_settings_get();
  if (v_s->>'edit_notify')::boolean or not (v_s->>'sim_notify')::boolean or (v_s->>'simulator_online')::boolean then
    raise exception 'unexpected default settings %', v_s;
  end if;
  v_s := public.admin_settings_set('{"edit_notify": true, "bogus": 1, "sim_factor": "fast", "edit_update_stock": true, "void_update_stock": true}'::jsonb);
  if not (v_s->>'edit_notify')::boolean or v_s ? 'bogus' or v_s ? 'edit_update_stock' or v_s ? 'void_update_stock' or (v_s->>'sim_factor')::int <> 10 then
    raise exception 'settings not cleaned %', v_s;
  end if;
  perform public.admin_settings_set('{"edit_notify": false}'::jsonb);
  if v_s ? 'sim_skip_stock' or (v_s->>'create_skip_confirmation')::boolean or v_s->>'sim_speed_scheduled' <> 'adjustable' then
    raise exception 'settings keys wrong %', v_s;
  end if;
  begin
    perform public.admin_settings_set('{"sim_speed_scheduled": "realistic"}'::jsonb);
    raise exception 'expected INVALID_SETTING';
  exception when others then
    if sqlerrm <> 'INVALID_SETTING' then raise; end if;
  end;

  -- Item IDs: department + category number + serial; a shop's own items carry the shop code
  if exists (select 1 from public.products where item_code is null)
     or exists (select 1 from public.products where owner_store_id is null and item_code !~ '^[A-Z0-9]{2}[0-9]{2}-[0-9]{4}$') then
    raise exception 'catalogue item IDs wrong: %', (select item_code from public.products where item_code is null or (owner_store_id is null and item_code !~ '^[A-Z0-9]{2}[0-9]{2}-[0-9]{4}$') limit 1);
  end if;
  if exists (select 1 from public.products p join public.stores s on s.id = p.owner_store_id where p.item_code not like s.code || '-%') then
    raise exception 'shop item IDs should start with the shop code';
  end if;
  v_n := (select item_code from public.products where id = v_dal);
  if (select count(*) from public.admin_pick_products(v_store, lower(v_n))) <> 1
     or (select product_id from public.admin_pick_products(v_store, v_dal::text)) <> v_dal
     or (select count(*) from public.admin_pick_products(v_store, 'toor')) < 1 then
    raise exception 'item picker search by ID, product id or name failed';
  end if;

  -- GSTIN: both the buyer and the shop need one for a B2B order
  insert into auth.users (phone) values ('919999900071');
  v_buyer := (select id from public.profiles where phone = '919999900071');
  begin
    insert into public.business_profiles (user_id, business_name) values (v_buyer, 'No GST Traders');
    raise exception 'expected GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'GSTIN_REQUIRED' then raise; end if;
  end;
  begin
    perform public.admin_create_order(v_buyer, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod');
    raise exception 'expected BUYER_GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'BUYER_GSTIN_REQUIRED' then raise; end if;
  end;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode)
  values ('No GST Wholesale', 'RTN1', 'Market Road', 12.9760, 77.6010, 10000, 'retailer', 'self') returning id into v_shop2;
  begin
    perform public.admin_create_order(v_user, v_shop2, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod');
    raise exception 'expected SHOP_GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'SHOP_GSTIN_REQUIRED' then raise; end if;
  end;
  if exists (select 1 from public.b2b_retailers(12.975, 77.60) where code = 'RTN1') then raise exception 'a shop without GSTIN should not be offered'; end if;
  begin
    update public.stores set gstin = null where id = v_shop;
    raise exception 'expected GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'GSTIN_REQUIRED' then raise; end if;
  end;
  delete from public.stores where id = v_shop2;

  -- Create for a customer, at an admin price below the shop's
  select quantity, reserved into v_q0, v_r0 from public.inventory where store_id = v_store and product_id = v_milk;
  select quantity into v_dal_q0 from public.inventory where store_id = v_store and product_id = v_dal;
  r := public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2, 'unit_price', 2000)),
                                 'cod', false, null, null, 'Call first', 0, false, false, 'phone order');
  v_order := (r->>'order_id')::uuid;
  v_number := r->>'order_number';
  if r->>'status' <> 'placed' or (select subtotal from public.orders where id = v_order) <> 4000 then raise exception 'admin order wrong: %', r; end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_r0 + 2 then raise exception 'admin order did not reserve'; end if;
  if not exists (select 1 from public.admin_order_log where action = 'create' and order_id = v_order and admin_id = v_admin and note = 'phone order') then
    raise exception 'create not logged';
  end if;
  if (select note from public.order_events where order_id = v_order) <> 'Placed by RATION on the customer''s behalf' then raise exception 'creation event wrong'; end if;
  begin
    perform public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1, 'unit_price', 99999999)), 'cod');
    raise exception 'expected ABOVE_MRP';
  exception when others then
    if sqlerrm not like 'ABOVE_MRP%' then raise; end if;
  end;

  -- Edit: more milk, add dal, a tip, delivered, earlier date; stock register not updated
  v_line := (select id from public.order_items where order_id = v_order and product_id = v_milk);
  perform public.admin_update_order(v_order,
    jsonb_build_object('status', 'delivered', 'tip', 1500, 'created_at', (v_t0 - interval '3 hours')::text),
    jsonb_build_array(jsonb_build_object('id', v_line, 'product_id', v_milk, 'quantity', 3), jsonb_build_object('product_id', v_dal, 'quantity', 1)),
    null, null, false, 'customer asked');
  if (select status from public.orders where id = v_order) <> 'delivered' or (select delivered_at from public.orders where id = v_order) is null then raise exception 'not delivered'; end if;
  if (select created_at from public.orders where id = v_order) <> v_t0 - interval '3 hours' then raise exception 'date not changed'; end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 then raise exception 'register moved without the tick'; end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_r0 then raise exception 'reservation not released on delivery'; end if;
  if (select total from public.orders where id = v_order) <> (select 6000 + coalesce(i.price_override, p.price) + o.delivery_fee + o.handling_fee + 1500
                                                              from public.orders o, public.products p left join public.inventory i on i.product_id = p.id and i.store_id = v_store
                                                             where o.id = v_order and p.id = v_dal) then
    raise exception 'total not recomputed: %', (select total from public.orders where id = v_order);
  end if;
  if (select changes->'status'->>'to' from public.admin_order_log where action = 'edit' and order_id = v_order) <> 'delivered' then raise exception 'edit not logged'; end if;

  -- Without a ticket an edit leaves the register alone: milk 3 -> 2
  perform public.admin_update_order(v_order, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('id', v_line, 'product_id', v_milk, 'quantity', 2),
                      jsonb_build_object('id', (select id from public.order_items where order_id = v_order and product_id = v_dal), 'product_id', v_dal, 'quantity', 1)));
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or exists (select 1 from public.stock_movements where reference = v_number) then
    raise exception 'an edit without a ticket moved the stock register';
  end if;
  -- From a customer service ticket on this order (a missing milk): 2 -> 1 puts one back, naming the ticket
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-0000001', v_user, v_order, 'missing_item', now() + interval '1 hour') returning id into v_ticket;
  begin
    perform public.admin_update_order((select id from public.orders where id <> v_order limit 1), '{}'::jsonb, null, null, v_ticket);
    raise exception 'expected TICKET_NOT_FOR_ORDER';
  exception when others then
    if sqlerrm <> 'TICKET_NOT_FOR_ORDER' then raise; end if;
  end;
  perform public.admin_update_order(v_order, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('id', v_line, 'product_id', v_milk, 'quantity', 1),
                      jsonb_build_object('id', (select id from public.order_items where order_id = v_order and product_id = v_dal), 'product_id', v_dal, 'quantity', 1)),
    null, v_ticket, false, 'missing milk');
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1 then raise exception 'ticket edit did not put the milk back'; end if;
  if not exists (select 1 from public.stock_movements where reference = v_number and kind = 'return' and quantity = 1 and note = 'Support ticket TEST-0000001') then
    raise exception 'return line should name the ticket';
  end if;
  if not exists (select 1 from public.support_actions where ticket_id = v_ticket and kind = 'stock_change')
     or (select changes->>'support_ticket' from public.admin_order_log where order_id = v_order and action = 'edit' order by id desc limit 1) <> 'TEST-0000001' then
    raise exception 'ticket edit not logged on the ticket and in the admin log';
  end if;

  -- Edits after delivery are silent even when alerts are asked for
  perform set_config('ration.silent', '', true);
  perform public.admin_update_order(v_order, '{"tip": 1600}'::jsonb, null, null, null, true);
  if coalesce(current_setting('ration.silent', true), '') <> 'on' then raise exception 'an edit after delivery should not alert anyone'; end if;

  -- Void a delivered real order: the register stays the same; then unvoid
  v_void := public.admin_void_order(v_order, 'test order');
  if exists (select 1 from public.orders where id = v_order) or exists (select 1 from public.order_items where order_id = v_order) then raise exception 'void left rows'; end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1
     or (select count(*) from public.stock_movements where reference = v_number) <> 1 then
    raise exception 'void of a real order moved the stock register';
  end if;
  if (select stock_returned or simulated from public.voided_orders where id = v_void) then raise exception 'real void flags wrong'; end if;
  perform public.admin_unvoid_order(v_void);
  if (select status from public.orders where id = v_order) <> 'delivered' or (select count(*) from public.order_items where order_id = v_order) <> 2
     or (select count(*) from public.order_events where order_id = v_order) < 2 or not exists (select 1 from public.payments where order_id = v_order) then
    raise exception 'unvoid did not restore the order';
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1 then raise exception 'unvoid moved the stock register'; end if;
  if exists (select 1 from public.voided_orders where id = v_void) then raise exception 'voided row left behind'; end if;
  if (select count(*) from public.admin_order_log where order_id = v_order and action in ('void', 'unvoid')) <> 2 then raise exception 'void/unvoid not logged'; end if;

  -- Support prepares an order change on a ticket; it happens only when an admin approves it
  r := public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod');
  v_order := (r->>'order_id')::uuid;
  v_number := r->>'order_number';
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  v_line := (select id from public.order_items where order_id = v_order and product_id = v_milk);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-0000002', v_user, v_order, 'missing_item', now() + interval '1 hour') returning id into v_ticket;
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900096')::text, true);
  begin
    perform public.support_propose_order_edit(v_ticket, jsonb_build_array(jsonb_build_object('item_id', v_line, 'quantity', 3)));
    raise exception 'expected INVALID_CHANGE';
  exception when others then
    if sqlerrm <> 'INVALID_CHANGE' then raise; end if;
  end;
  begin
    perform public.support_propose_order_edit(v_ticket, (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 0)) from public.order_items where order_id = v_order));
    raise exception 'expected ORDER_WOULD_BE_EMPTY';
  exception when others then
    if sqlerrm <> 'ORDER_WOULD_BE_EMPTY' then raise; end if;
  end;
  v_void := public.support_propose_order_edit(v_ticket, jsonb_build_array(jsonb_build_object('item_id', v_line, 'quantity', 1)), 'one milk missing');
  if (select quantity from public.order_items where id = v_line) <> 2 or (select status from public.support_tickets where id = v_ticket) <> 'waiting_approval' then
    raise exception 'a prepared change must wait for an admin';
  end if;
  begin
    perform public.support_propose_order_edit(v_ticket, jsonb_build_array(jsonb_build_object('item_id', v_line, 'quantity', 0)));
    raise exception 'expected EDIT_PENDING';
  exception when others then
    if sqlerrm <> 'EDIT_PENDING' then raise; end if;
  end;
  begin
    perform public.admin_decide_order_edit(v_void, true);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r0 := (select total from public.orders where id = v_order);
  perform public.admin_decide_order_edit(v_void, true, 'checked the photo');
  if (select quantity::text || '/' || original_quantity || '/' || change from public.order_items where id = v_line) <> '1/2/reduced'
     or (select total from public.orders where id = v_order) <> v_r0 - (select unit_price from public.order_items where id = v_line) then
    raise exception 'approved change not made: %', (select to_jsonb(i) from public.order_items i where id = v_line);
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1
     or not exists (select 1 from public.stock_movements where reference = v_number and kind = 'return' and quantity = 1 and note = 'Support ticket TEST-0000002') then
    raise exception 'approved change did not put the milk back naming the ticket';
  end if;
  -- the customer keeps seeing the order as placed; the ticket shows what changed
  if (select (x->>'quantity')::int from public.order_customer_copies c, jsonb_array_elements(c.snapshot->'items') x where c.order_id = v_order and (x->>'id')::uuid = v_line) <> 2
     or (select e->>'ticket_number' from public.order_customer_copies c, jsonb_array_elements(c.edits) e where c.order_id = v_order) <> 'TEST-0000002'
     or (select status from public.support_tickets where id = v_ticket) <> 'open'
     or (select status from public.support_order_edits where id = v_void) <> 'approved' then
    raise exception 'customer copy, ticket preview or ticket status wrong';
  end if;

  -- Simulations need the worker
  begin
    perform public.admin_start_simulation('{}'::jsonb);
    raise exception 'expected SIMULATOR_OFFLINE';
  exception when others then
    if sqlerrm <> 'SIMULATOR_OFFLINE' then raise; end if;
  end;
  perform public.sim_worker_heartbeat();
  if not (public.admin_settings_get()->>'simulator_online')::boolean then raise exception 'heartbeat not seen'; end if;
  begin
    perform public.admin_start_simulation(jsonb_build_object('user_id', v_user, 'address_id', v_addr, 'store_id', v_shop,
      'items', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'payment_method', 'cod',
      'speed', jsonb_build_object('mode', 'realistic'), 'delivery', jsonb_build_object('rider_id', v_rider)));
    raise exception 'expected INVALID_SPEED';
  exception when others then
    if sqlerrm <> 'INVALID_SPEED' then raise; end if;
  end;

  -- 10-minute order paid online, played at recorded times 20 minutes back, notifications off
  v_sim := public.admin_start_simulation(jsonb_build_object('user_id', v_user, 'address_id', v_addr, 'store_id', v_store,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'payment_method', 'upi', 'notify', false,
    'speed', jsonb_build_object('mode', 'instant'), 'ending', 'delivered', 'delivery', jsonb_build_object('by', 'ration', 'rider_id', v_rider)));
  perform public.sim_set_plan(v_sim, '[]'::jsonb);
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 0, 'action', 'create', 'at', v_t0 - interval '20 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 1, 'action', 'pay', 'at', v_t0 - interval '19 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 2, 'action', 'advance', 'at', v_t0 - interval '18 minutes', 'args', jsonb_build_object('status', 'accepted')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 3, 'action', 'assign', 'at', v_t0 - interval '17 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 4, 'action', 'advance', 'at', v_t0 - interval '16 minutes', 'args', jsonb_build_object('status', 'packing')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 5, 'action', 'advance', 'at', v_t0 - interval '12 minutes', 'args', jsonb_build_object('status', 'ready')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 6, 'action', 'advance', 'at', v_t0 - interval '10 minutes', 'args', jsonb_build_object('status', 'picked_up', 'actor', v_rider)));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 7, 'action', 'advance', 'at', v_t0 - interval '9 minutes', 'args', jsonb_build_object('status', 'out_for_delivery', 'actor', v_rider)));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 8, 'action', 'position', 'args', jsonb_build_object('lat', 12.974, 'lng', 77.599, 'heading', 90)));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 9, 'action', 'deliver', 'at', v_t0 - interval '2 minutes'));
  -- the same step again (worker restarted) does nothing
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 9, 'action', 'deliver', 'at', v_t0 - interval '2 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 10, 'action', 'finish', 'at', v_t0 - interval '2 minutes'));
  v_order := (select order_id from public.admin_simulations where id = v_sim);
  if (select status from public.admin_simulations where id = v_sim) <> 'done' then raise exception 'simulation not done'; end if;
  if (select status from public.orders where id = v_order) <> 'delivered' then raise exception 'simulated order not delivered'; end if;
  if (select created_at from public.orders where id = v_order) <> v_t0 - interval '20 minutes'
     or (select delivered_at from public.orders where id = v_order) <> v_t0 - interval '2 minutes' then
    raise exception 'simulated dates wrong';
  end if;
  if (select string_agg(status::text, ',' order by created_at, id) from public.order_events where order_id = v_order)
     <> 'pending_payment,placed,accepted,accepted,packing,ready,picked_up,out_for_delivery,delivered' then
    raise exception 'simulated timeline wrong: %', (select string_agg(status::text || '@' || created_at::text, ',' order by created_at, id) from public.order_events where order_id = v_order);
  end if;
  if (select max(created_at) from public.order_events where order_id = v_order) > now() then raise exception 'a date in the future'; end if;
  if (select provider || '/' || status from public.payments where order_id = v_order) <> 'razorpay/captured'
     or (select provider_payment_id from public.payments where order_id = v_order) !~ '^pay_[A-Za-z0-9]{14}$' then
    raise exception 'simulated online payment wrong: %', (select to_jsonb(p) from public.payments p where order_id = v_order);
  end if;
  -- the sale is in the register at its recorded time, the latest stock-in took the same quantity: count unchanged
  v_number := (select order_number from public.orders where id = v_order);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 then raise exception 'simulated sale changed the count'; end if;
  if (select quantity::text || '@' || created_at::text from public.stock_movements where reference = v_number and kind = 'sale')
     <> '-1@' || (v_t0 - interval '2 minutes')::text then
    raise exception 'sale line wrong: %', (select jsonb_agg(to_jsonb(m)) from public.stock_movements m where reference = v_number);
  end if;
  if (select count(*) from public.simulated_stock_offsets f join public.stock_movements i on i.id = f.influx_id
       where f.order_id = v_order and f.quantity = 1 and i.kind in ('opening', 'intake', 'transfer_in', 'count', 'adjustment') and i.created_at <= v_t0 - interval '2 minutes') <> 1 then
    raise exception 'sale not balanced on a stock-in line';
  end if;
  if (select quantity_after from public.stock_movements where store_id = v_store and product_id = v_milk order by created_at desc, id desc limit 1) <> v_q0 then
    raise exception 'register balance does not match the count';
  end if;
  if not exists (select 1 from public.simulated_orders where order_id = v_order and snapshot->'order'->>'status' = 'delivered') then raise exception 'simulated copy missing'; end if;
  if (select sim_until from public.rider_locations where rider_id = v_rider) is not null then raise exception 'rider lock not released'; end if;

  -- A rider's phone cannot move the rider while a simulation does
  update public.rider_locations set sim_until = now() + interval '5 minutes', lat = 12.5, lng = 77.5 where rider_id = v_rider;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_update_location(13.1, 77.1, null);
  if (select lat from public.rider_locations where rider_id = v_rider) <> 12.5 then raise exception 'phone overrode the simulated position'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.rider_locations set sim_until = null where rider_id = v_rider;

  -- B2B: the shop reduces a line, the customer accepts, delivered by the shop's own person; stock untouched
  perform public.sim_worker_heartbeat();
  v_sim := public.admin_start_simulation(jsonb_build_object('user_id', v_user, 'address_id', v_addr, 'store_id', v_shop,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3), jsonb_build_object('product_id', v_milk, 'quantity', 2)),
    'payment_method', 'cod', 'collect_via', 'upi', 'notify', false, 'skip_stock', true,  -- an old switch: ignored now
    'speed', jsonb_build_object('mode', 'instant'), 'ending', 'delivered', 'delivery', jsonb_build_object('by', 'shop', 'rider_id', v_rider)));
  perform public.sim_set_plan(v_sim, '[]'::jsonb);
  select quantity into v_dal_q0 from public.inventory where store_id = v_shop and product_id = v_dal;
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 0, 'action', 'create', 'at', v_t0 - interval '3 hours'));
  v_order := (select order_id from public.admin_simulations where id = v_sim);
  if (select status from public.orders where id = v_order) <> 'awaiting_confirmation' then raise exception 'b2b should wait for the shop: %', (select status from public.orders where id = v_order); end if;
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 1, 'action', 'propose', 'at', v_t0 - interval '170 minutes',
    'args', jsonb_build_object('reductions', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'note', 'Only 1 kg left')));
  if (select status from public.orders where id = v_order) <> 'awaiting_customer' then raise exception 'proposal not made'; end if;
  if (select respond_by from public.orders where id = v_order) <> v_t0 - interval '170 minutes' + interval '2 hours' then raise exception 'respond_by not at the recorded time'; end if;
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 2, 'action', 'respond', 'at', v_t0 - interval '160 minutes', 'args', jsonb_build_object('accept', true)));
  if (select status from public.orders where id = v_order) <> 'placed' then raise exception 'proposal not accepted'; end if;
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 3, 'action', 'advance', 'at', v_t0 - interval '150 minutes', 'args', jsonb_build_object('status', 'accepted')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 4, 'action', 'assign', 'at', v_t0 - interval '149 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 5, 'action', 'advance', 'at', v_t0 - interval '140 minutes', 'args', jsonb_build_object('status', 'packing')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 6, 'action', 'advance', 'at', v_t0 - interval '110 minutes', 'args', jsonb_build_object('status', 'ready')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 7, 'action', 'advance', 'at', v_t0 - interval '100 minutes', 'args', jsonb_build_object('status', 'picked_up', 'actor', v_rider)));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 8, 'action', 'advance', 'at', v_t0 - interval '98 minutes', 'args', jsonb_build_object('status', 'out_for_delivery', 'actor', v_rider)));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 9, 'action', 'deliver', 'at', v_t0 - interval '70 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 10, 'action', 'finish', 'at', v_t0 - interval '70 minutes'));
  if (select status from public.orders where id = v_order) <> 'delivered' then raise exception 'b2b simulation not delivered'; end if;
  if (select quantity from public.order_items where order_id = v_order and product_id = v_dal) <> 1
     or (select change from public.order_items where order_id = v_order and product_id = v_dal) <> 'reduced' then
    raise exception 'reduction not applied';
  end if;
  if (select collected_via from public.payments where order_id = v_order) <> 'upi' or (select collected_by from public.payments where order_id = v_order) <> v_rider
     or (select collected_at from public.payments where order_id = v_order) <> v_t0 - interval '70 minutes' then
    raise exception 'collection not recorded as the rider at the recorded time';
  end if;
  if (select quantity from public.inventory where store_id = v_shop and product_id = v_dal) <> v_dal_q0 then raise exception 'b2b simulation changed the count'; end if;
  if not exists (select 1 from public.stock_movements where reference = (select order_number from public.orders where id = v_order) and product_id = v_dal and kind = 'sale' and quantity = -1) then
    raise exception 'b2b simulated sale not in the register';
  end if;
  if (select quantity_after from public.stock_movements where store_id = v_shop and product_id = v_dal order by created_at desc, id desc limit 1) <> v_dal_q0 then
    raise exception 'shop register balance does not match the count';
  end if;

  -- Editing a delivered simulated order: dal 1 -> 0 (removed), the lines follow; the count never moves
  perform public.admin_update_order(v_order, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('id', (select id from public.order_items where order_id = v_order and product_id = v_milk), 'product_id', v_milk, 'quantity', 2)),
    null);
  if (select quantity from public.inventory where store_id = v_shop and product_id = v_dal) <> v_dal_q0 then raise exception 'simulated edit changed the count'; end if;
  if (select coalesce(sum(quantity), 0) from public.stock_movements where reference = (select order_number from public.orders where id = v_order) and product_id = v_dal) <> 0 then
    raise exception 'simulated edit did not return the dal line';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Cancelled by the store: reservation released, cancellation at the recorded time
  perform public.sim_worker_heartbeat();
  select reserved into v_r0 from public.inventory where store_id = v_store and product_id = v_dal;
  v_sim := public.admin_start_simulation(jsonb_build_object('user_id', v_user, 'address_id', v_addr, 'store_id', v_store,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'payment_method', 'card', 'notify', false,
    'speed', jsonb_build_object('mode', 'adjustable', 'factor', 20), 'ending', 'cancelled_by_store', 'delivery', jsonb_build_object('rider_id', v_rider)));
  perform public.sim_set_plan(v_sim, '[]'::jsonb);
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 0, 'action', 'create', 'at', v_t0 - interval '8 minutes'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 1, 'action', 'pay', 'at', v_t0 - interval '445 seconds'));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 2, 'action', 'advance', 'at', v_t0 - interval '7 minutes', 'args', jsonb_build_object('status', 'accepted')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 3, 'action', 'cancel', 'at', v_t0 - interval '5 minutes', 'args', jsonb_build_object('reason', 'Toor dal is out of stock')));
  perform public.sim_run_step(v_sim, jsonb_build_object('index', 4, 'action', 'finish', 'at', v_t0 - interval '5 minutes'));
  v_order := (select order_id from public.admin_simulations where id = v_sim);
  if (select status::text || '/' || cancel_reason from public.orders where id = v_order) <> 'cancelled/Toor dal is out of stock'
     or (select cancelled_at from public.orders where id = v_order) <> v_t0 - interval '5 minutes' then
    raise exception 'store cancellation wrong';
  end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_dal) <> v_r0 then raise exception 'cancellation kept the reservation'; end if;
  if (select status from public.payments where order_id = v_order) <> 'refunded'
     or not exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id
                     where p.order_id = v_order and r.status = 'processed' and r.provider_refund_id ~ '^rfnd_' and r.processed_at = v_t0 - interval '5 minutes') then
    raise exception 'refund of the cancelled paid order not processed: %', (select jsonb_agg(to_jsonb(r)) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_order);
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Remove every simulated order at once; the copies stay
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  select quantity into v_dal_q0 from public.inventory where store_id = v_shop and product_id = v_dal;
  select sum(quantity) into v_in_before from public.stock_movements where store_id = v_store and product_id = v_milk and kind in ('opening', 'intake', 'transfer_in', 'count', 'adjustment');
  if public.admin_void_simulated() <> 3 then raise exception 'expected 3 simulated orders voided'; end if;
  if exists (select 1 from public.orders o join public.simulated_orders s on s.order_id = o.id) then raise exception 'simulated orders still live'; end if;
  if (select count(*) from public.simulated_orders) <> 3 or (select count(*) from public.voided_orders where simulated) <> 3 then raise exception 'copies or voids missing'; end if;
  -- as if they never happened: no lines, stock-in lines back as they were, counts unchanged
  if exists (select 1 from public.stock_movements m join public.simulated_orders s on s.order_number = m.reference) or exists (select 1 from public.simulated_stock_offsets) then
    raise exception 'simulated stock lines left behind';
  end if;
  if (select sum(quantity) from public.stock_movements where store_id = v_store and product_id = v_milk and kind in ('opening', 'intake', 'transfer_in', 'count', 'adjustment')) <> v_in_before - 1 then
    raise exception 'stock-in line not restored';
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or (select quantity from public.inventory where store_id = v_shop and product_id = v_dal) <> v_dal_q0
     or (select quantity_after from public.stock_movements where store_id = v_store and product_id = v_milk order by created_at desc, id desc limit 1) <> v_q0 then
    raise exception 'voiding simulated orders moved stock';
  end if;
  -- bringing one back puts its balanced lines back
  v_void := (select v.id from public.voided_orders v join public.simulated_orders s on s.order_id = v.order_id where v.status = 'delivered' and v.store_id = v_store);
  v_order := public.admin_unvoid_order(v_void);
  if (select count(*) from public.stock_movements where reference = (select order_number from public.orders where id = v_order) and kind = 'sale' and quantity = -1
        and created_at = (select delivered_at from public.orders where id = v_order)) <> 1
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or (select quantity_after from public.stock_movements where store_id = v_store and product_id = v_milk order by created_at desc, id desc limit 1) <> v_q0 then
    raise exception 'restored simulated order not balanced';
  end if;
  if (select count(*) from public.voided_orders where not simulated) <> 0 then raise exception 'real voided list should be empty'; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  if has_function_privilege('authenticated', 'public.sim_run_step(uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.void_order_as_admin(uuid, uuid, text, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.create_order_as_admin(uuid, uuid, uuid, uuid, jsonb, public.payment_method, boolean, timestamptz, timestamptz, text, bigint, boolean, timestamptz, boolean, text, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.act_as(uuid)', 'execute') then
    raise exception 'internal admin and simulator functions must not be callable by authenticated';
  end if;
  raise notice 'admin orders OK';
end $$;
