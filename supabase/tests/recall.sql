-- A recall in one step, and the customers told (0195, recall build; next-level review point 221), and small refunds
-- in minutes, built and kept Off (point 216).
-- Recall: one delivery (its Influx ID) at a godown, sent on to two dark stores on transfer sheets (the arriving
-- batches name the delivery), another delivery the same day at a third store; orders at the stores that got it (one
-- returned in full). Stock > Recall finds it by Influx ID and by the delivery dates, blocks it everywhere through
-- admin_set_batch_status under the admin, blocks units that arrived since, tells each order once (Account > Messages,
-- kind recall) and opens one quality help request per order with the item on it.
-- Instant refunds: Off, nothing changes (no speed); On, a refund up to the amount set is instant with the fee, a bigger
-- one standard, a B2B order's as before; the worker gets the speed; a gateway's standard answer is recorded; the order
-- page's refund line and Reports > Margin carry it; logged in the settings log; a ready feature.
-- Runs after smoke.sql and the seeds; everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else '{"role":"authenticated"}' end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

-- ============================================================ Point 221: a recall in one step
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  p uuid;
  v_g uuid; v_s1 uuid; v_s2 uuid; v_s3 uuid;
  c1 uuid; c2 uuid; c3 uuid; c4 uuid;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid;
  n1 text; n2 text; n3 text; n4 text;
  v_influx text; v_root uuid;
  v_sheet uuid; v_line uuid; v_later uuid;
  v jsonb; v_recall uuid; v_b jsonb;
  v_ticket uuid;
  n integer;
begin
  if v_admin is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.any_hours', 'on', true);
  select pr.id into p from public.products pr
   where pr.is_active and pr.group_id is null and pr.owner_store_id is null and pr.cold_chain is null and not pr.is_basin
     -- one no earlier test took a delivery of (CI runs this after every other SQL test; a date pick finds intakes)
     and not exists (select 1 from public.stock_movements m where m.product_id = pr.id and m.kind = 'intake')
   order by pr.name, pr.id limit 1;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Recall Godown', 'RCG1', 'Depot', 23.60, 88.60, 5000, 'godown', '00:00', '00:00') returning id into v_g;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Recall Store One', 'RCS1', 'Market', 23.61, 88.61, 5000, 'dark_store', '00:00', '00:00') returning id into v_s1;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Recall Store Two', 'RCS2', 'Market', 23.62, 88.62, 5000, 'dark_store', '00:00', '00:00') returning id into v_s2;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Recall Store Three', 'RCS3', 'Market', 23.63, 88.63, 5000, 'dark_store', '00:00', '00:00') returning id into v_s3;
  insert into auth.users (phone) values ('919999919501') returning id into c1;
  insert into auth.users (phone) values ('919999919502') returning id into c2;
  insert into auth.users (phone) values ('919999919503') returning id into c3;
  insert into auth.users (phone) values ('919999919504') returning id into c4;
  update public.profiles set full_name = 'Recall Customer ' || right(phone, 1) where id in (c1, c2, c3, c4);

  perform pg_temp.act(v_admin);
  -- One supplier delivery at the godown (its own batch and Influx ID), and one the same day at store three.
  perform public.staff_record_stock(p_store_id => v_g, p_product_id => p, p_kind => 'intake', p_quantity => 30, p_reference => 'PO-RECALL-1', p_unit_cost => 4000);
  select m.influx_id, b.id into v_influx, v_root from public.stock_movements m join public.stock_batches b on b.source_movement_id = m.id
   where m.store_id = v_g and m.product_id = p and m.kind = 'intake' order by m.created_at desc limit 1;
  if v_influx is null then raise exception 'the delivery has no Influx ID'; end if;
  perform public.staff_record_stock(p_store_id => v_s3, p_product_id => p, p_kind => 'intake', p_quantity => 5, p_reference => 'PO-RECALL-2', p_unit_cost => 4000);
  -- Sent on to stores one and two: the arriving units make a batch that names the delivery.
  v_sheet := public.staff_send_transfer(v_g, v_s1, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 8)), 'recall test');
  select id into v_line from public.stock_transfer_lines where transfer_id = v_sheet;
  perform public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 8)));
  v_sheet := public.staff_send_transfer(v_g, v_s2, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 6)), 'recall test');
  select id into v_line from public.stock_transfer_lines where transfer_id = v_sheet;
  perform public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 6)));
  if (select count(*) from public.stock_batches where origin_batch_id = v_root and store_id in (v_s1, v_s2)) <> 2 then
    raise exception 'the units sent on do not name their delivery';
  end if;
  -- The "no batch" pool still works beside them.
  if public.stock_pool(v_s1, p) is null or public.stock_pool(v_s1, p) = (select id from public.stock_batches where origin_batch_id = v_root and store_id = v_s1) then
    raise exception 'the pool is mixed up with the delivery''s batch';
  end if;
  -- A third sheet still on the way to store two.
  v_later := public.staff_send_transfer(v_g, v_s2, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 4)), 'recall test later');

  -- Orders: c1 and c2 at store one, c3 at store two (sent back in full), c4 at store three (the other delivery).
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, delivered_at)
  values (c1, v_s1, '{"area": "Market"}', 'delivered', 'cod', 10000, 10000, 'ten_min', now()) returning id, order_number into o1, n1;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel)
  values (c2, v_s2, '{"area": "Market"}', 'out_for_delivery', 'cod', 10000, 10000, 'ten_min') returning id, order_number into o2, n2;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, delivered_at)
  values (c3, v_s2, '{"area": "Market"}', 'delivered', 'cod', 10000, 10000, 'ten_min', now()) returning id, order_number into o3, n3;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, delivered_at)
  values (c4, v_s3, '{"area": "Market"}', 'delivered', 'cod', 10000, 10000, 'ten_min', now()) returning id, order_number into o4, n4;
  insert into public.order_items (order_id, product_id, name, unit_label, mrp, unit_price, quantity, line_total)
  select o, p, (select name from public.products where id = p), (select unit_label from public.products where id = p), 5000, 5000, q, 5000 * q from (values (o1, 2), (o2, 1), (o3, 1), (o4, 2)) x (o, q);
  perform public.apply_stock_change(v_s1, p, -2, 'sale', n1, 'Order', null, true);
  perform public.apply_stock_change(v_s2, p, -1, 'sale', n2, 'Order', null, true);
  perform public.apply_stock_change(v_s2, p, -1, 'sale', n3, 'Order', null, true);
  perform public.apply_stock_change(v_s2, p, 1, 'return', n3, 'Returned', null, true);
  perform public.apply_stock_change(v_s3, p, -2, 'sale', n4, 'Order', null, true);

  -- ------------------------------------------------------------------ Who may, and what a pick must be
  perform pg_temp.act(c1);
  if pg_temp.refusal(format('select public.admin_recall_find(%L, %L)', p, v_influx)) <> 'FORBIDDEN' then raise exception 'a customer could look'; end if;
  if pg_temp.refusal(format('select public.admin_recall_block(%L, %L, null, null, %L)', p, v_influx, 'test')) <> 'FORBIDDEN' then raise exception 'a customer could block'; end if;
  perform pg_temp.act(v_admin);
  if pg_temp.refusal(format('select public.admin_recall_find(%L, null, null, null)', p)) <> 'BAD_PICK' then raise exception 'nothing picked'; end if;
  if pg_temp.refusal(format('select public.admin_recall_find(%L, %L, current_date, current_date)', p, v_influx)) <> 'BAD_PICK' then raise exception 'both picked'; end if;
  if pg_temp.refusal(format('select public.admin_recall_find(%L, null, current_date - 100, current_date)', p)) <> 'BAD_PICK' then raise exception '100 days'; end if;
  if pg_temp.refusal(format('select public.admin_recall_find(%L, %L)', gen_random_uuid(), v_influx)) <> 'NOT_FOUND' then raise exception 'no product'; end if;
  if (public.admin_recall_deliveries(p)->0->>'influx_id') is null
     or jsonb_array_length(public.admin_recall_deliveries(p)) < 2 then raise exception 'the product''s deliveries are not listed'; end if;

  -- ------------------------------------------------------------------ 1 and 3: by Influx ID (typed with hyphens), every store, every order
  v := public.admin_recall_find(p, regexp_replace(v_influx, '^(..)(....)', '\1-\2-'));
  if jsonb_array_length(v->'deliveries') <> 1 or (v->'deliveries'->0->>'influx_id') <> v_influx then raise exception 'by Influx ID: deliveries %', v->'deliveries'; end if;
  if (v->'totals'->>'stores')::int <> 3 or jsonb_array_length(v->'batches') <> 3
     or (select count(*) from jsonb_array_elements(v->'batches') b where (b->>'sent_on')::boolean) <> 2 then
    raise exception 'by Influx ID: the stock at every store %', v->'batches';
  end if;
  if (v->'totals'->>'in_sale')::int <> 30 - 8 - 6 - 4 + 8 - 2 + 6 - 2 + 1 then raise exception 'in sale %', v->'totals'; end if;
  if jsonb_array_length(v->'on_the_way') <> 1 or (v->'on_the_way'->0->>'units')::int <> 4 then raise exception 'on the way %', v->'on_the_way'; end if;
  if (select array_agg(x->>'order_number' order by x->>'order_number') from jsonb_array_elements(v->'orders') x) <> (select array_agg(z order by z) from unnest(array[n1, n2]) z) then
    raise exception 'by Influx ID: the orders (not the returned one, not the other delivery) %', v->'orders';
  end if;
  if (v->'orders'->0->>'phone') is null or (v->'orders'->0->>'customer') is null then raise exception 'the trace has no customer'; end if;
  -- By the delivery dates: both deliveries, store three's order too.
  v := public.admin_recall_find(p, null, core.ist_today(), core.ist_today());
  if jsonb_array_length(v->'deliveries') <> 2 or (v->'totals'->>'orders')::int <> 3 or (v->'totals'->>'stores')::int <> 4 then
    raise exception 'by dates: % deliveries, totals %', jsonb_array_length(v->'deliveries'), v->'totals';
  end if;

  -- ------------------------------------------------------------------ 2: block everywhere, under the admin
  if pg_temp.refusal(format('select public.admin_recall_block(%L, null, %L, %L, %L)', p, core.ist_today(), core.ist_today(), ' ')) <> 'REASON_REQUIRED' then raise exception 'no reason'; end if;
  if pg_temp.refusal(format('select public.admin_recall_block(%L, null, %L, %L, %L)', p, core.ist_today() - 30, core.ist_today() - 20, 'nothing then')) <> 'NOTHING_FOUND' then raise exception 'nothing found'; end if;
  v_recall := public.admin_recall_block(p, null, core.ist_today(), core.ist_today(), 'Supplier recall: foreign matter');
  if exists (select 1 from core.recall_set(p, null, core.ist_today(), core.ist_today()) s join public.stock_batches b on b.id = s.batch_id where b.status <> 'blocked') then
    raise exception 'a batch is still in sale';
  end if;
  if exists (select 1 from core.recall_set(p, null, core.ist_today(), core.ist_today()) s join public.stock_batches b on b.id = s.batch_id
              where b.status_by is distinct from v_admin or b.status_reason not like 'Recall RC%: Supplier recall: foreign matter') then
    raise exception 'the batches are not blocked under the admin with the reason';
  end if;
  if exists (select 1 from public.stock_movements m where m.product_id = p and m.store_id in (v_g, v_s1, v_s2, v_s3) and m.kind = 'outtake' and m.actor_id is distinct from v_admin) then
    raise exception 'the stock lines are not the admin''s';
  end if;
  v := public.admin_recall(v_recall);
  if (v->'totals'->>'in_sale')::int <> 0 or (v->'totals'->>'held')::int <> 30 - 4 - 2 - 2 + 1 + 5 - 2 or (v->'recall'->>'units_blocked')::int <> (v->'totals'->>'held')::int then
    raise exception 'after blocking: %, recall %', v->'totals', v->'recall';
  end if;
  if (select count(*) from public.recall_events where recall_id = v_recall and kind = 'blocked' and actor_id = v_admin) <> 1 then raise exception 'not logged'; end if;
  if (select inventory.quantity from public.inventory where store_id = v_s1 and product_id = p) <> 0 then raise exception 'store one still has it in stock'; end if;
  -- The sheet that was on the way arrives: Block the rest.
  select id into v_line from public.stock_transfer_lines where transfer_id = v_later;
  perform public.staff_confirm_transfer(v_later, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 4)));
  if (public.admin_recall(v_recall)->'totals'->>'in_sale')::int <> 4 then raise exception 'the units that arrived are not shown in sale'; end if;
  v := public.admin_recall_block_rest(v_recall);
  if (v->'totals'->>'in_sale')::int <> 0 then raise exception 'the rest is not blocked'; end if;
  if pg_temp.refusal(format('select public.admin_recall_block_rest(%L)', v_recall)) <> 'NOTHING_TO_BLOCK' then raise exception 'blocked twice'; end if;
  if (public.admin_recalls(10)->0->>'id')::uuid <> v_recall then raise exception 'the recalls list'; end if;

  -- ------------------------------------------------------------------ 4: Send, once per order
  v := public.admin_recall(v_recall);
  if (v->'message'->>'to_tell')::int <> 3 or (v->'message'->>'body') not like 'Please do not use %' then raise exception 'the message to send %', v->'message'; end if;
  v := public.admin_recall_send(v_recall);
  if (v->>'sent')::int <> 3 then raise exception 'sent %', v; end if;
  if (select count(*) from public.notify_sends where kind = 'recall' and order_id in (o1, o2, o4)) <> 3
     or exists (select 1 from public.notify_sends where kind = 'recall' and order_id = o3) then
    raise exception 'the messages are not kept for the right orders';
  end if;
  if not exists (select 1 from public.notify_sends where kind = 'recall' and order_id = o1 and user_id = c1 and body like '%#' || n1 || '%' and body like '%We will refund it%'
                    and opens->>'kind' = 'order') then
    raise exception 'the message does not name the order';
  end if;
  if exists (select 1 from public.notify_sends where kind = 'recall' and body ~ '91999991950') then raise exception 'a phone number in the message'; end if;
  if pg_temp.refusal(format('select public.admin_recall_send(%L)', v_recall)) <> 'NOTHING_TO_SEND' then raise exception 'told twice'; end if;
  perform pg_temp.act(c1);
  if not exists (select 1 from jsonb_array_elements(public.my_messages(null, 20)->'messages') m where m->>'kind' = 'recall') then
    raise exception 'the customer does not see it in Messages';
  end if;
  perform pg_temp.act(v_admin);

  -- ------------------------------------------------------------------ 5: a help request per order, for support's refund
  -- c2 already has an open quality request on the order: it is used.
  insert into public.support_tickets (ticket_number, user_id, order_id, category, source, first_response_due)
  values ('RTT' || floor(random() * 1e9)::bigint, c2, o2, 'quality', 'app', now() + interval '1 hour') returning id into v_ticket;
  v := public.admin_recall_tickets(v_recall);
  if (v->>'opened')::int <> 2 or (v->>'existing')::int <> 1 then raise exception 'tickets %', v; end if;
  if (select ticket_id from public.recall_orders where recall_id = v_recall and order_id = o2) <> v_ticket then raise exception 'the open request is not used'; end if;
  if (select count(*) from public.support_tickets t join public.support_ticket_items i on i.ticket_id = t.id
       where t.order_id in (o1, o2, o4) and t.category = 'quality') <> 3 then
    raise exception 'the recalled item is not on each request';
  end if;
  if not exists (select 1 from public.support_messages m join public.recall_orders r on r.ticket_id = m.ticket_id
                  where r.recall_id = v_recall and r.order_id = o1 and not m.internal and m.body like '%recalled for your safety%') then
    raise exception 'the customer''s line on the request';
  end if;
  if pg_temp.refusal(format('select public.admin_recall_tickets(%L)', v_recall)) <> 'NOTHING_TO_OPEN' then raise exception 'opened twice'; end if;
  v := public.admin_recall(v_recall);
  if exists (select 1 from jsonb_array_elements(v->'orders') x where x->>'ticket_number' is null or x->>'told_at' is null) then
    raise exception 'the orders do not show their message and request %', v->'orders';
  end if;
  if (select count(*) from jsonb_array_elements(v->'events')) <> 4 then raise exception 'the log %', v->'events'; end if;

  -- ------------------------------------------------------------------ Grants
  if has_function_privilege('anon', 'public.admin_recall_block(uuid, text, date, date, text)', 'execute')
     or has_function_privilege('authenticated', 'core.recall_set(uuid, text, date, date)', 'execute')
     or has_function_privilege('authenticated', 'core.transfer_arrive(uuid, uuid, integer, text, text)', 'execute') then
    raise exception 'grants';
  end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ Point 216: small refunds in minutes (kept Off)
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid;
  c uuid; b uuid;
  o uuid; ob uuid; v_n text;
  pay uuid; payb uuid;
  r0 uuid; r1 uuid; r2 uuid; rb uuid;
  v jsonb;
  v_speed text;
begin
  perform set_config('ration.any_hours', 'on', true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Refund Speed Store', 'RFS1', 'Market', 23.70, 88.70, 5000, 'dark_store', '00:00', '00:00') returning id into v_store;
  insert into auth.users (phone) values ('919999919511') returning id into c;
  insert into auth.users (phone) values ('919999919512') returning id into b;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, delivered_at)
  values (c, v_store, '{"area": "Market"}', 'delivered', 'upi', 100000, 100000, 'ten_min', now()) returning id, order_number into o, v_n;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, channel, delivered_at)
  values (b, v_store, '{"area": "Market"}', 'delivered', 'upi', 100000, 100000, 'b2b', now()) returning id into ob;
  -- A B2B order (its channel follows its shop when placed; set here without a shop's GSTIN).
  update public.orders set channel = 'b2b' where id = ob;
  if (select channel from public.orders where id = ob) <> 'b2b' then raise exception 'the shop''s order is not B2B'; end if;
  insert into public.payments (order_id, provider, method, amount, status, provider_payment_id, provider_order_id)
  values (o, 'cashfree', 'upi', 100000, 'captured', 'cf_pay_rs1', 'cf_order_rs1') returning id into pay;
  insert into public.payments (order_id, provider, method, amount, status, provider_payment_id, provider_order_id)
  values (ob, 'cashfree', 'upi', 100000, 'captured', 'cf_pay_rs2', 'cf_order_rs2') returning id into payb;

  -- Off (the start): nothing changes.
  if (select is_on from public.instant_refund_settings) then raise exception 'the rule starts On'; end if;
  insert into public.refunds (payment_id, amount, status, next_attempt_at) values (pay, 20000, 'pending', now() + interval '1 day') returning id into r0;
  if (select speed is not null or instant_fee is not null from public.refunds where id = r0) then raise exception 'Off: a refund got a speed'; end if;

  perform pg_temp.act(c);
  if pg_temp.refusal('select public.admin_set_instant_refunds(''{"is_on": true}'')') <> 'FORBIDDEN' then raise exception 'a customer could switch it'; end if;
  perform pg_temp.act(v_admin);
  if pg_temp.refusal('select public.admin_set_instant_refunds(''{"max_paise": 0}'')') <> 'BAD_SETTINGS' then raise exception 'a limit of 0'; end if;
  if pg_temp.refusal('select public.admin_set_instant_refunds(''{"fee_paise": "x"}'')') <> 'BAD_SETTINGS' then raise exception 'a fee in words'; end if;
  v := public.admin_set_instant_refunds('{"is_on": true, "fee_paise": 300}');
  if not (v->>'is_on')::boolean or (v->>'max_paise')::bigint <> 50000 or (v->>'fee_paise')::bigint <> 300 or v->>'updated_by_name' is null then raise exception 'On: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'instant_refunds') then raise exception 'not in the settings log'; end if;
  if not (public.admin_instant_refunds()->>'is_on')::boolean or (public.admin_instant_refunds()->>'sms_ready')::boolean then raise exception 'the card: On, its SMS not ready'; end if;

  -- On: up to ₹500 instant with the fee; above standard; a B2B order's as before.
  insert into public.refunds (payment_id, amount, status, next_attempt_at) values (pay, 50000, 'pending', now() - interval '1 minute') returning id into r1;
  insert into public.refunds (payment_id, amount, status, next_attempt_at) values (pay, 50001, 'pending', now() + interval '1 day') returning id into r2;
  insert into public.refunds (payment_id, amount, status, next_attempt_at) values (payb, 10000, 'pending', now() + interval '1 day') returning id into rb;
  if (select speed || '/' || instant_fee from public.refunds where id = r1) <> 'instant/300' then raise exception 'up to the amount: instant with the fee'; end if;
  if (select speed from public.refunds where id = r2) <> 'standard' or (select instant_fee from public.refunds where id = r2) is not null then raise exception 'above: standard'; end if;
  if (select speed from public.refunds where id = rb) is not null then raise exception 'B2B: as before'; end if;
  -- The worker gets the speed.
  select x.speed into v_speed from public.claim_due_refunds(10) x where x.refund_id = r1;
  if v_speed is distinct from 'instant' then raise exception 'the worker does not get the speed (%)', v_speed; end if;
  -- The order page's refund line says it.
  if not exists (select 1 from jsonb_array_elements(public.order_bill(o)->'after') a where a->>'speed' = 'instant') then raise exception 'the order page has no instant refund'; end if;
  -- Done at the gateway: a cost line in Reports > Margin.
  update public.refunds set status = 'processed', processed_at = now() where id = r1;
  v := public.report_admin_margin_report_core(core.ist_today(), core.ist_today(), v_store, null, null);
  if (v->'stores'->0->>'instant_refunds')::int <> 1 or (v->'stores'->0->>'instant_refund_fees')::bigint <> 300 then raise exception 'margin %', v->'stores'; end if;
  -- The gateway took an instant one at standard speed: recorded (no fee).
  if public.record_refund_speed(r1, 'instant') then raise exception 'only standard is recorded'; end if;
  if not public.record_refund_speed(r1, 'standard') then raise exception 'not recorded'; end if;
  if (select speed from public.refunds where id = r1) <> 'standard' or (select instant_fee from public.refunds where id = r1) is not null then raise exception 'still instant'; end if;
  if has_function_privilege('authenticated', 'public.record_refund_speed(uuid, text)', 'execute') then raise exception 'a person could change a speed'; end if;
  -- Off again: as before.
  perform public.admin_set_instant_refunds('{"is_on": false}');
  insert into public.refunds (payment_id, amount, status, next_attempt_at) values (pay, 100, 'pending', now() + interval '1 day') returning id into r0;
  if (select speed from public.refunds where id = r0) is not null then raise exception 'Off again: a speed'; end if;
  -- A ready feature on the "Built, waiting for you" card.
  if not exists (select 1 from core.setup_switches() s where s.key = 'instant_refund_settings.is_on' and s.feature) then raise exception 'not a ready feature'; end if;
  -- The two SMS texts are there, waiting for their DLT template IDs.
  if (select count(*) from public.sms_messages where kind in ('recall', 'refund_instant') and dlt_template_id is null) <> 2 then raise exception 'the SMS texts'; end if;
  perform pg_temp.act(null);
end $$;

rollback;
