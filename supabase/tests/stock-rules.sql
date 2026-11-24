-- Runs after the other tests. Stock rules (0052): Influx IDs on deliveries and opening lines (and
-- their backfill), the new kinds of stock line, failed deliveries (back in stock or lost, paid on
-- delivery, from the wallet or online; with and without a sale line), missing items (refund and
-- stock lines, the order unchanged), stock left (stock_lost / stock_found), the inward, outward and
-- net registers with their lists, the failed-deliveries report, the helper that changes a past
-- stock line, and that tickets no longer change orders.
\set ON_ERROR_STOP on

-- People with names, so the registers can show who did what.
update public.profiles set full_name = 'Asha Admin' where phone = '919999900099';
update public.profiles set full_name = 'Sunil Support' where phone = '919999900096';
update public.profiles set full_name = 'Store Sam' where phone = '919999900098';

-- 1. Influx IDs: every delivery and opening line, one batch each, on purchase-order receipts
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_dsx uuid := (select id from public.stores where code = 'DSX1');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_period text := to_char(now() at time zone 'Asia/Kolkata', 'YYMM');
  v_first public.stock_movements%rowtype;
  v_second public.stock_movements%rowtype;
  v_other uuid;
  v_supplier uuid;
  v_po uuid;
  v_res jsonb;
  v_rec jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 6, null, 'BILL-IN-1', 2500);
  select * into v_first from public.stock_movements where store_id = v_store and product_id = v_milk and kind = 'intake' order by created_at desc limit 1;
  if v_first.influx_id !~ ('^IN-RC01-' || v_period || '-[0-9]{4}$') then raise exception 'intake Influx ID wrong: %', v_first.influx_id; end if;
  if not exists (select 1 from public.stock_batches where source_movement_id = v_first.id and quantity_received = 6 and quantity_left = 6 and batch_code is null and expiry_date is null) then
    raise exception 'a delivery without a batch code should still get its own batch';
  end if;
  perform public.staff_record_stock(v_store, v_milk, 'intake', 4, null, 'BILL-IN-2', 2500, false, 'LOT-IN-2', current_date + 30);
  select * into v_second from public.stock_movements where store_id = v_store and product_id = v_milk and kind = 'intake' order by created_at desc limit 1;
  if split_part(v_second.influx_id, '-', 4)::int <> split_part(v_first.influx_id, '-', 4)::int + 1 then
    raise exception 'Influx IDs should count up per store and month: % then %', v_first.influx_id, v_second.influx_id;
  end if;
  if (select batch_code from public.stock_batches where source_movement_id = v_second.id) <> 'LOT-IN-2' then raise exception 'the delivery''s batch should carry its code'; end if;

  -- Other lines never have one, even when a writer tries
  perform public.staff_record_stock(v_store, v_milk, 'outtake', 1, 'Back to the supplier');
  if (select influx_id from public.stock_movements where store_id = v_store and product_id = v_milk order by created_at desc limit 1) is not null then
    raise exception 'an outtake must not get an Influx ID';
  end if;
  begin
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, influx_id) values (v_store, v_milk, 'damage', -1, 0, 'IN-FAKE-0000-0001');
    if (select influx_id from public.stock_movements where store_id = v_store and product_id = v_milk order by created_at desc limit 1) is not null then
      raise exception 'a damage line kept an Influx ID';
    end if;
    raise exception 'rollback';
  exception when others then
    if sqlerrm <> 'rollback' then raise; end if;
  end;

  -- An opening line (a new inventory row with stock) gets one, and its own batch
  select p.id into v_other from public.products p
   where p.owner_store_id is null and p.is_active and not exists (select 1 from public.stock_movements m where m.store_id = v_dsx and m.product_id = p.id)
     and not exists (select 1 from public.inventory i where i.store_id = v_dsx and i.product_id = p.id and (i.quantity <> 0 or i.reserved <> 0))
   order by p.id limit 1;
  delete from public.inventory where store_id = v_dsx and product_id = v_other;
  perform public.staff_set_stock(v_dsx, v_other, 7);
  if (select kind || '/' || coalesce(influx_id, '') from public.stock_movements where store_id = v_dsx and product_id = v_other) !~ ('^opening/IN-DSX1-' || v_period || '-[0-9]{4}$')
     or not exists (select 1 from public.stock_batches b join public.stock_movements m on m.id = b.source_movement_id
                     where m.store_id = v_dsx and m.product_id = v_other and b.quantity_left = 7) then
    raise exception 'opening line without an Influx ID or batch';
  end if;

  -- Purchase orders: the receipt names each delivery's Influx ID
  insert into public.suppliers (name, lead_time_days) values ('Influx Dairy', 1) returning id into v_supplier;
  v_po := public.admin_save_purchase_order(null, v_supplier, v_store, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 5, 'unit_price', 2400)));
  perform public.admin_set_purchase_order_status(v_po, 'sent');
  v_res := public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', (select id from public.purchase_order_lines where purchase_order_id = v_po), 'received', 5)), 'SUP-77');
  v_rec := public.admin_purchase_receipts(v_po);
  if v_res->'influx'->0->>'influx_id' !~ '^IN-RC01-' or v_rec->0->'lines'->0->>'influx_id' is distinct from v_res->'influx'->0->>'influx_id'
     or (v_rec->0->>'bill_reference') <> 'SUP-77' then
    raise exception 'receipt should name the delivery''s Influx ID: % / %', v_res, v_rec;
  end if;
  if (select count(*) from public.stock_movements where influx_id = v_res->'influx'->0->>'influx_id' and kind = 'intake' and reference like (select po_number from public.purchase_orders where id = v_po) || ' · bill SUP-77') <> 1 then
    raise exception 'the receipt''s Influx ID should be its stock line';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'Influx IDs on new lines OK';
end $$;

-- 2. Backfill: lines without an ID get one in date order, per store and month
do $$
declare
  v_store uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_n integer;
begin
  insert into public.stores (name, code, address, lat, lng) values ('Backfill Store', 'BF01', 'Test road', 12.0, 77.0) returning id into v_store;
  alter table public.stock_movements drop constraint stock_movements_influx_check;
  alter table public.stock_movements disable trigger stock_movements_influx;
  -- Written out of date order, as an old register would hold them
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at) values (v_store, v_dal, 'intake', 5, 15, '2026-09-10 10:00+05:30') returning id into v_b;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at) values (v_store, v_dal, 'opening', 10, 10, '2026-09-05 10:00+05:30') returning id into v_a;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at) values (v_store, v_dal, 'intake', 3, 18, '2026-10-01 09:00+05:30') returning id into v_c;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at) values (v_store, v_dal, 'outtake', -1, 17, '2026-10-02 09:00+05:30');
  alter table public.stock_movements enable trigger stock_movements_influx;
  v_n := core.backfill_influx_ids();
  if v_n <> 3 then raise exception 'backfill should number 3 lines, numbered %', v_n; end if;
  if (select influx_id from public.stock_movements where id = v_a) <> 'IN-BF01-2609-0001'
     or (select influx_id from public.stock_movements where id = v_b) <> 'IN-BF01-2609-0002'
     or (select influx_id from public.stock_movements where id = v_c) <> 'IN-BF01-2610-0001' then
    raise exception 'backfill not in date order: %', (select jsonb_object_agg(kind || created_at, influx_id) from public.stock_movements where store_id = v_store);
  end if;
  alter table public.stock_movements add constraint stock_movements_influx_check check ((influx_id is not null) = (kind in ('intake', 'opening')));
  -- The counter carries on after the backfill
  if core.next_influx_id(v_store, '2026-09-20 12:00+05:30') <> 'IN-BF01-2609-0003' then raise exception 'counter did not carry on'; end if;
  -- An ID already taken is skipped
  update core.influx_series set next_value = 1 where store_id = v_store and period = '2610';
  if core.next_influx_id(v_store, '2026-10-20 12:00+05:30') <> 'IN-BF01-2610-0002' then raise exception 'a taken ID should be skipped'; end if;
  delete from public.stores where id = v_store;  -- its lines were written by hand, without stock
  raise notice 'Influx backfill OK';
end $$;

-- 3. Failed deliveries: back in stock or lost; wallet, online and pay on delivery; with and without
-- a sale line; the report, the dashboard and profit by location
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_items jsonb;
  v_o uuid[] := '{}';
  v_o1 uuid; v_o2 uuid; v_o3 uuid; v_o4 uuid; v_o5 uuid;
  v_t uuid;
  v_total bigint;
  v_q0 integer;
  v_r0 integer;
  v_wallet bigint;
  v_res jsonb;
  v_ap uuid;
  v_rep jsonb;
  v_number text;
  v_placed jsonb;
  v_sale uuid;
  v_n integer := 0;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 20, null, 'BILL-FD', 2500);
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2));
  update public.profiles set wallet_balance = 100000 where id = v_user;

  -- A. Paid from the wallet; goods back in stock; only held (no sale line): nothing to write
  v_o1 := (public.place_order(v_user, v_store, v_addr, v_items, 'ration_wallet')->>'order_id')::uuid;
  perform public.advance_order(v_o1, 'out_for_delivery', v_admin, null);
  update public.orders set rider_id = v_rider where id = v_o1;
  select quantity, reserved into v_q0, v_r0 from public.inventory where store_id = v_store and product_id = v_milk;
  v_wallet := (select wallet_balance from public.profiles where id = v_user);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-FD-01', v_user, v_o1, 'other', now() + interval '1 hour') returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_failed_delivery(v_t, 'customer_away', 'back_in_stock');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_res := public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock', 'Called three times');
  v_ap := (v_res->>'approval_id')::uuid;
  if v_res->>'status' <> 'approval_required' or (select status from public.support_tickets where id = v_t) <> 'waiting_approval'
     or (select status from public.orders where id = v_o1) <> 'out_for_delivery' or (select kind from public.support_approvals where id = v_ap) <> 'failed_delivery' then
    raise exception 'a failed delivery must wait for an admin: %', v_res;
  end if;
  begin
    perform public.support_request_failed_delivery(v_t, 'customer_not_responding', 'lost');
    raise exception 'expected REQUEST_PENDING';
  exception when others then
    if sqlerrm <> 'REQUEST_PENDING' then raise; end if;
  end;
  begin
    perform public.support_decide_approval(v_ap, true);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true, null, 'Rider called from the gate');
  v_number := (select order_number from public.orders where id = v_o1);
  if (select status from public.orders where id = v_o1) <> 'cancelled'
     or (select reason || '/' || goods || '/' || refund_wallet || '/' || refund_online || '/' || requested_by || '/' || approved_by || '/' || rider_id || '/' || ticket_id
           from public.failed_deliveries where order_id = v_o1)
        <> format('customer_not_responding/back_in_stock/%s/0/%s/%s/%s/%s', (select total from public.orders where id = v_o1), v_agent, v_admin, v_rider, v_t) then
    raise exception 'failed delivery not recorded: %', (select to_jsonb(f) from public.failed_deliveries f where order_id = v_o1);
  end if;
  if (select wallet_balance from public.profiles where id = v_user) <> v_wallet + (select total from public.orders where id = v_o1) then raise exception 'wallet not refunded'; end if;
  if (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 || '/' || (v_r0 - 2)
     or exists (select 1 from public.stock_movements where reference = v_number) then
    raise exception 'held goods back in stock: the hold ends and no line is written';
  end if;
  if (select status from public.support_tickets where id = v_t) <> 'open' or (select status from public.support_approvals where id = v_ap) <> 'approved' then
    raise exception 'ticket or approval not updated';
  end if;
  if (select cancel_reason from public.orders where id = v_o1) <> 'Delivery failed: Customer not responding' then raise exception 'cancel reason wrong'; end if;
  v_o := v_o || v_o1;

  -- B. Pay on delivery; lost on the way; only held: a delivery_lost line takes the goods out
  v_o2 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'picked_up', v_admin, null);
  update public.orders set rider_id = v_rider where id = v_o2;
  select quantity, reserved into v_q0, v_r0 from public.inventory where store_id = v_store and product_id = v_milk;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-FD-02', v_user, v_o2, 'other', now() + interval '1 hour') returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ap := (public.support_request_failed_delivery(v_t, 'problem_on_the_way', 'lost', 'Bike accident, bag lost')->>'approval_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  v_number := (select order_number from public.orders where id = v_o2);
  if (select quantity || '/' || reserved from public.inventory where store_id = v_store and product_id = v_milk) <> (v_q0 - 2) || '/' || (v_r0 - 2)
     or (select count(*) from public.stock_movements where reference = v_number and kind = 'delivery_lost' and quantity = -2 and ticket_id = v_t) <> 1
     or not exists (select 1 from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id where m.reference = v_number and m.kind = 'delivery_lost')
     or (select refund_online + refund_wallet from public.failed_deliveries where order_id = v_o2) <> 0 then
    raise exception 'lost goods should leave stock in a delivery_lost line naming the order';
  end if;
  if (select details->'movement_ids' from public.support_approvals where id = v_ap) <> jsonb_build_array((select id from public.stock_movements where reference = v_number)::text) then
    raise exception 'the approval should keep the lines it wrote';
  end if;
  v_o := v_o || v_o2;

  -- C. Paid online; back in stock; the goods had already left stock (a sale line): failed_return
  -- puts them back in the batches they came from. An admin's own request is made at once.
  v_placed := public.place_order(v_user, v_store, v_addr, v_items, 'upi');
  v_o3 := (v_placed->>'order_id')::uuid;
  v_total := (v_placed->>'total')::bigint;
  perform public.attach_provider_order(v_o3, 'order_fd3');
  perform public.confirm_payment(v_o3, 'order_fd3', 'pay_fd3', 'upi', null, v_total);
  perform public.advance_order(v_o3, 'out_for_delivery', v_admin, null);
  v_number := (select order_number from public.orders where id = v_o3);
  perform public.set_stock_context('sale', v_number, null);
  update public.inventory set quantity = quantity - 2, reserved = greatest(0, reserved - 2) where store_id = v_store and product_id = v_milk;
  perform public.set_stock_context(null);
  v_sale := (select id from public.stock_movements where reference = v_number and kind = 'sale');
  select quantity, reserved into v_q0, v_r0 from public.inventory where store_id = v_store and product_id = v_milk;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-FD-03', v_user, v_o3, 'other', now() + interval '1 hour') returning id into v_t;
  v_res := public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock');
  if v_res->>'status' <> 'done' then raise exception 'an admin''s own request should be made at once: %', v_res; end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 2
     or (select count(*) from public.stock_movements where reference = v_number and kind = 'failed_return' and quantity = 2 and ticket_id = v_t) <> 1 then
    raise exception 'goods that left stock should come back in a failed_return line';
  end if;
  if exists (select a.batch_id from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id where m.reference = v_number and m.kind = 'failed_return'
             except select a.batch_id from public.batch_allocations a where a.movement_id = v_sale) then
    raise exception 'failed_return should go back to the batches the sale took from';
  end if;
  if (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o3 and r.amount = v_total) <> 1
     or (select refund_online || '/' || approved_by || '/' || requested_by from public.failed_deliveries where order_id = v_o3) <> v_total || '/' || v_admin || '/' || v_admin then
    raise exception 'online payment should be refunded through the queue';
  end if;
  v_o := v_o || v_o3;

  -- D. Paid online; lost; a sale line exists: it becomes the delivery_lost line
  v_placed := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1), jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi');
  v_o4 := (v_placed->>'order_id')::uuid;
  v_total := (v_placed->>'total')::bigint;
  perform public.attach_provider_order(v_o4, 'order_fd4');
  perform public.confirm_payment(v_o4, 'order_fd4', 'pay_fd4', 'upi', null, v_total);
  perform public.advance_order(v_o4, 'out_for_delivery', v_admin, null);
  update public.orders set rider_id = v_rider where id = v_o4;
  v_number := (select order_number from public.orders where id = v_o4);
  perform public.set_stock_context('sale', v_number, null);
  update public.inventory set quantity = quantity - 1, reserved = greatest(0, reserved - 1) where store_id = v_store and product_id = v_milk;
  perform public.set_stock_context(null);
  v_sale := (select id from public.stock_movements where reference = v_number and kind = 'sale');
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-FD-04', v_user, v_o4, 'other', now() + interval '1 hour') returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ap := (public.support_request_failed_delivery(v_t, 'problem_on_the_way', 'lost')->>'approval_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  if (select kind || '/' || ticket_id from public.stock_movements where id = v_sale) <> 'delivery_lost/' || v_t
     or exists (select 1 from public.stock_movements where reference = v_number and kind = 'sale')
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or (select count(*) from public.stock_movements where reference = v_number and kind = 'delivery_lost' and product_id = v_dal and quantity = -1) <> 1 then
    raise exception 'a sold line should become lost; held goods leave as lost';
  end if;
  if (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_o4 and r.amount = v_total) <> 1 then
    raise exception 'online payment not refunded';
  end if;
  v_o := v_o || v_o4;

  -- Refused: a delivered order, an order not yet out, a rejected request changes nothing
  v_o5 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-FD-05', v_user, v_o5, 'other', now() + interval '1 hour') returning id into v_t;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_failed_delivery(v_t, 'customer_not_responding', 'lost');
    raise exception 'expected NOT_OUT_FOR_DELIVERY';
  exception when others then
    if sqlerrm <> 'NOT_OUT_FOR_DELIVERY' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.advance_order(v_o5, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ap := (public.support_request_failed_delivery(v_t, 'customer_not_responding', 'lost')->>'approval_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, false, null, 'Customer answered; delivered on the second try');
  if (select status from public.orders where id = v_o5) <> 'out_for_delivery' or exists (select 1 from public.failed_deliveries where order_id = v_o5)
     or (select status from public.support_approvals where id = v_ap) <> 'rejected' or (select status from public.support_tickets where id = v_t) <> 'open' then
    raise exception 'a rejected request must change nothing';
  end if;
  perform public.advance_order(v_o5, 'delivered', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_failed_delivery(v_t, 'customer_not_responding', 'lost');
    raise exception 'expected NOT_OUT_FOR_DELIVERY';
  exception when others then
    if sqlerrm <> 'NOT_OUT_FOR_DELIVERY' then raise; end if;
  end;

  -- The report: counts, order value, refunds, reasons, per store and rider; lists as 0049
  begin
    perform public.admin_failed_deliveries((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_rep := public.admin_failed_deliveries((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date);
  if (v_rep->'totals'->>'orders')::int <> 4
     or (v_rep->'totals'->>'order_value')::bigint <> (select sum(total) from public.orders where id = any (v_o))
     or (v_rep->'totals'->>'refunds')::bigint <> (select sum(refund_online + refund_wallet) from public.failed_deliveries)
     or (v_rep->'totals'->>'lost')::int <> 2 or (v_rep->'totals'->>'lost_units')::int <> 4
     or (select (x->>'orders')::int from jsonb_array_elements(v_rep->'reasons') x where x->>'reason' = 'problem_on_the_way') <> 2
     or (select (x->>'orders')::int from jsonb_array_elements(v_rep->'stores') x where x->>'code' = 'RC01') <> 4
     or (select (x->>'orders')::int from jsonb_array_elements(v_rep->'riders') x where x->>'name' = 'Ravi Kumar') <> 3
     or jsonb_array_length(v_rep->'orders') <> 4 then
    raise exception 'failed deliveries report wrong: %', v_rep;
  end if;
  if (public.report_failed_deliveries_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, null, array[v_o1], null)->'totals'->>'orders')::int <> 3
     or (public.report_failed_deliveries_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, null, null, array[v_o1])->'totals'->>'orders')::int <> 1
     or public.report_failed_deliveries_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, null, null, null) <> v_rep then
    raise exception 'the core''s lists do not work';
  end if;
  if has_function_privilege('authenticated', 'public.report_failed_deliveries_core(date, date, uuid, uuid[], uuid[])', 'execute')
     or has_function_privilege('service_role', 'public.report_failed_deliveries_core(date, date, uuid, uuid[], uuid[])', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_failed_deliveries(date, date, uuid)', 'execute') then
    raise exception 'failed deliveries grants wrong';
  end if;
  -- Stats: served, no income
  if (public.staff_dashboard()->>'failed_today')::int <> 4
     or (public.staff_dashboard()->>'failed_value_today')::bigint <> (v_rep->'totals'->>'order_value')::bigint
     or (public.report_staff_dashboard_core(null, array[v_o1, v_o2], null)->>'failed_today')::int <> 2 then
    raise exception 'dashboard failed deliveries wrong: %', public.staff_dashboard();
  end if;
  if (select (x->>'served_no_income')::bigint from jsonb_array_elements(public.admin_margin_report((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date)->'stores') x where x->>'code' = 'RC01')
       <> (v_rep->'totals'->>'order_value')::bigint
     or (select (x->>'failed_orders')::int from jsonb_array_elements(public.admin_margin_report((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date)->'stores') x where x->>'code' = 'RC01') <> 4 then
    raise exception 'profit by location should show served, no income';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_stock_health(30, v_store)->'waste_by_reason') x where x->>'reason' = 'Lost in delivery' and (x->>'units')::int = 4) then
    raise exception 'stock health should count goods lost in delivery: %', public.admin_stock_health(30, v_store)->'waste_by_reason';
  end if;
  -- Staff of the location see the record; customers do not
  grant select on public.failed_deliveries to authenticated;
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900098')::text, true);
  perform set_config('role', 'authenticated', true);
  v_n := (select count(*) from public.failed_deliveries);
  perform set_config('role', 'postgres', true);
  if v_n <> 4 then raise exception 'store staff should see their location''s failed deliveries, saw %', v_n; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('role', 'authenticated', true);
  v_n := (select count(*) from public.failed_deliveries);
  perform set_config('role', 'postgres', true);
  if v_n <> 0 then raise exception 'customers must not read failed_deliveries'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'failed deliveries OK';
end $$;

-- 4. Missing items: the refund (with its limits) and missing_return lines; the order unchanged
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_o uuid;
  v_open uuid;
  v_t uuid;
  v_t2 uuid;
  v_line uuid;
  v_price bigint;
  v_total bigint;
  v_q0 integer;
  v_wallet bigint;
  v_ap uuid;
  v_number text;
  v_sale uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 3), jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o, 'delivered', v_admin, null);
  v_number := (select order_number from public.orders where id = v_o);
  v_line := (select id from public.order_items where order_id = v_o and product_id = v_milk);
  v_price := (select unit_price from public.order_items where id = v_line);
  v_total := (select total from public.orders where id = v_o);
  v_sale := (select id from public.stock_movements where reference = v_number and kind = 'sale' and product_id = v_milk);
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  v_wallet := (select wallet_balance from public.profiles where id = v_user);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-MI-01', v_user, v_o, 'missing_item', now() + interval '1 hour') returning id into v_t;

  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), 'original');
    raise exception 'expected ORIGINAL_NOT_AVAILABLE';
  exception when others then
    if sqlerrm <> 'ORIGINAL_NOT_AVAILABLE' then raise; end if;
  end;
  begin
    perform public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), 'manual');
    raise exception 'expected REFERENCE_REQUIRED';
  exception when others then
    if sqlerrm <> 'REFERENCE_REQUIRED' then raise; end if;
  end;
  begin
    perform public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 4)), 'wallet');
    raise exception 'expected ITEM_ALREADY_REFUNDED';
  exception when others then
    if sqlerrm <> 'ITEM_ALREADY_REFUNDED' then raise; end if;
  end;
  v_ap := (public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), 'wallet', 'Photo shows two packets')->>'approval_id')::uuid;
  if (select kind || '/' || amount || '/' || destination || '/' || status from public.support_approvals where id = v_ap) <> 'missing_items/' || v_price || '/wallet/pending'
     or exists (select 1 from public.stock_movements where reference = v_number and kind = 'missing_return') then
    raise exception 'missing items must wait for an admin';
  end if;
  begin
    perform public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), 'wallet');
    raise exception 'expected REQUEST_PENDING';
  exception when others then
    if sqlerrm <> 'REQUEST_PENDING' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.support_decide_approval(v_ap, true, v_price + 1);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.support_decide_approval(v_ap, true, null, 'Checked the photo');
  if (select wallet_balance from public.profiles where id = v_user) <> v_wallet + v_price
     or (select count(*) from public.support_refunds where ticket_id = v_t and amount = v_price and items = jsonb_build_array(jsonb_build_object('order_item_id', v_line::text, 'quantity', 1))) <> 1 then
    raise exception 'missing item not refunded: %', (select jsonb_agg(to_jsonb(r)) from public.support_refunds r where ticket_id = v_t);
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1
     or (select count(*) from public.stock_movements where reference = v_number and kind = 'missing_return' and quantity = 1 and product_id = v_milk and ticket_id = v_t) <> 1 then
    raise exception 'missing item should come back in a missing_return line naming the order';
  end if;
  if exists (select a.batch_id from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id where m.reference = v_number and m.kind = 'missing_return'
             except select a.batch_id from public.batch_allocations a where a.movement_id = v_sale) then
    raise exception 'missing_return should go back to the batches the sale took from';
  end if;
  if (select quantity from public.order_items where id = v_line) <> 3 or (select change from public.order_items where id = v_line) is not null
     or (select total || '/' || status from public.orders where id = v_o) <> v_total || '/delivered' or exists (select 1 from public.order_customer_copies where order_id = v_o) then
    raise exception 'the order itself must not change';
  end if;

  -- Limits across tickets: two more milk would be more than ordered; a second ticket may ask for one
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-MI-02', v_user, v_o, 'missing_item', now() + interval '1 hour') returning id into v_t2;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_missing_items(v_t2, jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 3)), 'wallet');
    raise exception 'expected ITEM_ALREADY_REFUNDED';
  exception when others then
    if sqlerrm <> 'ITEM_ALREADY_REFUNDED' then raise; end if;
  end;
  -- An order not delivered yet
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_open := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.support_tickets set order_id = v_open where id = v_t2;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_missing_items(v_t2, jsonb_build_array(jsonb_build_object('order_item_id', (select id from public.order_items where order_id = v_open), 'quantity', 1)), 'wallet');
    raise exception 'expected NOT_DELIVERED';
  exception when others then
    if sqlerrm <> 'NOT_DELIVERED' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.cancel_order(v_open, v_admin, 'test', false);
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'missing items OK';
end $$;

-- 5. Stock left: store staff raise it, support enters it, an admin approves: stock_lost / stock_found
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_t uuid;
  v_seen integer;
  v_ap uuid;
  v_number text;
  v_line public.stock_register_line;
begin
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v_t := public.create_store_ticket(v_store, 'stock_wrong', 'Milk on the shelf does not match the screen');
  v_number := (select ticket_number from public.support_tickets where id = v_t);
  update public.support_tickets set assignee_id = null where id = v_t;
  v_seen := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);

  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.support_request_stock_left(v_t, v_milk, v_seen - 3, 'Counted');
    raise exception 'expected NOT_ASSIGNED';
  exception when others then
    if sqlerrm <> 'NOT_ASSIGNED' then raise; end if;
  end;
  update public.support_tickets set assignee_id = v_agent where id = v_t;
  begin
    perform public.support_stock_change(v_t, v_milk, 'count', v_seen - 3, 'Counted');
    raise exception 'expected USE_STOCK_LEFT';
  exception when others then
    if sqlerrm <> 'USE_STOCK_LEFT' then raise; end if;
  end;
  begin
    perform public.support_request_stock_left(v_t, v_milk, v_seen, 'Counted');
    raise exception 'expected COUNT_MATCHES';
  exception when others then
    if sqlerrm <> 'COUNT_MATCHES' then raise; end if;
  end;
  begin
    perform public.support_request_stock_left(v_t, v_milk, v_seen - 3, null);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_ap := (public.support_request_stock_left(v_t, v_milk, v_seen - 3, 'Three packets short on the shelf')->>'approval_id')::uuid;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_seen
     or (select status from public.support_tickets where id = v_t) <> 'waiting_approval' then
    raise exception 'stock left must wait for an admin';
  end if;
  begin
    perform public.support_request_stock_left(v_t, v_milk, v_seen - 2, 'again');
    raise exception 'expected REQUEST_PENDING';
  exception when others then
    if sqlerrm <> 'REQUEST_PENDING' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_seen - 3
     or (select count(*) from public.stock_movements where reference = v_number and kind = 'stock_lost' and quantity = -3 and ticket_id = v_t) <> 1 then
    raise exception 'stock left should be recorded as stock_lost naming the ticket';
  end if;
  -- Found: more on the shelf than the register says
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ap := (public.support_request_stock_left(v_t, v_milk, v_seen, 'Found three behind the crates')->>'approval_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  if (select count(*) from public.stock_movements where reference = v_number and kind = 'stock_found' and quantity = 3 and ticket_id = v_t) <> 1
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_seen then
    raise exception 'stock_found not recorded';
  end if;
  -- The register names the ticket and the people
  select * into v_line from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) r where r.kind = 'stock_found';
  if v_line.ticket_number <> v_number or v_line.raised_by <> 'Store Sam' or v_line.entered_by <> 'Sunil Support' or v_line.approved_by <> 'Asha Admin' then
    raise exception 'register should name the ticket and people: %', to_jsonb(v_line);
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'stock left OK';
end $$;

-- 6. The registers: inward, outward, net (with the red flag), the lists, who may read them
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_partner uuid := (select user_id from public.store_members where store_id = (select id from public.stores where code = 'RTS1') and role in ('owner', 'staff') limit 1);
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_o uuid := (select order_id from public.support_tickets where ticket_number = 'TEST-MI-01');
  v_number text;
  v_intake public.stock_movements%rowtype;
  v_net public.stock_net_line;
  v_net2 public.stock_net_line;
  v_kinds text[];
  v_n integer;
  v_shown integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_number := (select order_number from public.orders where id = v_o);
  select * into v_intake from public.stock_movements where store_id = v_store and product_id = v_milk and reference = 'BILL-IN-1';
  -- Inward: deliveries (Influx ID, supplier, bill / PO, cost), returns of every kind, found stock
  select array_agg(distinct kind order by kind) into v_kinds from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk);
  if not v_kinds @> array['failed_return', 'intake', 'missing_return', 'stock_found'] or exists (select 1 from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) where quantity <= 0) then
    raise exception 'inward register kinds wrong: %', v_kinds;
  end if;
  if not exists (select 1 from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) r
                  where r.kind = 'intake' and r.supplier = 'Influx Dairy' and r.bill = 'SUP-77' and r.po_number like 'PO%' and r.unit_cost = 2400 and r.influx_id like 'IN-RC01-%')
     or not exists (select 1 from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) r where r.kind = 'missing_return' and r.order_number = v_number and r.ticket_number = 'TEST-MI-01') then
    raise exception 'inward register details wrong';
  end if;
  -- Outward: sales with the order number and the deliveries they were taken from
  select array_agg(distinct kind order by kind) into v_kinds from public.stock_outward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk);
  if not v_kinds @> array['delivery_lost', 'outtake', 'sale', 'stock_lost'] or exists (select 1 from public.stock_outward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) where quantity >= 0) then
    raise exception 'outward register kinds wrong: %', v_kinds;
  end if;
  if not exists (select 1 from public.stock_outward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk) r
                  where r.kind = 'sale' and r.order_number = v_number and r.order_id = v_o and cardinality(r.taken_from) > 0
                    and exists (select 1 from public.stock_movements m where m.influx_id = any (r.taken_from) and m.store_id = v_store and m.kind in ('intake', 'opening'))) then
    raise exception 'sale lines should name the order and the deliveries they were taken from';
  end if;
  -- Net: opening + in - out = closing = the stock held
  select * into v_net from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk);
  if v_net.opening + v_net.inward - v_net.outward <> v_net.closing or v_net.closing <> (select quantity from public.inventory where store_id = v_store and product_id = v_milk)
     or v_net.held <> v_net.closing or not v_net.matches then
    raise exception 'net register wrong: %', to_jsonb(v_net);
  end if;
  if exists (select 1 from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null) where not matches) then
    raise exception 'every item at the location should add up: %', (select jsonb_agg(to_jsonb(x)) from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null) x where not matches);
  end if;
  -- The red flag: stock held that the register does not explain
  perform set_config('ration.stock_restate', 'on', true);
  update public.inventory set quantity = quantity + 1 where store_id = v_store and product_id = v_milk;
  perform set_config('ration.stock_restate', '', true);
  select * into v_net2 from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk);
  if v_net2.matches or v_net2.held <> v_net.held + 1 or v_net2.closing <> v_net.closing then raise exception 'the mismatch should be flagged: %', to_jsonb(v_net2); end if;
  perform set_config('ration.stock_restate', 'on', true);
  update public.inventory set quantity = quantity - 1 where store_id = v_store and product_id = v_milk;
  perform set_config('ration.stock_restate', '', true);
  -- A past period: the stock held then is the last line before its end
  select * into v_net2 from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date - 30, (now() at time zone 'Asia/Kolkata')::date - 1, v_store, v_milk);
  if v_net2.store_id is not null and (v_net2.inward <> 0 or v_net2.outward <> 0 or not v_net2.matches) then raise exception 'past period wrong: %', to_jsonb(v_net2); end if;

  -- The lists: an order's lines hidden; a delivery shown with less
  if exists (select 1 from public.report_stock_outward_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, array[v_o], null) where order_number = v_number)
     or exists (select 1 from public.report_stock_inward_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, array[v_o], null) where order_number = v_number) then
    raise exception 'p_exclude_orders should hide the order''s lines';
  end if;
  select * into v_net2 from public.report_stock_net_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, array[v_o], null);
  -- The order took 3 and 1 came back as missing: 2 more on the hidden books, held the same way
  if v_net2.closing <> v_net.closing + 2 or v_net2.held <> v_net.held + 2 or not v_net2.matches or v_net2.outward <> v_net.outward - 3 then
    raise exception 'net register with an order hidden wrong: % vs %', to_jsonb(v_net2), to_jsonb(v_net);
  end if;
  select quantity into v_shown from public.report_stock_inward_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, null,
                                                                    jsonb_build_array(jsonb_build_object('movement_id', v_intake.id, 'quantity', 2))) where movement_id = v_intake.id;
  if v_shown <> 4 then raise exception 'p_adjust should take 2 off the delivery, shows %', v_shown; end if;
  if exists (select 1 from public.report_stock_inward_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, null,
                                                           jsonb_build_array(jsonb_build_object('movement_id', v_intake.id, 'quantity', 6))) where movement_id = v_intake.id) then
    raise exception 'a delivery adjusted to 0 should be hidden';
  end if;
  select * into v_net2 from public.report_stock_net_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk, null, jsonb_build_array(jsonb_build_object('movement_id', v_intake.id, 'quantity', 2)));
  if v_net2.inward <> v_net.inward - 2 or v_net2.closing <> v_net.closing - 2 or v_net2.held <> v_net.held - 2 or not v_net2.matches then
    raise exception 'net register with an adjustment wrong: %', to_jsonb(v_net2);
  end if;
  -- With no lists the cores equal the public functions
  if (select count(*) from (select * from public.report_stock_inward_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null, null, null)
                            except select * from public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null)) x) <> 0 then
    raise exception 'core and public inward register differ';
  end if;

  -- Who may read: support and admins; a shop's people at their shop only; nobody runs a core
  begin
    perform public.stock_inward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date - 1, v_store, null);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  foreach v_n in array array[1, 2] loop
    perform set_config('request.jwt.claim.sub', (case v_n when 1 then v_user else v_staff end)::text, true);
    begin
      perform public.stock_outward_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;
  if v_partner is not null then
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, (select id from public.stores where code = 'RTS1'), null);
    begin
      perform public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then raise; end if;
    end;
  end if;
  if has_function_privilege('authenticated', 'public.report_stock_inward_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_outward_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_net_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.report_stock_lines_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute')
     or has_function_privilege('anon', 'public.stock_inward_register(date, date, uuid, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.stock_net_register(date, date, uuid, uuid)', 'execute') then
    raise exception 'register grants wrong';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'registers OK';
end $$;

-- 7. Changing a past stock line (the database owner only): what Console 2 and the test system do
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_hlt uuid := (select id from public.stores where code = 'HLT01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_p1 uuid;
  v_p2 uuid;
  v_o uuid := (select order_id from public.support_tickets where ticket_number = 'TEST-MI-01');
  v_in public.stock_movements%rowtype;
  v_sale public.stock_movements%rowtype;
  v_out uuid;
  v_q0 integer;
  v_later integer;
  v_sum0 bigint;
  v_res jsonb;
  v_a uuid;
  v_b uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Console 2: a delivered order's quantity added to the latest delivery before its sale
  select * into v_in from public.stock_movements where store_id = v_store and product_id = v_milk and reference = 'BILL-IN-1';
  v_q0 := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);
  select count(*), sum(quantity_after) into v_later, v_sum0 from public.stock_movements where store_id = v_store and product_id = v_milk and created_at > v_in.created_at;
  v_res := core.stock_line_set_quantity(v_in.id, v_in.quantity + 3);
  if (select quantity from public.stock_movements where id = v_in.id) <> v_in.quantity + 3
     or (select quantity_after from public.stock_movements where id = v_in.id) <> v_in.quantity_after + 3
     or (select sum(quantity_after) from public.stock_movements where store_id = v_store and product_id = v_milk and created_at > v_in.created_at) <> v_sum0 + 3 * v_later
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 3
     or (select quantity_received from public.stock_batches where source_movement_id = v_in.id) <> 9
     or (v_res->>'later_lines')::int <> v_later
     or (select influx_id from public.stock_movements where id = v_in.id) <> v_in.influx_id
     or exists (select 1 from public.stock_movements where store_id = v_store and product_id = v_milk and created_at > now() - interval '1 second' and kind = 'adjustment') then
    raise exception 'raising a past delivery did not carry through: %', v_res;
  end if;
  if not (select matches from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk)) then raise exception 'the register should still add up'; end if;

  -- The test system: a delivered order's sale changed at the original line
  select * into v_sale from public.stock_movements where reference = (select order_number from public.orders where id = v_o) and kind = 'sale' and product_id = v_milk;
  v_q0 := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);
  perform core.stock_line_set_quantity(v_sale.id, -1);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 2
     or (select sum(quantity) from public.batch_allocations where movement_id = v_sale.id) <> -1 then
    raise exception 'a smaller sale should give units back to its batches';
  end if;
  perform core.stock_line_set_quantity(v_sale.id, -3);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or (select sum(quantity) from public.batch_allocations where movement_id = v_sale.id) <> -3 then
    raise exception 'a bigger sale should take units from batches again';
  end if;
  -- 0 removes a line
  v_out := (select id from public.stock_movements where store_id = v_store and product_id = v_milk and kind = 'outtake' and note = 'Back to the supplier');
  perform core.stock_line_set_quantity(v_out, 0);
  if exists (select 1 from public.stock_movements where id = v_out) or exists (select 1 from public.batch_allocations where movement_id = v_out)
     or (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1 then
    raise exception 'setting a line to 0 should remove it';
  end if;
  if not (select matches from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk)) then raise exception 'the register should still add up after the changes'; end if;

  -- Refused: a change of direction, a balance below 0, units already gone out
  begin
    perform core.stock_line_set_quantity(v_in.id, -1);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  select i.product_id into v_p1 from public.inventory i where i.store_id = v_hlt and i.quantity = 0 order by i.product_id limit 1;
  select i.product_id into v_p2 from public.inventory i where i.store_id = v_hlt and i.quantity = 0 and i.product_id <> v_p1 order by i.product_id limit 1;
  perform public.staff_record_stock(v_hlt, v_p1, 'intake', 2, null, 'B1');
  perform public.staff_record_stock(v_hlt, v_p1, 'outtake', 2, 'gone');
  begin
    perform core.stock_line_set_quantity((select id from public.stock_movements where store_id = v_hlt and product_id = v_p1 and kind = 'intake'), 1);
    raise exception 'expected STOCK_WOULD_GO_NEGATIVE';
  exception when others then
    if sqlerrm <> 'STOCK_WOULD_GO_NEGATIVE' then raise; end if;
  end;
  perform public.staff_record_stock(v_hlt, v_p2, 'intake', 2, null, 'B-A');
  v_a := (select id from public.stock_movements where store_id = v_hlt and product_id = v_p2 and reference = 'B-A');
  perform public.staff_record_stock(v_hlt, v_p2, 'intake', 2, null, 'B-B');
  v_b := (select id from public.stock_movements where store_id = v_hlt and product_id = v_p2 and reference = 'B-B');
  perform public.staff_record_stock(v_hlt, v_p2, 'outtake', 2, 'oldest first');
  if (select quantity_left from public.stock_batches where source_movement_id = v_a) <> 0 then raise exception 'the oldest delivery should go out first'; end if;
  begin
    perform core.stock_line_set_quantity(v_a, 1);
    raise exception 'expected BATCH_USED';
  exception when others then
    if sqlerrm <> 'BATCH_USED' then raise; end if;
  end;
  perform core.stock_line_set_quantity(v_b, 1);
  if (select quantity_received || '/' || quantity_left from public.stock_batches where source_movement_id = v_b) <> '1/1'
     or (select quantity from public.inventory where store_id = v_hlt and product_id = v_p2) <> 1 then
    raise exception 'a delivery not yet used should shrink';
  end if;
  if has_function_privilege('authenticated', 'core.stock_line_set_quantity(uuid, integer)', 'execute')
     or has_function_privilege('service_role', 'core.stock_line_set_quantity(uuid, integer)', 'execute')
     or has_function_privilege('anon', 'core.stock_line_set_quantity(uuid, integer)', 'execute')
     or has_function_privilege('service_role', 'core.next_influx_id(uuid, timestamptz)', 'execute') then
    raise exception 'only the database owner may change past lines or take Influx numbers';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'changing a past stock line OK';
end $$;

-- 7b. Inserting a stock line in the past (the database owner only): the test system's restore of a
-- voided delivered order puts its sale back at its original time
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_hlt uuid := (select id from public.stores where code = 'HLT01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_o uuid := (select order_id from public.support_tickets where ticket_number = 'TEST-MI-01');
  v_sale public.stock_movements%rowtype;
  v_q0 integer;
  v_sum0 bigint;
  v_later integer;
  v_res jsonb;
  v_p uuid;
  v_in uuid;
  v_batch uuid;
begin
  -- Void (the line goes), then restore (the line comes back at its time): everything as before
  select * into v_sale from public.stock_movements where reference = (select order_number from public.orders where id = v_o) and kind = 'sale' and product_id = v_milk;
  v_q0 := (select quantity from public.inventory where store_id = v_store and product_id = v_milk);
  select count(*), sum(quantity_after) into v_later, v_sum0 from public.stock_movements where store_id = v_store and product_id = v_milk and created_at > v_sale.created_at;
  perform core.stock_line_set_quantity(v_sale.id, 0);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 - v_sale.quantity then raise exception 'void should give the units back'; end if;
  v_res := core.stock_line_insert_at(v_store, v_milk, 'sale', v_sale.quantity, v_sale.created_at, v_sale.reference, null, v_admin);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0
     or (select sum(quantity_after) from public.stock_movements where store_id = v_store and product_id = v_milk and created_at > v_sale.created_at) <> v_sum0
     or (select quantity_after || '/' || kind || '/' || created_at || '/' || actor_id from public.stock_movements where id = (v_res->>'movement_id')::uuid)
        <> v_sale.quantity_after || '/sale/' || v_sale.created_at || '/' || v_admin
     or (select sum(quantity) from public.batch_allocations where movement_id = (v_res->>'movement_id')::uuid) <> v_sale.quantity
     or (v_res->>'later_lines')::int <> v_later or v_res->>'influx_id' is not null then
    raise exception 'restored sale does not put everything back: %', v_res;
  end if;
  if not (select matches from public.stock_net_register((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_store, v_milk)) then raise exception 'the register should add up after the restore'; end if;

  -- A delivery in the past: its Influx ID for that month, its own batch received then
  select i.product_id into v_p from public.inventory i
   where i.store_id = v_hlt and i.quantity = 0 and not exists (select 1 from public.stock_movements m where m.store_id = v_hlt and m.product_id = i.product_id)
   order by i.product_id limit 1;
  v_res := core.stock_line_insert_at(v_hlt, v_p, 'intake', 5, '2026-09-15 10:00+05:30', 'OLD-BILL', null, v_admin, 1500, null, 'LOT-OLD', current_date + 90);
  v_in := (v_res->>'movement_id')::uuid;
  select id into v_batch from public.stock_batches where source_movement_id = v_in;
  if v_res->>'influx_id' !~ '^IN-HLT01-2609-[0-9]{4}$'
     or (select batch_code || '/' || quantity_received || '/' || quantity_left || '/' || received_at from public.stock_batches where id = v_batch)
        <> 'LOT-OLD/5/5/' || '2026-09-15 10:00+05:30'::timestamptz
     or (select quantity from public.inventory where store_id = v_hlt and product_id = v_p) <> 5 then
    raise exception 'past delivery wrong: %', v_res;
  end if;
  -- Out after it: first to expire from what was there then; named batches; later lines follow
  perform core.stock_line_insert_at(v_hlt, v_p, 'outtake', -2, '2026-09-20 10:00+05:30', null, 'to supplier', v_admin);
  perform core.stock_line_insert_at(v_hlt, v_p, 'damage', -1, '2026-09-22 10:00+05:30', null, 'torn', v_admin, null, jsonb_build_array(jsonb_build_object('batch_id', v_batch, 'quantity', 1)));
  perform core.stock_line_insert_at(v_hlt, v_p, 'intake', 1, '2026-09-18 10:00+05:30', 'OLD-BILL-2', null, v_admin);
  if (select string_agg(kind || ':' || quantity || ':' || quantity_after, ',' order by created_at) from public.stock_movements where store_id = v_hlt and product_id = v_p)
       <> 'intake:5:5,intake:1:6,outtake:-2:4,damage:-1:3'
     or (select quantity from public.inventory where store_id = v_hlt and product_id = v_p) <> 3
     or (select quantity_left from public.stock_batches where id = v_batch) <> 2
     or (select influx_id from public.stock_movements where store_id = v_hlt and product_id = v_p and reference = 'OLD-BILL-2') !~ '^IN-HLT01-2609-' then
    raise exception 'past lines did not carry through: %', (select string_agg(kind || ':' || quantity || ':' || quantity_after, ',' order by created_at) from public.stock_movements where store_id = v_hlt and product_id = v_p);
  end if;
  -- Refused: a balance below 0 then or later, a time in the future, a line of 0, batches that do not add up
  begin
    perform core.stock_line_insert_at(v_hlt, v_p, 'outtake', -6, '2026-09-19 10:00+05:30');
    raise exception 'expected STOCK_WOULD_GO_NEGATIVE';
  exception when others then
    if sqlerrm <> 'STOCK_WOULD_GO_NEGATIVE' then raise; end if;
  end;
  begin
    perform core.stock_line_insert_at(v_hlt, v_p, 'outtake', -4, '2026-09-16 10:00+05:30');  -- fine then, but takes a later line below 0
    raise exception 'expected STOCK_WOULD_GO_NEGATIVE';
  exception when others then
    if sqlerrm <> 'STOCK_WOULD_GO_NEGATIVE' then raise; end if;
  end;
  begin
    perform core.stock_line_insert_at(v_hlt, v_p, 'outtake', -1, now() + interval '1 hour');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform core.stock_line_insert_at(v_hlt, v_p, 'outtake', -2, '2026-09-25 10:00+05:30', null, null, null, null, jsonb_build_array(jsonb_build_object('batch_id', v_batch, 'quantity', 1)));
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  if has_function_privilege('authenticated', 'core.stock_line_insert_at(uuid, uuid, text, integer, timestamptz, text, text, uuid, bigint, jsonb, text, date, uuid, text)', 'execute')
     or has_function_privilege('service_role', 'core.stock_line_insert_at(uuid, uuid, text, integer, timestamptz, text, text, uuid, bigint, jsonb, text, date, uuid, text)', 'execute')
     or has_function_privilege('anon', 'core.stock_line_insert_at(uuid, uuid, text, integer, timestamptz, text, text, uuid, bigint, jsonb, text, date, uuid, text)', 'execute') then
    raise exception 'only the database owner may insert past lines';
  end if;
  raise notice 'inserting a past stock line OK';
end $$;

-- 8. Tickets no longer change orders; nothing new runs through PUBLIC; every location adds up
do $$
declare
  v_t uuid := (select id from public.support_tickets where ticket_number = 'TEST-MI-01');
  f text;
begin
  if to_regproc('public.support_propose_order_edit') is not null or to_regproc('public.support_withdraw_order_edit') is not null
     or to_regproc('public.admin_decide_order_edit') is not null then
    raise exception 'ticket order changes should be gone';
  end if;
  -- Nobody can write an order change themselves
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900096')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.support_order_edits (ticket_id, order_id, order_number, lines, requested_by)
    values (v_t, (select order_id from public.support_tickets where id = v_t), 'X', '[]', (select id from public.profiles where phone = '919999900096'));
    raise exception 'expected a refusal';
  exception when others then
    if sqlerrm = 'expected a refusal' then raise; end if;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);

  foreach f in array array['public.support_request_failed_delivery(uuid,text,text,text)', 'public.support_request_missing_items(uuid,jsonb,text,text,text)',
                           'public.support_request_stock_left(uuid,uuid,integer,text)', 'public.admin_failed_deliveries(date,date,uuid)',
                           'public.stock_inward_register(date,date,uuid,uuid)', 'public.admin_purchase_receipts(uuid)',
                           'public.support_apply_approval(uuid,bigint,text)', 'public.apply_failed_delivery(uuid)', 'public.apply_missing_items(uuid,bigint)',
                           'public.apply_stock_left(uuid)', 'public.support_file_request(uuid,text,bigint,text,jsonb,text,jsonb,text)',
                           'public.ticket_stock_line(uuid,uuid,uuid,integer,text,text,text)', 'public.order_stock_out(uuid)', 'public.stock_movements_influx()',
                           'core.backfill_influx_ids()', 'core.next_influx_id(uuid,timestamptz)', 'core.stock_line_set_quantity(uuid,integer)',
                           'core.stock_line_insert_at(uuid,uuid,text,integer,timestamptz,text,text,uuid,bigint,jsonb,text,date,uuid,text)'] loop
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = f::regprocedure and a.grantee = 0) then
      raise exception '% runs through PUBLIC', f;
    end if;
  end loop;
  foreach f in array array['public.support_apply_approval(uuid,bigint,text)', 'public.apply_failed_delivery(uuid)', 'public.apply_missing_items(uuid,bigint)',
                           'public.apply_stock_left(uuid)', 'public.support_file_request(uuid,text,bigint,text,jsonb,text,jsonb,text)',
                           'public.ticket_stock_line(uuid,uuid,uuid,integer,text,text,text)'] loop
    if has_function_privilege('authenticated', f, 'execute') then raise exception '% must not be run by the apps', f; end if;
  end loop;

  if exists (select 1 from public.stock_movements where (influx_id is not null) <> (kind in ('intake', 'opening'))) then
    raise exception 'Influx IDs on the wrong lines';
  end if;
  if exists (select 1 from public.inventory i
              where i.quantity <> coalesce((select sum(b.quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0)) then
    raise exception 'batches do not add up to stock: %', (select jsonb_agg(jsonb_build_object('store', i.store_id, 'product', i.product_id, 'stock', i.quantity))
      from public.inventory i where i.quantity <> coalesce((select sum(b.quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0));
  end if;
  begin
    insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after)
    values ((select id from public.stores where code = 'RC01'), (select id from public.products where slug = 'toned-milk'), 'missing_return', -1, 0);
    raise exception 'expected a refusal';
  exception when check_violation then null;
  end;
  raise notice 'no ticket order changes, grants and totals OK';
end $$;
