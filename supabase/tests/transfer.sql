-- transfer (transfer build, 0172; next-level review point 129): stock transfers on the way, confirmed by the
-- receiving store.
-- 1. A sheet of many products leaves the sender as one; while on the way the stock is at neither place: a
--    customer cannot order it at the receiving store until its staff confirm it.
-- 2. The receiving store's staff confirm line by line; only what they counted comes in, with the batches,
--    expiry and cost it left with (R6). A shortfall is a gap: an alert and the gaps list, nothing changed.
-- 3. An admin settles a gap with a reason (lost, found, back to the sender), logged; nothing else does.
-- 4. Who may do what; a sheet the sender cannot give is refused as a whole; the old one-product transfer and
--    a store ticket's transfer go through a one-line sheet.
-- Runs after smoke.sql; everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else '{"role":"authenticated"}' end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- The error a call raises ('' when it goes through).
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return '';
exception when sqlstate 'P0001' then
  return sqlerrm;
end;
$$;

insert into auth.users (phone) select x from unnest(array['919999917201', '919999917202']) x
 where not exists (select 1 from auth.users u where u.phone = x);

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_b uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_a uuid := (select id from public.stores where code = 'GD01');
  v_shop uuid := (select id from public.stores where kind = 'retailer' limit 1);
  v_staff_b uuid := (select id from public.profiles where phone = '919999917201');
  v_staff_a uuid := (select id from public.profiles where phone = '919999917202');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  p uuid;  -- an orderable item at B, emptied there for the test
  q uuid;  -- an item with no batch
  v_sheet uuid;
  v_sheet2 uuid;
  v_line_p uuid;
  v_line_q uuid;
  v_e text;
  v jsonb;
  v_n integer;
begin
  if v_admin is null or v_b is null or v_a is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.any_hours', 'on', true);
  update public.profiles set role = 'store_staff', full_name = 'Transfer B Staff' where id = v_staff_b;
  update public.profiles set role = 'store_staff', full_name = 'Transfer A Staff' where id = v_staff_a;
  insert into public.store_members (store_id, user_id, role) values (v_b, v_staff_b, 'staff'), (v_a, v_staff_a, 'staff') on conflict do nothing;

  select pr.id into p from public.products pr join public.inventory i on i.product_id = pr.id and i.store_id = v_b
   where pr.orderable and pr.is_active and i.listed and i.reserved = 0 and pr.group_id is null and coalesce(i.price_override, pr.price) >= 5000
   order by pr.name limit 1;
  if p is null then raise exception 'no item to test with at B'; end if;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values (v_cat, 'Transfer Test Rice', 'transfer-test-rice', '1 kg', 9000, 9000, 0, '1006') returning id into q;

  perform pg_temp.act(v_admin);
  -- B has none of p left; A gets two deliveries of p (T1 expiring sooner, T2 later) and 6 of q (no batch).
  perform public.staff_count_stock(v_b, p, 0, 'Transfer test');
  perform set_config('ration.batch_code', 'T1', true);
  perform set_config('ration.batch_expiry', (current_date + 4)::text, true);
  perform public.apply_stock_change(v_a, p, 5, 'intake', 'BILL-T1', 'test', 2000, false);
  perform set_config('ration.batch_code', 'T2', true);
  perform set_config('ration.batch_expiry', (current_date + 9)::text, true);
  perform public.apply_stock_change(v_a, p, 10, 'intake', 'BILL-T2', 'test', 2100, false);
  perform set_config('ration.batch_code', '', true);
  perform set_config('ration.batch_expiry', '', true);
  perform public.staff_count_stock(v_a, q, 6, 'Transfer test');

  -- ====================================================== 4. who may send; a sheet is all or nothing
  perform pg_temp.act(v_staff_a);
  v_e := pg_temp.err(format('select public.staff_send_transfer(%L, %L, %L, null)', v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 1))));
  if v_e <> 'FORBIDDEN' then raise exception '4: store staff sent a sheet: %', v_e; end if;
  perform pg_temp.act(v_admin);
  v_e := pg_temp.err(format('select public.staff_send_transfer(%L, %L, %L, null)', v_a, v_shop, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 1))));
  if v_e <> 'NOT_A_RATION_LOCATION' then raise exception '4: a sheet to a shop (supplier stock is not part of this): %', v_e; end if;
  v_e := pg_temp.err(format('select public.staff_send_transfer(%L, %L, %L, null)', v_a, v_a, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 1))));
  if v_e <> 'BAD_REQUEST' then raise exception '4: a sheet to the same place: %', v_e; end if;
  v_e := pg_temp.err(format('select public.staff_send_transfer(%L, %L, %L, null)', v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 0))));
  if v_e <> 'BAD_REQUEST' then raise exception '4: a line of 0: %', v_e; end if;
  v_e := pg_temp.err(format('select public.staff_send_transfer(%L, %L, %L, null)', v_a, v_b,
                            jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 2), jsonb_build_object('product_id', q, 'quantity', 7))));
  if v_e <> 'NOT_ENOUGH_STOCK:Transfer Test Rice' then raise exception '4: more than the sender has: %', v_e; end if;
  if (select quantity from public.inventory where store_id = v_a and product_id = p) <> 15 or exists (select 1 from public.stock_transfers where from_store_id = v_a and to_store_id = v_b) then
    raise exception '4: a refused sheet moved stock or was kept';
  end if;

  -- ====================================================== 1. sent as one, at neither place
  v_sheet := public.staff_send_transfer(v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 6), jsonb_build_object('product_id', q, 'quantity', 4),
                                                                     jsonb_build_object('product_id', p, 'quantity', 2)), 'Monday van');
  select id into v_line_p from public.stock_transfer_lines where transfer_id = v_sheet and product_id = p;
  select id into v_line_q from public.stock_transfer_lines where transfer_id = v_sheet and product_id = q;
  if (select count(*) from public.stock_transfer_lines where transfer_id = v_sheet) <> 2 or (select quantity_sent from public.stock_transfer_lines where id = v_line_p) <> 8 then
    raise exception '1: the sheet''s lines (one per item, added up)';
  end if;
  if (select status from public.stock_transfers where id = v_sheet) <> 'on_the_way' or (select transfer_number from public.stock_transfers where id = v_sheet) !~ '^TR[0-9]{9}$' then
    raise exception '1: the sheet is on the way with a TR number';
  end if;
  if (select quantity from public.inventory where store_id = v_a and product_id = p) <> 7 or (select quantity from public.inventory where store_id = v_a and product_id = q) <> 2 then
    raise exception '1: the units left the sender';
  end if;
  if coalesce((select quantity from public.inventory where store_id = v_b and product_id = p), 0) <> 0 or exists (select 1 from public.inventory where store_id = v_b and product_id = q and quantity > 0) then
    raise exception '1: the units are not at the receiving store before it confirms';
  end if;
  -- The batches went with the line: first to expire first (5 of T1, 3 of T2).
  if (select string_agg(format('%s:%s:%s', batch_code, quantity, unit_cost), ',' order by batch_code) from public.stock_transfer_batches where line_id = v_line_p) <> 'T1:5:2000,T2:3:2100' then
    raise exception '1: the batches on the way: %', (select jsonb_agg(to_jsonb(b)) from public.stock_transfer_batches b where b.line_id = v_line_p);
  end if;
  -- A customer cannot order it anywhere: not at B (not there yet).
  v_e := pg_temp.err(format('select public.place_order(%L, %L, %L, %L, ''cod'', null, 0, null)', v_user, v_b, v_addr, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 3))));
  if v_e not like 'OUT_OF_STOCK%' then raise exception '1: stock on the way was orderable at the receiving store: %', coalesce(nullif(v_e, ''), 'the order went through'); end if;
  -- The register: one transfer_out per line at A under the sheet's number, nothing at B yet.
  if (select count(*) from public.stock_movements where reference = (select transfer_number from public.stock_transfers where id = v_sheet) and kind = 'transfer_out' and store_id = v_a) <> 2
     or exists (select 1 from public.stock_movements where reference = (select transfer_number from public.stock_transfers where id = v_sheet) and kind = 'transfer_in') then
    raise exception '1: the register lines of a sent sheet';
  end if;
  -- The list: on the way for both places' staff and admins.
  perform pg_temp.act(v_staff_b);
  v := public.staff_transfers('on_the_way', null);
  if jsonb_array_length(v) <> 1 or (v->0->>'can_confirm')::boolean is not true or (v->0->>'units_sent')::int <> 12 then
    raise exception '1: B''s staff see the sheet on the way: %', v;
  end if;
  perform pg_temp.act(v_staff_a);
  v := public.staff_transfers('on_the_way', null);
  if jsonb_array_length(v) <> 1 or (v->0->>'can_confirm')::boolean then
    raise exception '1: A''s staff see it but cannot confirm it: %', v;
  end if;

  -- ====================================================== 2. confirmed line by line
  -- The sender's staff, a customer and support cannot confirm.
  v_e := pg_temp.err(format('select public.staff_confirm_transfer(%L, %L, null)', v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_p, 'received', 8))));
  if v_e <> 'FORBIDDEN' then raise exception '2: the sender''s staff confirmed: %', v_e; end if;
  perform pg_temp.act(v_user);
  v_e := pg_temp.err(format('select public.staff_confirm_transfer(%L, %L, null)', v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_p, 'received', 8))));
  if v_e <> 'FORBIDDEN' then raise exception '2: a customer confirmed: %', v_e; end if;
  perform pg_temp.act(v_staff_b);
  v_e := pg_temp.err(format('select public.staff_confirm_transfer(%L, %L, null)', v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_p, 'received', 9))));
  if v_e <> 'MORE_THAN_SENT:8' then raise exception '2: more than sent: %', v_e; end if;
  -- First p in full; the sheet waits for q.
  v := public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_p, 'received', 8)), null);
  if v->>'status' <> 'on_the_way' or (v->>'gaps')::int <> 0 then raise exception '2: one line confirmed: %', v; end if;
  if (select quantity from public.inventory where store_id = v_b and product_id = p) <> 8 then raise exception '2: B has what it counted'; end if;
  -- The units kept their batch, expiry and cost (R6).
  if (select array_agg(format('%s:%s:%s:%s', batch_code, expiry_date - current_date, quantity_left, unit_cost) order by batch_code)
        from public.stock_batches where store_id = v_b and product_id = p and quantity_left > 0 and batch_code in ('T1', 'T2')) is distinct from array['T1:4:5:2000', 'T2:9:3:2100'] then
    raise exception '2: batches at B: %', (select jsonb_agg(to_jsonb(b) - 'id') from public.stock_batches b where b.store_id = v_b and b.product_id = p and b.quantity_left > 0);
  end if;
  v_e := pg_temp.err(format('select public.staff_confirm_transfer(%L, %L, null)', v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_p, 'received', 8))));
  if v_e <> 'ALREADY_CONFIRMED' then raise exception '2: a line confirmed twice: %', v_e; end if;
  -- Now orderable at B.
  if public.place_order(v_user, v_b, v_addr, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 3)), 'cod', null, 0, null)->>'order_id' is null then
    raise exception '2: confirmed stock is orderable';
  end if;
  -- q counted short: 3 of 4. A gap for the admins; nothing else changes.
  v := public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_q, 'received', 3)), 'One bag torn open');
  if v->>'status' <> 'received' or (v->>'gaps')::int <> 1 then raise exception '2: the last line confirmed: %', v; end if;
  if (select quantity from public.inventory where store_id = v_b and product_id = q) <> 3 or (select quantity from public.inventory where store_id = v_a and product_id = q) <> 2 then
    raise exception '2: a shortfall changed nothing by itself';
  end if;
  if (select count(*) from core.transfer_open_gaps() g where g.line_id = v_line_q and g.gap = 1) <> 1 then raise exception '2: the gap is on the gaps list'; end if;
  if (select count(*) from public.console_alerts where kind = 'transfer_gap' and closed_at is null and details->>'line_id' = v_line_q::text) <> 1 then
    raise exception '2: the gap alert';
  end if;
  v_e := pg_temp.err(format('select public.staff_confirm_transfer(%L, %L, null)', v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line_q, 'received', 4))));
  if v_e <> 'ALREADY_RECEIVED' then raise exception '2: a received sheet confirmed again: %', v_e; end if;
  -- The gap alert is the admins' (not the store staff's).
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) a where a->>'kind' = 'transfer_gap') then raise exception '2: store staff see the gap alert'; end if;
  perform pg_temp.act(v_admin);
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) a where a->>'kind' = 'transfer_gap' and a->'details'->>'line_id' = v_line_q::text) then
    raise exception '2: the admins see the gap alert';
  end if;
  v := public.staff_transfers('gaps', v_b);
  if jsonb_array_length(v) <> 1 or (v->0->>'open_gaps')::int <> 1 then raise exception '2: the "with gaps" list: %', v; end if;
  if (select count(*) from public.stock_transfer_events where transfer_id = v_sheet and kind = 'received' and actor_id = v_staff_b) <> 2 then raise exception '2: each line''s receipt is logged under the person'; end if;

  -- ====================================================== 3. an admin settles a gap with a reason
  perform pg_temp.act(v_staff_b);
  v_e := pg_temp.err(format('select public.admin_settle_transfer_gap(%L, ''lost'', ''Torn bag'')', v_line_q));
  if v_e <> 'FORBIDDEN' then raise exception '3: store staff settled a gap: %', v_e; end if;
  perform pg_temp.act(v_admin);
  v_e := pg_temp.err(format('select public.admin_settle_transfer_gap(%L, ''lost'', '' '')', v_line_q));
  if v_e <> 'REASON_REQUIRED' then raise exception '3: a gap settled without a reason: %', v_e; end if;
  v_e := pg_temp.err(format('select public.admin_settle_transfer_gap(%L, ''lost'', ''No gap here'')', v_line_p));
  if v_e <> 'NO_GAP' then raise exception '3: a line in full settled: %', v_e; end if;
  -- Back to the sender: the unit goes back into A's stock.
  perform public.admin_settle_transfer_gap(v_line_q, 'returned', 'Driver brought the bag back to the godown');
  if (select quantity from public.inventory where store_id = v_a and product_id = q) <> 3 then raise exception '3: back at the sender'; end if;
  if exists (select 1 from core.transfer_open_gaps() g where g.line_id = v_line_q) or exists (select 1 from public.console_alerts where kind = 'transfer_gap' and closed_at is null and details->>'line_id' = v_line_q::text) then
    raise exception '3: a settled gap is off the list and its alert closed';
  end if;
  if (select details->>'reason' from public.stock_transfer_events where line_id = v_line_q and kind = 'gap_settled' and actor_id = v_admin) <> 'Driver brought the bag back to the godown' then
    raise exception '3: the settling is logged with its reason, under the admin';
  end if;
  v_e := pg_temp.err(format('select public.admin_settle_transfer_gap(%L, ''lost'', ''Again'')', v_line_q));
  if v_e <> 'NO_GAP' then raise exception '3: a gap settled twice: %', v_e; end if;

  -- Found after all (to the receiving store, with its batch) and lost (nothing moves).
  v_sheet2 := public.staff_send_transfer(v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 4), jsonb_build_object('product_id', q, 'quantity', 2)), null);
  perform pg_temp.act(v_staff_b);
  perform public.staff_confirm_transfer(v_sheet2, (select jsonb_agg(jsonb_build_object('line_id', id, 'received', case when product_id = p then 1 else 0 end)) from public.stock_transfer_lines where transfer_id = v_sheet2), null);
  perform pg_temp.act(v_admin);
  v_n := (select quantity from public.inventory where store_id = v_b and product_id = p);
  perform public.admin_settle_transfer_gap((select id from public.stock_transfer_lines where transfer_id = v_sheet2 and product_id = p), 'found', 'Found behind the crates');
  if (select quantity from public.inventory where store_id = v_b and product_id = p) <> v_n + 3 then raise exception '3: found units came in at B'; end if;
  if exists (select 1 from public.stock_transfer_batches b join public.stock_transfer_lines l on l.id = b.line_id where l.transfer_id = v_sheet2 and l.product_id = p and b.quantity_left > 0) then
    raise exception '3: nothing of a found line is left on the way';
  end if;
  v_n := (select quantity from public.inventory where store_id = v_a and product_id = q);
  perform public.admin_settle_transfer_gap((select id from public.stock_transfer_lines where transfer_id = v_sheet2 and product_id = q), 'lost', 'Fell off the van');
  if (select quantity from public.inventory where store_id = v_a and product_id = q) <> v_n or (select quantity from public.inventory where store_id = v_b and product_id = q) <> 3 then
    raise exception '3: a lost gap moves nothing';
  end if;
  -- Stock still agrees: batches hold the count at both places.
  if exists (select 1 from public.inventory i where i.store_id in (v_a, v_b) and i.product_id in (p, q)
              and i.quantity <> coalesce((select sum(quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0)) then
    raise exception 'batches do not hold the count';
  end if;

  -- ====================================================== 4. the old one-product transfer: a one-line sheet
  v_sheet := public.staff_transfer_stock(v_a, v_b, p, 1, 'Quick top-up');
  if (select count(*) from public.stock_transfer_lines where transfer_id = v_sheet) <> 1 or (select status from public.stock_transfers where id = v_sheet) <> 'on_the_way' then
    raise exception '4: staff_transfer_stock is a one-line sheet on the way';
  end if;
  perform pg_temp.act(null);
end $$;

-- A store ticket's "Move to another location": a one-line sheet with the ticket on it.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999917202');
  v_a uuid := (select id from public.stores where code = 'GD01');
  v_b uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  q uuid := (select id from public.products where slug = 'transfer-test-rice');
  v_t uuid;
  v_before integer;
begin
  perform pg_temp.act(v_staff);
  v_t := public.create_store_ticket(v_a, 'stock_transfer', 'Send 1 rice to the dark store', array[v_staff::text || '/sheet.jpg']);
  perform pg_temp.act(v_admin);
  v_before := coalesce((select quantity from public.inventory where store_id = v_b and product_id = q), 0);
  perform public.support_stock_change(v_t, q, 'transfer', 1, 'Asked on the ticket', null, null, v_b, false);
  if (select count(*) from public.stock_transfers where ticket_id = v_t and status = 'on_the_way') <> 1 then raise exception 'ticket: a one-line sheet with the ticket'; end if;
  if coalesce((select quantity from public.inventory where store_id = v_b and product_id = q), 0) <> v_before then raise exception 'ticket: arrived before the store confirmed'; end if;
  if (select ticket_id from public.stock_movements where kind = 'transfer_out' and reference = (select transfer_number from public.stock_transfers where ticket_id = v_t)) is distinct from v_t then
    raise exception 'ticket: the stock line names the ticket';
  end if;
  if not exists (select 1 from public.support_messages where ticket_id = v_t and body like 'Stock sent: 1 ×%on transfer sheet TR%') then raise exception 'ticket: the ticket says so'; end if;
  perform pg_temp.act(null);
end $$;

rollback;
