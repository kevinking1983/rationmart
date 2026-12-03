-- Runs after the other tests (0088). Store operations, everything rolled back:
-- A. Check items before "Out for delivery": the rider cannot pick up an unchecked order; barcodes,
--    item codes, the no-barcode list, counts, wrong items, typed codes for admins, a B2B shop's choice.
-- B. Cold chain: cold lines last and in the insulated bag, the order's cold items for the customer and
--    rider, the cold-wait alert, "arrived cold?" at intake (stock and purchase orders), the shelf guide.
-- C. 2-day orders at any hour.
-- D. No straight-line plan is released; the road-map alert.
-- E. The 2-day slot view.
-- F. Shops: hours, pauses, holidays, the alert check.
-- G. B2B: an item unavailable after confirming (partial refund) and a clawback on a proven complaint.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_store uuid;
  v_o uuid;
  v_dal_line uuid;
  v_milk_line uuid;
  v_code text;
  v jsonb;
  v_n integer;
  v_q integer;
  v_supplier uuid;
  v_po uuid;
  v_until timestamptz;
  v_slot timestamptz;
  v_plan uuid;
  v_ticket uuid;
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  if v_admin is null or v_staff is null or v_partner is null or v_user is null or v_rider is null or v_store is null or v_dal is null or v_milk is null or v_gd is null or v_shop is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff') on conflict do nothing;
  -- Dal is branded (a barcode), milk is loose and chilled (no barcode).
  update public.products set barcode = null where barcode = '8901234500017';
  update public.products set barcode = '8901234500017', cold_chain = null where id = v_dal;
  update public.products set barcode = null, cold_chain = 'chilled' where id = v_milk;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 20, 'check test');
  perform public.staff_record_stock(v_store, v_milk, 'intake', 20, 'check test', null, null, false, null, null, true);

  -- ------------------------------------------------------------------ A. Check items
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2), jsonb_build_object('product_id', v_milk, 'quantity', 3)), 'cod')->>'order_id')::uuid;
  v_dal_line := (select id from public.order_items where order_id = v_o and product_id = v_dal);
  v_milk_line := (select id from public.order_items where order_id = v_o and product_id = v_milk);
  update public.orders set rider_id = v_rider where id = v_o;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform public.staff_advance_order(v_o, 'accepted');
  perform public.staff_advance_order(v_o, 'packing');
  -- Cold lines are picked last.
  if (public.packer_pick_list(v_o)->'lines'->1->>'cold') is distinct from 'chilled' or (public.packer_pick_list(v_o)->'lines'->0->>'cold') is not null then
    raise exception 'cold lines should come last: %', public.packer_pick_list(v_o)->'lines';
  end if;
  perform public.staff_advance_order(v_o, 'ready');
  v := public.order_check(v_o);
  if not (v->>'required')::boolean or (v->>'complete')::boolean or jsonb_array_length(v->'lines') <> 2 then raise exception 'check state wrong: %', v; end if;
  -- The rider cannot pick it up yet.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.rider_advance_order(v_o, 'picked_up');
    raise exception 'expected ITEMS_NOT_CHECKED';
  exception when others then
    if sqlerrm <> 'ITEMS_NOT_CHECKED' then raise; end if;
  end;
  begin
    perform public.order_check(v_o);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  -- A wrong item beeps (and is logged); the dal's item code is refused (it has a barcode to scan).
  if public.check_item_code(v_o, '8900000000000', 'scan')->>'result' <> 'wrong_item' then raise exception 'wrong item not caught'; end if;
  v_code := (select item_code from public.products where id = v_dal);
  if public.check_item_code(v_o, v_code, 'typed')->>'result' <> 'scan_barcode' then raise exception 'item code accepted for a branded item'; end if;
  -- One scan per unit, then one too many.
  if public.check_item_code(v_o, '8901234500017', 'scan')->>'result' <> 'matched' then raise exception 'scan not matched'; end if;
  v := public.check_item_code(v_o, '8901234500017', 'typed');
  if v->>'result' <> 'matched' or (v->>'checked')::int <> 2 then raise exception 'second unit not counted: %', v; end if;
  if public.check_item_code(v_o, '8901234500017', 'scan')->>'result' <> 'too_many' then raise exception 'extra unit not caught'; end if;
  -- Milk has no barcode: its item code with a count, or the list.
  v_code := (select item_code from public.products where id = v_milk);
  v := public.check_item_code(v_o, lower(v_code), 'scan', 2);
  if v->>'result' <> 'matched' or (v->>'checked')::int <> 2 then raise exception 'count not set: %', v; end if;
  begin
    perform public.check_item_pick(v_dal_line);
    raise exception 'expected HAS_BARCODE';
  exception when others then
    if sqlerrm <> 'HAS_BARCODE' then raise; end if;
  end;
  v := public.check_item_pick(v_milk_line);
  if (v->>'checked')::int <> 3 or (v->>'complete')::boolean then raise exception 'cold line complete without the bag: %', v; end if;
  v := public.check_item_cold_bag(v_milk_line, true);
  if not (v->>'complete')::boolean or not (public.order_check(v_o)->>'complete')::boolean then raise exception 'check should be complete: %', public.order_check(v_o); end if;
  -- Admins see the typed codes and wrong items; staff do not.
  begin
    perform public.admin_check_log();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select count(*) into v_n from public.admin_check_log(1) l where l.order_id = v_o;
  if v_n <> 3 then raise exception 'typed codes and wrong items for admins: % (expected 3)', v_n; end if;
  -- Now the rider takes it.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_advance_order(v_o, 'picked_up');
  -- The order's cold items: the rider and the customer see them.
  v := public.order_cold(v_o);
  if (v->>'chilled')::int <> 1 or (v->>'frozen')::int <> 0 then raise exception 'cold items wrong: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (public.order_cold(v_o)->>'chilled')::int <> 1 then raise exception 'customer should see the cold items'; end if;
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900071')::text, true);
  begin
    perform public.order_cold(v_o);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then
    if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if;
  end;
  raise notice 'A. check items OK';

  -- ------------------------------------------------------------------ B. Cold chain
  -- A packed cold order waiting longer than the setting: an alert for the store and admins.
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o, 'ready', null, null);
  perform core.run_cold_waits();
  if exists (select 1 from public.console_alerts where kind = 'cold_wait' and details->>'order_id' = v_o::text) then raise exception 'alert too early'; end if;
  update public.order_events set created_at = now() - interval '20 minutes' where order_id = v_o and status = 'ready';
  perform public.run_store_ops_jobs();
  if not exists (select 1 from public.console_alerts where kind = 'cold_wait' and details->>'order_id' = v_o::text and closed_at is null) then raise exception 'cold wait alert missing'; end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(v_store)) a where a->>'kind' = 'cold_wait') then raise exception 'staff should see the cold alert'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_store_ops_settings('{"cold_wait_min": 30}');
  begin
    perform public.admin_update_store_ops_settings('{"cold_wait_min": 0}');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.advance_order(v_o, 'picked_up', null, null);
  perform core.run_cold_waits();
  if exists (select 1 from public.console_alerts where kind = 'cold_wait' and details->>'order_id' = v_o::text and closed_at is null) then raise exception 'cold alert should close once picked up'; end if;
  -- Intake: arrived cold? Not answered: asked; no: refused, not entered.
  select quantity into v_q from public.inventory where store_id = v_store and product_id = v_milk;
  begin
    perform public.staff_record_stock(v_store, v_milk, 'intake', 5, 'cold test');
    raise exception 'expected ARRIVED_COLD_ASK';
  exception when others then
    if sqlerrm <> 'ARRIVED_COLD_ASK' then raise; end if;
  end;
  perform public.staff_record_stock(v_store, v_milk, 'intake', 5, 'cold test', 'BILL-W', null, false, null, null, false);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q then raise exception 'warm stock entered'; end if;
  if not exists (select 1 from public.cold_intake_checks where store_id = v_store and product_id = v_milk and not arrived_cold and quantity = 5) then raise exception 'refusal not kept'; end if;
  -- A purchase order: the warm units are rejected, with a claim.
  insert into public.suppliers (name, lead_time_days) values ('Cold Test Dairy', 1) returning id into v_supplier;
  v_po := public.admin_save_purchase_order(null, v_supplier, v_store, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 6)));
  perform public.admin_set_purchase_order_status(v_po, 'sent');
  begin
    perform public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', (select id from public.purchase_order_lines where purchase_order_id = v_po), 'received', 6)));
    raise exception 'expected ARRIVED_COLD_ASK';
  exception when others then
    if sqlerrm not like 'ARRIVED_COLD_ASK:%' then raise; end if;
  end;
  select quantity into v_q from public.inventory where store_id = v_store and product_id = v_milk;
  v := public.admin_receive_purchase_order(v_po, jsonb_build_array(jsonb_build_object('line_id', (select id from public.purchase_order_lines where purchase_order_id = v_po), 'received', 6, 'arrived_cold', false)));
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q
     or (select quantity_rejected from public.purchase_order_lines where purchase_order_id = v_po) <> 6
     or not exists (select 1 from public.supplier_claims where purchase_order_id = v_po and notes like '%arrived warm%') then
    raise exception 'warm purchase order stock should be rejected: %', v;
  end if;
  -- The CSV import takes the barcode and the cold chain.
  v := public.staff_import_products(jsonb_build_array(jsonb_build_object('row', 2, 'slug', 'storeops-ice-cream', 'name', 'Storeops Ice Cream', 'unit_label', '500 ml',
         'mrp', 20000, 'price', 18000, 'subcategories', jsonb_build_array((select c.slug from public.categories c join public.products p on p.category_id = c.id where p.id = v_milk)),
         'barcode', '8901234500024', 'cold_chain', 'frozen')));
  if (v->>'created')::int <> 1 or (select cold_chain from public.products where slug = 'storeops-ice-cream') <> 'frozen'
     or (select barcode from public.products where slug = 'storeops-ice-cream') <> '8901234500024' then
    raise exception 'import barcode and cold chain wrong: %', v;
  end if;
  v := public.staff_import_products(jsonb_build_array(jsonb_build_object('row', 2, 'slug', 'storeops-ice-cream', 'name', 'Storeops Ice Cream', 'unit_label', '500 ml',
         'mrp', 20000, 'price', 18000, 'subcategories', jsonb_build_array((select c.slug from public.categories c join public.products p on p.category_id = c.id where p.id = v_milk)),
         'barcode', '8901234500017')));
  if jsonb_array_length(v->'errors') <> 1 or (select cold_chain from public.products where slug = 'storeops-ice-cream') <> 'frozen' then
    raise exception 'a barcode on another product should be refused: %', v;
  end if;
  -- The shelf guide takes the field over its guess.
  perform set_config('request.jwt.claim.sub', '', true);
  update public.inventory set listed = true where store_id = v_store and product_id = v_milk;
  if (select cold from public.shelf_guide_core(v_store) c where v_milk = any (c.product_ids)) is distinct from 'chilled'
     or (select reasons->>'cold_set' from public.shelf_guide_core(v_store) c where v_milk = any (c.product_ids)) <> 'product' then
    raise exception 'shelf guide should take the cold chain field';
  end if;
  raise notice 'B. cold chain OK';

  -- ------------------------------------------------------------------ C. 2-day orders at any hour
  update public.stores set opens_at = ((now() at time zone 'Asia/Kolkata')::time + interval '2 hours')::time,
                           closes_at = ((now() at time zone 'Asia/Kolkata')::time + interval '3 hours')::time where id in (v_gd, v_store);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.require_store_open(v_gd);
  begin
    perform public.require_store_open(v_store);
    raise exception 'expected STORE_CLOSED_HOURS';
  exception when others then
    if sqlerrm not like 'STORE_CLOSED_HOURS:%' then raise; end if;
  end;
  if (select state from public.store_open_states(array[v_gd]) ) <> 'open' or (select state from public.store_open_states(array[v_store])) <> 'closed_hours' then
    raise exception 'open states wrong';
  end if;
  -- Closed now (by an admin) still refuses.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_close_store(v_gd, 'other', 'Stock count test');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.require_store_open(v_gd);
    raise exception 'expected STORE_CLOSED';
  exception when others then
    if sqlerrm <> 'STORE_CLOSED' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_open_store(v_gd);
  update public.stores set opens_at = '00:00', closes_at = '00:00' where id in (v_gd, v_store);
  raise notice 'C. 2-day at any hour OK';

  -- ------------------------------------------------------------------ D. Road map
  update public.stores set slots_from_roster = true where id = v_gd;
  v_slot := ((v_day + 2) + (select start_time from public.delivery_slot_windows where store_id = v_gd and is_active order by start_time limit 1)) at time zone 'Asia/Kolkata';
  insert into public.two_day_plans (store_id, window_id, slot_start, slot_end, travel, depart_at, release_at)
  select v_gd, w.id, v_slot, v_slot + (w.end_time - w.start_time), 'straight_line', v_slot - interval '30 minutes', now() - interval '1 minute'
    from public.delivery_slot_windows w where w.store_id = v_gd and w.is_active order by w.start_time limit 1
  returning id into v_plan;
  begin
    perform core.two_day_release(v_plan, v_admin);
    raise exception 'expected ROAD_MAP_OFF';
  exception when others then
    if sqlerrm <> 'ROAD_MAP_OFF' then raise; end if;
  end;
  perform public.run_two_day_jobs();
  if (select status from public.two_day_plans where id = v_plan) <> 'draft' then raise exception 'a straight-line plan was released'; end if;
  if not exists (select 1 from public.console_alerts where kind = 'road_map' and store_id = v_gd and closed_at is null) then raise exception 'road map alert missing'; end if;
  perform public.two_day_road_map_down(v_gd, v_slot, 'down');
  if (select count(*) from public.console_alerts where kind = 'road_map' and store_id = v_gd and closed_at is null) <> 1
     or (select details->>'why' from public.console_alerts where kind = 'road_map' and store_id = v_gd and closed_at is null) <> 'down' then
    raise exception 'one road map alert per godown';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) a where a->>'kind' = 'road_map') then raise exception 'road map alert is for admins'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.two_day_plan_save(v_gd, v_slot, '{"travel": "osrm", "routes": []}'::jsonb, v_admin);
  if exists (select 1 from public.console_alerts where kind = 'road_map' and store_id = v_gd and closed_at is null) then raise exception 'road map alert should close with a road plan'; end if;
  raise notice 'D. road map OK';

  -- ------------------------------------------------------------------ E. 2-day slot view
  v := public.admin_two_day_calendar(v_gd, v_day, 7);
  if jsonb_array_length(v->'slots') = 0 or (v->'slots'->0) ? 'rostered' is false or (v->'slots'->0) ? 'orders' is false then
    raise exception 'calendar wrong: %', v;
  end if;
  if not exists (select 1 from jsonb_array_elements(v->'slots') s where s->'plan'->>'travel' = 'osrm') then raise exception 'calendar should show the plan'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_two_day_calendar(v_gd, v_day, 7);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'E. slot view OK';

  -- ------------------------------------------------------------------ F. Shops
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_update_shop(v_shop, '{"opens_at": "08:00", "closes_at": "21:30", "item_check": true}');
  if (select (opens_at, closes_at, item_check) from public.stores where id = v_shop) is distinct from ('08:00'::time, '21:30'::time, true) then raise exception 'hours not saved'; end if;
  begin
    perform public.partner_update_shop(v_shop, '{"opens_at": "25:99"}');
    raise exception 'expected BAD_HOURS';
  exception when others then
    if sqlerrm <> 'BAD_HOURS' then raise; end if;
  end;
  perform public.partner_update_shop(v_shop, '{"opens_at": "00:00", "closes_at": "00:00"}');
  v_until := public.partner_pause_shop(v_shop, 30);
  if (select is_open from public.stores where id = v_shop) or (select closed_by from public.stores where id = v_shop) <> 'shop'
     or v_until < now() + interval '29 minutes' then
    raise exception 'pause not applied';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.require_store_open(v_shop);
    raise exception 'expected STORE_CLOSED';
  exception when others then
    if sqlerrm <> 'STORE_CLOSED' then raise; end if;
  end;
  -- The pause runs out: ordering opens and the job reopens the shop.
  update public.stores set paused_until = now() - interval '1 minute' where id = v_shop;
  perform public.require_store_open(v_shop);
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_store_ops_jobs();
  if not (select is_open from public.stores where id = v_shop) or (select paused_until from public.stores where id = v_shop) is not null then raise exception 'pause should end by itself'; end if;
  -- The rest of the day, then resumed by hand.
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  v_until := public.partner_pause_shop(v_shop, null);
  if (v_until at time zone 'Asia/Kolkata')::time <> '00:00' then raise exception 'day pause should end at midnight: %', v_until; end if;
  perform public.partner_resume_shop(v_shop);
  if not (select is_open from public.stores where id = v_shop) then raise exception 'resume failed'; end if;
  begin
    perform public.partner_pause_shop(v_shop, 45);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- A holiday today closes the shop (as the shop: it may open again) until tomorrow.
  perform public.partner_set_holiday(v_shop, v_day + 3, true, 'Diwali');
  perform public.partner_set_holiday(v_shop, v_day, true, 'Today');
  if (select is_open from public.stores where id = v_shop) or (select closed_by from public.stores where id = v_shop) <> 'shop' then raise exception 'holiday should close the shop'; end if;
  if jsonb_array_length(public.partner_shop_extras(v_shop)->'holidays') <> 2 then raise exception 'holidays not listed'; end if;
  perform public.partner_resume_shop(v_shop);
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_store_ops_jobs();
  if not (select is_open from public.stores where id = v_shop) then raise exception 'a holiday closes the shop once only'; end if;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_alert_check_done(v_shop);
  if (public.partner_shop_extras(v_shop)->>'alert_checked_at') is null then raise exception 'alert check not kept'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.partner_pause_shop(v_shop, 30);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'F. shops OK';

  -- ------------------------------------------------------------------ G. B2B
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_set_listing(v_shop, v_dal, 10, 16000);
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3)), 'cod')->>'order_id')::uuid;
  v_dal_line := (select id from public.order_items where order_id = v_o);
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_review_order(v_o, '[]', '[]', null);
  begin
    perform public.partner_item_unavailable(v_dal_line, 0);
    raise exception 'expected LAST_ITEM';
  exception when others then
    if sqlerrm <> 'LAST_ITEM' then raise; end if;
  end;
  v := public.partner_item_unavailable(v_dal_line, 2);
  if (select quantity from public.order_items where id = v_dal_line) <> 2 or (v->>'total')::bigint <> (select total from public.orders where id = v_o) then
    raise exception 'item unavailable wrong: %', v;
  end if;
  -- The shop chose the check: it cannot send the order out unchecked.
  perform public.partner_advance_order(v_o, 'accepted');
  perform public.partner_advance_order(v_o, 'packing');
  perform public.partner_advance_order(v_o, 'ready');
  begin
    perform public.partner_advance_order(v_o, 'picked_up');
    raise exception 'expected ITEMS_NOT_CHECKED';
  exception when others then
    if sqlerrm <> 'ITEMS_NOT_CHECKED' then raise; end if;
  end;
  perform public.check_item_code(v_o, '8901234500017', 'scan', 2);
  perform public.partner_advance_order(v_o, 'picked_up');
  perform public.partner_advance_order(v_o, 'out_for_delivery');
  perform public.partner_advance_order(v_o, 'delivered', 'cash');
  -- A proven complaint: an admin refunds one dal on a ticket; it is charged back to the shop.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_ticket := public.create_support_ticket(v_o, 'missing_item', 'One dal missing',
                jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)), array[v_user::text || '/d.jpg']);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_refund(v_ticket, 16000, 'wallet', jsonb_build_array(jsonb_build_object('order_item_id', v_dal_line, 'quantity', 1)));
  if (select amount from public.shop_clawbacks where order_id = v_o) is distinct from 16000::bigint then raise exception 'clawback missing'; end if;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  if jsonb_array_length(public.partner_clawbacks(v_shop)) <> 1 then raise exception 'the shop should see its clawback'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_decide_clawback((select id from public.shop_clawbacks where order_id = v_o), 'waived', null);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_decide_clawback((select id from public.shop_clawbacks where order_id = v_o), 'waived', 'Rider dropped it');
  if (select status from public.shop_clawbacks where order_id = v_o) <> 'waived' or jsonb_array_length(public.admin_clawbacks('open')) <> 0 then raise exception 'waive failed'; end if;
  raise notice 'G. B2B OK';
end $$;
rollback;
