-- Runs after the other tests (0130). Freshness, everything rolled back:
-- A. Short-life items: 30 days or less of shelf life (own, else its kind's), the setting, loose items.
-- B. Long-life items: first in, first out by batch (no expiry: the oldest delivery goes first).
-- C. The expiry typed at packing for short-life items: required before the line counts, per line and
--    batch, a batch without a date takes it, a different date is a mismatch, loose items exempt, B2B
--    out of scope; the sale takes the typed batches.
-- D. Throw out: by batch, oldest first, the reasons (Expired by itself), days held, photo, stock right.
-- E. The Freshness and wastage report and the supplier scorecard's numbers.
-- F. Roles: store staff at their locations, admins everywhere, customers nowhere.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_shop uuid := (select id from public.stores where code = 'RT01');
  v_brand uuid := (select id from public.brands order by name limit 1);
  v_today date := core.ist_today();
  v_store uuid;
  v_curd uuid;
  v_atta uuid;
  v_spinach uuid;
  v_plain uuid;
  v_supplier uuid;
  v_po uuid;
  v_a uuid;
  v_b uuid;
  v_d uuid;
  v_e uuid;
  v_f uuid;
  v_g uuid;
  v_o uuid;
  v_number text;
  v_curd_line uuid;
  v_spinach_line uuid;
  v_atta_line uuid;
  v jsonb;
  v_q integer;
  v_move uuid;
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  if v_admin is null or v_staff is null or v_user is null or v_rider is null or v_store is null or v_gd is null or v_shop is null or v_brand is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff') on conflict do nothing;
  delete from public.store_members where store_id = v_gd and user_id = v_staff;
  -- Only this test's shelf lives count (Shelf life by kind may hold researched rows).
  delete from public.shelf_life_rules;
  insert into public.shelf_life_rules (category_slug, days) values ('dairy-bread-eggs-curd-yogurt', 20);
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price)
  values ((select id from public.categories where slug = 'dairy-bread-eggs-curd-yogurt'), v_brand, 'Freshness Test Curd', 'freshness-test-curd', '400 g', 5000, 4500)
  returning id into v_curd;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, shelf_life_days)
  values ((select id from public.categories where slug = 'atta-rice-dal-dal'), v_brand, 'Freshness Test Atta', 'freshness-test-atta', '5 kg', 30000, 28000, 180)
  returning id into v_atta;
  -- Loose: no brand and no packer (no printed date).
  insert into public.products (category_id, name, slug, unit_label, mrp, price, shelf_life_days)
  values ((select id from public.categories where slug = 'dairy-bread-eggs-curd-yogurt'), 'Freshness Test Spinach', 'freshness-test-spinach', '250 g', 3000, 2500, 3)
  returning id into v_spinach;
  -- Branded, no shelf life anywhere.
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price)
  values ((select id from public.categories where slug = 'atta-rice-dal-dal'), v_brand, 'Freshness Test Plain', 'freshness-test-plain', '1 kg', 10000, 9000)
  returning id into v_plain;

  -- ------------------------------------------------------------------ A. Short-life items
  if not core.short_life(v_curd) or core.short_life(v_atta) or not core.short_life(v_spinach) or core.short_life(v_plain) then
    raise exception 'short-life rule wrong: curd %, atta %, spinach %, plain %', core.short_life(v_curd), core.short_life(v_atta), core.short_life(v_spinach), core.short_life(v_plain);
  end if;
  if core.product_shelf_life_days(v_curd) <> 20 or core.product_is_loose(v_curd) or not core.product_is_loose(v_spinach) then
    raise exception 'shelf life by kind or loose wrong';
  end if;
  if core.expiry_needed(v_curd, v_shop) or not core.expiry_needed(v_curd, v_store) or core.expiry_needed(v_spinach, v_store) then
    raise exception 'expiry at packing only for short-life packed items at RATION locations';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.product_short_life(v_curd);
  if not (v->>'short_life')::boolean or not (v->>'expiry_at_packing')::boolean or (v->>'shelf_life_days')::int <> 20 then raise exception 'product_short_life curd: %', v; end if;
  v := public.product_short_life(v_spinach);
  if not (v->>'short_life')::boolean or (v->>'expiry_at_packing')::boolean or not (v->>'loose')::boolean then raise exception 'product_short_life spinach: %', v; end if;
  begin
    perform public.admin_update_freshness_settings(10, 2);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.product_short_life(v_curd);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- The 30 is a setting (and its change is logged).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_freshness_settings();
  if (v->>'short_life_days')::int <> 30 or (v->>'near_expiry_days')::int <> 2 or (v->>'short_life_kinds')::int <> 1 then raise exception 'settings: %', v; end if;
  v := public.admin_update_freshness_settings(15, 2);
  if core.short_life(v_curd) or not core.short_life(v_spinach) then raise exception 'the setting does not move the line'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'stock_freshness' and admin_id = v_admin and after->>'short_life_days' = '15') then
    raise exception 'setting change not logged';
  end if;
  begin
    perform public.admin_update_freshness_settings(0, 2);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_update_freshness_settings(30, 2);
  -- The product's own shelf life wins over its kind's.
  update public.products set shelf_life_days = 60 where id = v_curd;
  if core.short_life(v_curd) then raise exception 'own shelf life should win'; end if;
  update public.products set shelf_life_days = null where id = v_curd;

  -- ------------------------------------------------------------------ B. Long-life: first in, first out
  perform public.staff_record_stock(v_store, v_atta, 'intake', 5, 'fifo test');
  select id into v_a from public.stock_batches where store_id = v_store and product_id = v_atta order by received_at desc limit 1;
  perform public.staff_record_stock(v_store, v_atta, 'intake', 5, 'fifo test');
  select id into v_b from public.stock_batches where store_id = v_store and product_id = v_atta and id <> v_a order by received_at desc limit 1;
  perform public.staff_record_stock(v_store, v_atta, 'outtake', 6, 'fifo test');
  if (select quantity_left from public.stock_batches where id = v_a) <> 0 or (select quantity_left from public.stock_batches where id = v_b) <> 4 then
    raise exception 'long-life stock should leave oldest batch first: % / %', (select quantity_left from public.stock_batches where id = v_a), (select quantity_left from public.stock_batches where id = v_b);
  end if;

  -- ------------------------------------------------------------------ C. Expiry at packing
  insert into public.suppliers (name, lead_time_days) values ('Freshness Test Dairy', 1) returning id into v_supplier;
  v_po := public.admin_save_purchase_order(null, v_supplier, v_store, jsonb_build_array(jsonb_build_object('product_id', v_curd, 'quantity', 10)));
  perform public.admin_set_purchase_order_status(v_po, 'sent');
  -- D: the supplier's delivery, no expiry recorded at intake.
  perform public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', (select id from public.purchase_order_lines where purchase_order_id = v_po), 'received', 10)));
  select id into v_d from public.stock_batches where store_id = v_store and product_id = v_curd order by received_at desc limit 1;
  if core.batch_supplier(v_d) is distinct from v_supplier then raise exception 'the batch should name its supplier'; end if;
  -- E: added by hand with a batch and expiry (first to expire, so the stock rules take it first).
  perform public.staff_record_stock(v_store, v_curd, 'intake', 4, 'freshness test', null, null, false, 'E-1', v_today + 5);
  select id into v_e from public.stock_batches where store_id = v_store and product_id = v_curd and batch_code = 'E-1';
  if core.batch_supplier(v_e) is not null then raise exception 'stock added by hand has no supplier'; end if;
  perform public.staff_record_stock(v_store, v_spinach, 'intake', 10, 'freshness test');
  update public.inventory set listed = true where store_id = v_store and product_id in (v_curd, v_spinach, v_atta);

  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_curd, 'quantity', 3),
         jsonb_build_object('product_id', v_spinach, 'quantity', 1), jsonb_build_object('product_id', v_atta, 'quantity', 1)), 'cod');
  v_o := (v->>'order_id')::uuid;
  v_number := v->>'order_number';
  v_curd_line := (select id from public.order_items where order_id = v_o and product_id = v_curd);
  v_spinach_line := (select id from public.order_items where order_id = v_o and product_id = v_spinach);
  v_atta_line := (select id from public.order_items where order_id = v_o and product_id = v_atta);
  update public.orders set rider_id = v_rider where id = v_o;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform public.staff_advance_order(v_o, 'accepted');
  perform public.staff_advance_order(v_o, 'packing');
  v := public.order_check(v_o);
  if not exists (select 1 from jsonb_array_elements(v->'lines') l where l->>'order_item_id' = v_curd_line::text and (l->>'short_life')::boolean and (l->>'expiry_needed')::boolean)
     or not exists (select 1 from jsonb_array_elements(v->'lines') l where l->>'order_item_id' = v_spinach_line::text and (l->>'short_life')::boolean and not (l->>'expiry_needed')::boolean)
     or not exists (select 1 from jsonb_array_elements(v->'lines') l where l->>'order_item_id' = v_atta_line::text and not (l->>'short_life')::boolean and not (l->>'expiry_needed')::boolean) then
    raise exception 'check lines should mark short-life and the expiry: %', v->'lines';
  end if;
  -- Every unit counted, but the curd has no expiry yet: not matched, the order cannot leave.
  perform public.check_item_pick(v_curd_line, 3);
  perform public.check_item_pick(v_spinach_line, 1);
  v := public.check_item_pick(v_atta_line, 1);
  if (v->>'complete')::boolean then raise exception 'complete without the curd''s expiry'; end if;
  if (select matched from core.order_check_lines(v_o) where order_item_id = v_curd_line) then raise exception 'short-life line matched without expiry'; end if;
  if not (select matched from core.order_check_lines(v_o) where order_item_id = v_spinach_line) then raise exception 'loose line should be exempt'; end if;
  perform public.staff_advance_order(v_o, 'ready');
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.rider_advance_order(v_o, 'picked_up');
    raise exception 'expected ITEMS_NOT_CHECKED';
  exception when others then
    if sqlerrm <> 'ITEMS_NOT_CHECKED' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.check_item_expiry(v_atta_line, v_today + 100);
    raise exception 'expected NO_EXPIRY_NEEDED';
  exception when others then
    if sqlerrm <> 'NO_EXPIRY_NEEDED' then raise; end if;
  end;
  begin
    perform public.check_item_expiry(v_spinach_line, v_today + 2);
    raise exception 'expected NO_EXPIRY_NEEDED';
  exception when others then
    if sqlerrm <> 'NO_EXPIRY_NEEDED' then raise; end if;
  end;
  begin
    perform public.check_item_expiry(v_curd_line, null);
    raise exception 'expected EXPIRY_REQUIRED';
  exception when others then
    if sqlerrm <> 'EXPIRY_REQUIRED' then raise; end if;
  end;
  begin
    perform public.check_item_expiry(v_curd_line, v_today - 1);
    raise exception 'expected EXPIRY_PASSED';
  exception when others then
    if sqlerrm <> 'EXPIRY_PASSED' then raise; end if;
  end;
  -- Two units from E (the batch the stock rules take first): the same date as on record.
  v := public.check_item_expiry(v_curd_line, v_today + 5, null, 2);
  if v->>'outcome' <> 'matched' or (v->>'days_left')::int <> 5 or (v->>'covered')::int <> 2 or (v->>'complete')::boolean or v->>'batch_code' <> 'E-1' then
    raise exception 'first expiry wrong: %', v;
  end if;
  -- The last unit: the next batch, D, which had no expiry and takes the typed one.
  v := public.check_item_expiry(v_curd_line, v_today + 6);
  if v->>'outcome' <> 'filled' or (v->>'covered')::int <> 3 or not (v->>'complete')::boolean then raise exception 'second expiry wrong: %', v; end if;
  if (select expiry_date from public.stock_batches where id = v_d) is distinct from v_today + 6 then raise exception 'batch D should take the typed expiry'; end if;
  -- A typo typed again on D: it is still D's own date (filled), now the new one.
  v := public.check_item_expiry(v_curd_line, v_today + 7, v_d, 1);
  if v->>'outcome' <> 'filled' or (select expiry_date from public.stock_batches where id = v_d) is distinct from v_today + 7 then raise exception 'retype on filled batch: %', v; end if;
  -- A different date from E's record: flagged, E keeps its own.
  v := public.check_item_expiry(v_curd_line, v_today + 4, v_e, 2);
  if v->>'outcome' <> 'mismatch' or (v->>'batch_expiry')::date <> v_today + 5 or (select expiry_date from public.stock_batches where id = v_e) <> v_today + 5 then
    raise exception 'mismatch wrong: %', v;
  end if;
  if (select count(*) from public.order_item_expiries where order_item_id = v_curd_line) <> 2
     or (select typed_by from public.order_item_expiries where order_item_id = v_curd_line and batch_id = v_e) <> v_staff then
    raise exception 'one record per line and batch, under the packer';
  end if;
  begin
    perform public.check_item_expiry(v_curd_line, v_today + 4, v_e, 3);
    raise exception 'expected TOO_MANY_UNITS';
  exception when others then
    if sqlerrm <> 'TOO_MANY_UNITS' then raise; end if;
  end;
  if not (public.order_check(v_o)->>'complete')::boolean then raise exception 'check should be complete: %', public.order_check(v_o); end if;
  -- Customers cannot type expiries.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.check_item_expiry(v_curd_line, v_today + 4, v_e, 2);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- The rider takes it; delivered, the sale takes the typed batches (2 from E, 1 from D).
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_advance_order(v_o, 'picked_up');
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.advance_order(v_o, 'delivered', null, null);
  select id into v_move from public.stock_movements where reference = v_number and product_id = v_curd and kind = 'sale';
  if (select -sum(quantity) from public.batch_allocations where movement_id = v_move and batch_id = v_e) <> 2
     or (select -sum(quantity) from public.batch_allocations where movement_id = v_move and batch_id = v_d) <> 1 then
    raise exception 'the sale should take the typed batches: %', (select jsonb_agg(to_jsonb(a)) from public.batch_allocations a where a.movement_id = v_move);
  end if;

  -- ------------------------------------------------------------------ D. Throw out
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.staff_throw_out_items(v_store, 'Freshness Test');
  if not exists (select 1 from jsonb_array_elements(v) x where (x->>'product_id')::uuid = v_curd and (x->>'units_left')::int = 11) then
    raise exception 'items to throw out: %', v;
  end if;
  -- D arrived three days ago; an expired batch F (yesterday); G with no expiry.
  update public.stock_batches set received_at = now() - interval '3 days' where id = v_d;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_curd, 'intake', 2, 'freshness test', null, null, false, 'F-1', v_today - 1);
  select id into v_f from public.stock_batches where store_id = v_store and product_id = v_curd and batch_code = 'F-1';
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.staff_throw_out_batches(v_store, v_curd);
  if (v->0->>'batch_id')::uuid <> v_d or (v->0->>'quantity_left')::int <> 9 or (v->0->>'days_held')::int <> 3 or v->0->>'supplier' <> 'Freshness Test Dairy'
     or not exists (select 1 from jsonb_array_elements(v) x where (x->>'batch_id')::uuid = v_f and (x->>'expired')::boolean) then
    raise exception 'batches oldest first with arrival, expiry and quantity: %', v;
  end if;
  begin
    perform public.staff_throw_out(v_d, 1, 'expired');
    raise exception 'expected NOT_EXPIRED_YET';
  exception when others then
    if sqlerrm <> 'NOT_EXPIRED_YET' then raise; end if;
  end;
  begin
    perform public.staff_throw_out(v_d, 1, 'other');
    raise exception 'expected NOTE_REQUIRED';
  exception when others then
    if sqlerrm <> 'NOTE_REQUIRED' then raise; end if;
  end;
  begin
    perform public.staff_throw_out(v_d, 10, 'spoiled');
    raise exception 'expected MORE_THAN_LEFT';
  exception when others then
    if sqlerrm <> 'MORE_THAN_LEFT:9' then raise; end if;
  end;
  begin
    perform public.staff_throw_out(v_d, 1, 'spoiled', null, 'elsewhere/x.jpg');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  select quantity into v_q from public.inventory where store_id = v_store and product_id = v_curd;
  v := public.staff_throw_out(v_d, 2, 'spoiled', null, v_store::text || '/spoiled.jpg');
  if v->>'reason' <> 'spoiled' or (v->>'days_held')::int <> 3 or (v->>'supplier_id')::uuid <> v_supplier or (v->>'quantity_left')::int <> 7
     or (select quantity from public.inventory where store_id = v_store and product_id = v_curd) <> v_q - 2 then
    raise exception 'throw-out wrong: %', v;
  end if;
  -- Through the write-off path: a damage line naming the batch, under the person.
  if not exists (select 1 from public.stock_movements m join public.batch_allocations a on a.movement_id = m.id
                  where m.id = (v->>'movement_id')::uuid and m.kind = 'damage' and m.actor_id = v_staff and a.batch_id = v_d and a.quantity = -2) then
    raise exception 'the stock line should be a write-off of batch D';
  end if;
  -- Expired is set by itself when the batch's expiry has passed.
  v := public.staff_throw_out(v_f, 1, 'damaged');
  if v->>'reason' <> 'expired' then raise exception 'expired batch should be Expired: %', v; end if;
  v := public.staff_throw_out((select id from public.stock_batches where store_id = v_store and product_id = v_spinach and quantity_left > 0 order by received_at limit 1),
                              1, 'other', 'Wilted in the heat');
  if v->>'reason' <> 'other' or v->>'note' <> 'Wilted in the heat' then raise exception 'other with a note: %', v; end if;
  if jsonb_array_length(public.staff_throw_outs(v_store, 10)) <> 3 then raise exception 'recent throw-outs at the store'; end if;
  -- Roles: not at another location, not a customer.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_gd, v_atta, 'intake', 3, 'freshness test');
  select id into v_g from public.stock_batches where store_id = v_gd and product_id = v_atta order by received_at desc limit 1;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.staff_throw_out(v_g, 1, 'damaged');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.staff_throw_outs(null, 10);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.staff_throw_out_items(v_store, null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.staff_throw_out(v_d, 1, 'damaged');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- Admins throw out anywhere.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_throw_out(v_g, 1, 'damaged');

  -- ------------------------------------------------------------------ E. Report and scorecard
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_store, v_curd, 3000), (v_store, v_spinach, 1000)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost, updated_at = now();
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_freshness_report(v_today, v_today, v_store);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_freshness_report(v_today, v_today, v_store);
  if (v->'wasted'->>'units')::int <> 4 or (v->'wasted'->>'value')::bigint <> 10000 or (v->'wasted'->>'spoiled')::int <> 2
     or (v->'wasted'->>'expired')::int <> 1 or (v->'wasted'->>'other')::int <> 1 or (v->'wasted'->>'damaged')::int <> 0
     or (v->'wasted'->>'avg_days_held')::numeric <> 1.0 then
    raise exception 'wasted totals: %', v->'wasted';
  end if;
  if (select (x->>'units')::int from jsonb_array_elements(v->'by_item') x where (x->>'product_id')::uuid = v_curd) <> 3
     or (select (x->>'units')::int from jsonb_array_elements(v->'by_supplier') x where (x->>'supplier_id')::uuid = v_supplier) <> 2
     or (select (x->>'units')::int from jsonb_array_elements(v->'by_supplier') x where x->>'supplier_id' is null) <> 2
     or jsonb_array_length(v->'by_store') <> 1 or jsonb_array_length(v->'weekly') <> 1 or jsonb_array_length(v->'rows') <> 3 then
    raise exception 'wasted by item, supplier, store and week: %', v;
  end if;
  -- Days left at sale: 2 units with 4 days, 1 with 7: 5.0; one mismatch; none within 2 days.
  if (v->'sold'->>'units')::int <> 3 or (v->'sold'->>'avg_days_left')::numeric <> 5.0 or (v->'sold'->>'mismatches')::int <> 1
     or (v->'sold'->>'near_units')::int <> 0 or (v->'sold'->>'filled')::int <> 1 or jsonb_array_length(v->'mismatches') <> 1
     or jsonb_array_length(v->'sold_rows') <> 2 then
    raise exception 'billing expiries: %', v->'sold';
  end if;
  perform public.admin_update_freshness_settings(30, 4);
  v := public.admin_freshness_report(v_today, v_today, v_store);
  if (v->'sold'->>'near_units')::int <> 2 or jsonb_array_length(v->'near_expiry') <> 1 then raise exception 'near expiry with 4 days: %', v->'sold'; end if;
  -- Filtered by supplier: their batch only.
  v := public.admin_freshness_report(v_today, v_today, v_store, v_supplier);
  if (v->'wasted'->>'units')::int <> 2 or (v->'sold'->>'units')::int <> 1 then raise exception 'supplier filter: % / %', v->'wasted', v->'sold'; end if;
  -- Other dates: nothing.
  v := public.admin_freshness_report(v_today - 30, v_today - 10, v_store);
  if (v->'wasted'->>'units')::int <> 0 or (v->'sold'->>'units')::int <> 0 then raise exception 'outside the dates: %', v; end if;
  -- The scorecard: Wasted, and Arrived fresh (D: 10 days left on arrival of a 20-day life: 50 %).
  v := (select x from jsonb_array_elements(public.admin_supplier_scorecard(30)->'suppliers') x where (x->>'id')::uuid = v_supplier);
  if (v->>'wasted_units')::int <> 2 or (v->>'wasted_value')::bigint <> 6000 or (v->>'arrived_fresh_pct')::int <> 50 or (v->>'arrived_fresh_batches')::int <> 1 then
    raise exception 'scorecard: %', v;
  end if;
  raise notice 'freshness: short-life rule, FIFO, expiry at packing, throw-outs, report and scorecard ok';
end $$;
rollback;
