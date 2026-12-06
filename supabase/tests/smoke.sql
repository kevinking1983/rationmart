-- Runs after migrations + seed in CI against a stub auth schema. Exercises the
-- order lifecycle end to end and asserts the numbers.
\set ON_ERROR_STOP on
-- The Wallet switch starts Off (0114). These tests, and the ones after them, were written for a wallet
-- that is On: switch it on once here. wallet-switch.sql checks what Off does.
update public.wallet_settings set is_on = true;
-- pricing build (0141): these tests, and the ones after them, were written for each store's own fees
-- (no minimum order, ₹20 below the store's minimum, its delivery fee and free-delivery limit, and ₹5
-- that carry bags now are): the seed stores keep them as their overrides in Pricing and margins.
-- pricing.sql tests the decided city-wide values on stores of its own.
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
insert into auth.users (phone) values ('919999900001'), ('919999900011'), ('919999900012'), ('919999900013'), ('919999900098'), ('919999900099'), ('919999900097'), ('919999900096');
update public.profiles set role = 'admin' where phone = '919999900099';
update public.profiles set role = 'store_staff' where phone = '919999900098';
update public.profiles set role = 'support' where phone = '919999900096';
update public.profiles set role = 'rider' where phone in ('919999900011', '919999900012', '919999900013');
-- The admin is also the company owner: only the owner changes global roles (People, below).
insert into public.owners (user_id) select id from public.profiles where phone = '919999900099';
-- Store staff work only where they are assigned: here, the RC01 dark store.
insert into public.store_members (store_id, user_id, role)
select s.id, p.id, 'staff' from public.stores s, public.profiles p where s.code = 'RC01' and p.phone = '919999900098';

do $$
declare
  v_user uuid := (select id from auth.users where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_placed jsonb;
  v_order uuid;
  v_cancel jsonb;
begin
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
    values (v_user, '12 MG Road', 'Bengaluru', 'KA', '560001', 12.9750, 77.6000) returning id into v_addr;

  -- serviceability
  if (select count(*) from public.serving_store(12.975, 77.60)) <> 1 then raise exception 'expected one serving store'; end if;
  if (select code from public.serving_store(12.975, 77.60)) <> 'RC01' then raise exception 'nearest store should win over the nationwide test store'; end if;
  if (select count(*) from public.serving_store(51.5, -0.1)) <> 0 then raise exception 'expected no serving store outside India'; end if;

  -- online order with first-order coupon: 16500 + 2*2700 = 21900, -5000, free delivery, +500 handling, +1000 tip = 18400
  v_placed := public.place_order(v_user, v_store, v_addr,
    jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1), jsonb_build_object('product_id', v_milk, 'quantity', 2)),
    'upi', 'WELCOME50', 1000, null);
  v_order := (v_placed->>'order_id')::uuid;
  if (v_placed->>'total')::bigint <> 18400 then raise exception 'unexpected total %', v_placed->>'total'; end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> 2 then raise exception 'milk not reserved'; end if;

  perform public.attach_provider_order(v_order, 'order_test');
  if public.confirm_payment(v_order, 'order_test', 'pay_test', 'upi', null) <> 'placed' then raise exception 'confirm failed'; end if;
  if public.confirm_payment(v_order, 'order_test', 'pay_test', 'upi', null) <> 'placed' then raise exception 'confirm not idempotent'; end if;

  -- Once ordered is ordered (0054): the customer cannot cancel a paid order; the store's tools can.
  begin
    perform public.cancel_order(v_order, v_user, 'test', true);
    raise exception 'expected ORDER_CANNOT_BE_CANCELLED';
  exception when others then
    if sqlerrm <> 'ORDER_CANNOT_BE_CANCELLED' then raise; end if;
  end;
  v_cancel := public.cancel_order(v_order, null, 'test', false);
  if (v_cancel->>'refund_online')::bigint <> 18400 then raise exception 'refund amount wrong'; end if;
  if (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_order and r.status = 'pending' and r.amount = 18400) <> 1 then
    raise exception 'cancelling a paid order should queue one refund';
  end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> 0 then raise exception 'stock not released'; end if;
  if (select used_count from public.coupons where code = 'WELCOME50') <> 0 then raise exception 'coupon use not reverted'; end if;

  -- COD small order: 2700 + 2500 delivery + 2000 small order + 500 handling = 7700
  v_placed := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod', null, 0, null);
  if (v_placed->>'total')::bigint <> 7700 then raise exception 'unexpected cod total %', v_placed->>'total'; end if;
  v_order := (v_placed->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_user, null);
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> 49 then raise exception 'stock not decremented'; end if;
  if (select status from public.payments where order_id = v_order) <> 'captured' then raise exception 'cod not captured'; end if;

  -- over-ordering must fail
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 50)), 'cod', null, 0, null);
    raise exception 'expected OUT_OF_STOCK';
  exception when others then
    if sqlerrm not like 'OUT_OF_STOCK%' then raise; end if;
  end;

  -- automatic rider assignment around RATION Central (12.9716, 77.5946)
  declare
    v_a uuid := (select id from public.profiles where phone = '919999900011');
    v_b uuid := (select id from public.profiles where phone = '919999900012');
    v_c uuid := (select id from public.profiles where phone = '919999900013');
  begin
    insert into public.rider_locations (rider_id, lat, lng, is_online) values
      (v_a, 12.9720, 77.5950, true),   -- about 60 m away
      (v_b, 12.9800, 77.6000, true),   -- about 1.1 km away
      (v_c, 12.9717, 77.5947, false);  -- closest, but offline
    v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    perform public.advance_order(v_order, 'accepted', null, null);
    if (select rider_id from public.orders where id = v_order) is not null then raise exception 'assigned before packing'; end if;
    perform public.advance_order(v_order, 'packing', null, null);
    if (select rider_id from public.orders where id = v_order) is distinct from v_a then raise exception 'nearest online rider should be assigned at packing'; end if;

    perform set_config('request.jwt.claim.sub', v_a::text, true);
    perform public.rider_decline_order(v_order, 'tyre puncture');
    if (select rider_id from public.orders where id = v_order) is distinct from v_b then raise exception 'decline should hand over to the next rider'; end if;
    perform set_config('request.jwt.claim.sub', v_b::text, true);
    perform public.rider_decline_order(v_order, null);
    if (select rider_id from public.orders where id = v_order) is not null then raise exception 'decliners and offline riders must not be assigned'; end if;

    perform set_config('request.jwt.claim.sub', v_c::text, true);
    perform public.rider_set_online(true, 12.9717, 77.5947);
    if (select rider_id from public.orders where id = v_order) is distinct from v_c then raise exception 'going online should pick up the waiting order'; end if;
    perform set_config('request.jwt.claim.sub', '', true);

    -- a rider with a stale location is skipped; a busy rider (c) is skipped (with grouping off:
    -- grouping, 0071, would put this order on c's trip; supabase/tests/rider-trips.sql tests that)
    update public.delivery_rules set group_on = false where id;
    update public.rider_locations set updated_at = now() - interval '20 minutes' where rider_id = v_a;
    v_cancel := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
    perform public.advance_order((v_cancel->>'order_id')::uuid, 'packing', null, null);
    if (select rider_id from public.orders where id = (v_cancel->>'order_id')::uuid) is distinct from v_b then raise exception 'stale or busy riders must be skipped'; end if;
    update public.delivery_rules set group_on = true where id;

    if has_function_privilege('authenticated', 'public.auto_assign_rider(uuid)', 'execute') then
      raise exception 'auto_assign_rider must not be callable by authenticated';
    end if;
  end;

  -- catalog: every product is on its primary shelf; "coming soon" products cannot be ordered
  if exists (select 1 from public.products p where not exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = p.category_id)) then
    raise exception 'product missing from its primary shelf';
  end if;
  update public.products set orderable = false where id = v_milk;
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod', null, 0, null);
    raise exception 'expected NOT_ORDERABLE';
  exception when others then
    if sqlerrm not like 'NOT_ORDERABLE%' then raise; end if;
  end;
  update public.products set orderable = true where id = v_milk;

  -- admin CSV import: creates brand + product on two shelves with stock; bad rows are reported, not fatal
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_res jsonb;
    v_rows jsonb := jsonb_build_array(
      jsonb_build_object('row', 2, 'slug', 'smoke-test-ghee-500ml', 'name', 'Smoke Test Ghee', 'brand', 'Smoke Brand',
        'subcategories', jsonb_build_array('oil-ghee-masala-desi-ghee', 'oil-ghee-masala-cow-ghee'), 'unit_label', '500 ml',
        'mrp', 35000, 'price', 33000, 'tax_rate', 5, 'tags', jsonb_build_array('ghee'), 'is_veg', true, 'stock', 7),
      jsonb_build_object('row', 3, 'slug', 'smoke-bad-row', 'name', 'Bad Row', 'subcategories', jsonb_build_array('no-such-shelf'),
        'unit_label', '1 pc', 'mrp', 1000, 'price', 900));
  begin
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    v_res := public.staff_import_products(v_rows, v_store);
    if (v_res->>'created')::int <> 1 or (v_res->>'brands_created')::int <> 1 or jsonb_array_length(v_res->'errors') <> 1 then
      raise exception 'import result unexpected: %', v_res;
    end if;
    if (select count(*) from public.product_categories pc join public.products p on p.id = pc.product_id where p.slug = 'smoke-test-ghee-500ml') <> 2 then
      raise exception 'import should place the product on both shelves';
    end if;
    if (select quantity from public.inventory i join public.products p on p.id = i.product_id where p.slug = 'smoke-test-ghee-500ml' and i.store_id = v_store) <> 7 then
      raise exception 'import should set stock';
    end if;
    v_res := public.staff_import_products(jsonb_build_array(v_rows->0 || jsonb_build_object('price', 31000, 'subcategories', jsonb_build_array('oil-ghee-masala-desi-ghee'))), v_store);
    if (v_res->>'updated')::int <> 1 or (select price from public.products where slug = 'smoke-test-ghee-500ml') <> 31000
       or (select count(*) from public.product_categories pc join public.products p on p.id = pc.product_id where p.slug = 'smoke-test-ghee-500ml') <> 1 then
      raise exception 're-import should update price and shelves: %', v_res;
    end if;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      perform public.staff_import_products(v_rows, v_store);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- security and money rules (migration 0011)
  -- customers may edit their name, never their wallet or role
  if has_column_privilege('authenticated', 'public.profiles', 'wallet_balance', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE') then
    raise exception 'profile column grants are wrong';
  end if;

  -- the confirmed total must match
  begin
    v_placed := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi', null, 0, null, 999);
    raise exception 'expected PRICE_CHANGED';
  exception when others then
    if sqlerrm not like 'PRICE_CHANGED:%' then raise; end if;
  end;

  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
    v_o uuid;
    v_total bigint;
    v_r record;
    v_n integer;
  begin
    v_placed := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi', null, 0, null, null);
    v_total := (v_placed->>'total')::bigint;
    v_placed := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi', null, 0, null, v_total);
    v_o := (v_placed->>'order_id')::uuid;

    -- the customer pays twice: the second payment is refunded in full, once
    perform public.attach_provider_order(v_o, 'order_dup');
    if public.confirm_payment(v_o, 'order_dup', 'pay_dup_a', 'upi', null, v_total) <> 'placed' then raise exception 'first payment should place the order'; end if;
    if public.confirm_payment(v_o, 'order_dup', 'pay_dup_b', 'upi', null, v_total) <> 'placed' then raise exception 'duplicate payment changed the order'; end if;
    perform public.confirm_payment(v_o, 'order_dup', 'pay_dup_b', 'upi', null, v_total);
    if (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id where p.provider_payment_id = 'pay_dup_b' and r.amount = v_total) <> 1 then
      raise exception 'duplicate payment should be refunded exactly once';
    end if;
    if exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.provider_payment_id = 'pay_dup_a') then
      raise exception 'the payment that placed the order must not be refunded';
    end if;

    -- the worker: a failed attempt backs off; a success marks the payment refunded
    update public.refunds set next_attempt_at = now() + interval '1 hour' where status = 'pending';
    update public.refunds set next_attempt_at = now() where payment_id = (select id from public.payments where provider_payment_id = 'pay_dup_b');
    select * into v_r from public.claim_due_refunds(10);
    if v_r.provider_payment_id <> 'pay_dup_b' or v_r.attempts <> 1 then raise exception 'claim returned %', to_jsonb(v_r); end if;
    if public.record_refund_attempt(v_r.refund_id, null, null, 'gateway timeout') <> 'pending' then raise exception 'failed attempt should go back to pending'; end if;
    if (select count(*) from public.claim_due_refunds(10)) <> 0 then raise exception 'a failed refund must wait before the next attempt'; end if;
    update public.refunds set next_attempt_at = now() where id = v_r.refund_id;
    select * into v_r from public.claim_due_refunds(10);
    if v_r.attempts <> 2 then raise exception 'second attempt not counted'; end if;
    perform public.record_refund_attempt(v_r.refund_id, 'rfnd_test_1', 'pending', null);
    if (select status from public.refunds where id = v_r.refund_id) <> 'submitted' then raise exception 'accepted refund should be submitted'; end if;
    perform public.record_refund_event('rfnd_test_1', null, true, null);
    if (select status from public.payments where provider_payment_id = 'pay_dup_b') <> 'refunded' then raise exception 'payment should be refunded once the refund is processed'; end if;
    if (select status from public.payments where provider_payment_id = 'pay_dup_a') <> 'captured' then raise exception 'the original payment must stay captured'; end if;
    begin
      perform public.queue_refund((select id from public.payments where provider_payment_id = 'pay_dup_a'), v_total + 1, 'too much');
      raise exception 'expected REFUND_EXCEEDS_PAYMENT';
    exception when others then
      if sqlerrm not like 'REFUND_EXCEEDS_PAYMENT%' then raise; end if;
    end;

    -- orders only move forward; store staff one step at a time
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    begin
      perform public.staff_advance_order(v_o, 'packing', null);
      raise exception 'expected INVALID_TRANSITION';
    exception when others then
      if sqlerrm not like 'INVALID_TRANSITION%' then raise; end if;
    end;
    perform public.staff_advance_order(v_o, 'accepted', null);
    perform public.staff_advance_order(v_o, 'packing', null);
    begin
      perform public.staff_advance_order(v_o, 'accepted', null);
      raise exception 'expected INVALID_TRANSITION';
    exception when others then
      if sqlerrm not like 'INVALID_TRANSITION%' then raise; end if;
    end;
    -- store staff cannot import into the shared catalogue
    begin
      perform public.staff_import_products('[]'::jsonb, v_store);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    -- The items are checked first (0088: an unchecked order cannot leave the store).
    insert into public.order_item_checks (order_item_id, order_id, checked, cold_bag)
    select id, order_id, quantity, true from public.order_items where order_id = v_o and quantity > 0;
    perform public.staff_advance_order(v_o, 'delivered', null);
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      perform public.advance_order(v_o, 'delivered', null, null);
      raise exception 'expected INVALID_TRANSITION';
    exception when others then
      if sqlerrm not like 'INVALID_TRANSITION%' then raise; end if;
    end;

    -- a payment that arrives after the order was closed (the customer cancelled the payment sheet) is refunded
    v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi', null, 0, null)->>'order_id')::uuid;
    perform public.attach_provider_order(v_o, 'order_late');
    perform public.cancel_order(v_o, v_user, 'changed my mind', true);
    if (select status from public.payments where order_id = v_o) <> 'failed' then raise exception 'open payment attempt should close on cancel'; end if;
    if public.confirm_payment(v_o, 'order_late', 'pay_late', 'upi', null, null) <> 'cancelled' then raise exception 'late payment must not revive the order'; end if;
    if (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id where p.provider_payment_id = 'pay_late' and r.status = 'pending') <> 1 then
      raise exception 'late payment should be refunded';
    end if;

    -- unpaid orders expire and release their stock
    v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 3)), 'card', null, 0, null)->>'order_id')::uuid;
    v_n := (select reserved from public.inventory where store_id = v_store and product_id = v_milk);
    update public.orders set created_at = now() - interval '1 hour' where id = v_o;
    if public.expire_unpaid_orders(30) <> 1 then raise exception 'expected one expired order'; end if;
    if (select status from public.orders where id = v_o) <> 'cancelled' then raise exception 'unpaid order should be cancelled'; end if;
    if (select reserved from public.inventory where store_id = v_store and product_id = v_milk) <> v_n - 3 then raise exception 'expiry should release stock'; end if;

    -- store prices never exceed MRP, and follow an MRP cut
    begin
      update public.inventory set price_override = 19001 where store_id = v_store and product_id = v_dal;
      raise exception 'expected PRICE_ABOVE_MRP';
    exception when others then
      if sqlerrm not like 'PRICE_ABOVE_MRP%' then raise; end if;
    end;
    update public.inventory set price_override = 19000 where store_id = v_store and product_id = v_dal;
    update public.products set mrp = 18000, price = least(price, 18000) where id = v_dal;
    if (select price_override from public.inventory where store_id = v_store and product_id = v_dal) <> 18000 then raise exception 'store price should follow the MRP cut'; end if;
  end;

  -- group foundations (migration 0012): brand order numbers, entity stamps, tax snapshot
  declare
    v_o record;
    v_line record;
    v_fy text := lpad((core.financial_year() % 100)::text, 2, '0');
    v_company jsonb := public.company_details();
  begin
    select * into v_o from public.orders order by created_at desc limit 1;
    if v_o.order_number !~ ('^RT' || v_fy || '[0-9]{12}$') then raise exception 'unexpected order number %', v_o.order_number; end if;
    if v_o.brand_id is distinct from public.default_brand_id()
       or v_o.legal_entity_id is distinct from (select id from core.legal_entities where code = 'ZRP') then
      raise exception 'order not stamped with brand and legal entity';
    end if;
    if exists (select 1 from public.payments where legal_entity_id is null) then raise exception 'payment not stamped with legal entity'; end if;
    if (select count(distinct order_number) from public.orders) <> (select count(*) from public.orders) then raise exception 'order numbers repeat'; end if;
    select * into v_line from public.order_items oi join public.products p on p.id = oi.product_id where p.tax_rate = 5 limit 1;
    if v_line is null then
      -- no 5% line among the orders
      select * into v_line from public.order_items limit 1;
    end if;
    if v_line.taxable_value + v_line.tax_amount <> v_line.line_total then raise exception 'tax snapshot does not add up'; end if;
    if core.next_document_number(public.default_brand_id(), 'invoice', '2027-03-31 23:00+05:30') <> 'RTI260000001'
       or core.next_document_number(public.default_brand_id(), 'invoice', '2027-04-01 00:30+05:30') <> 'RTI270000001' then
      raise exception 'invoice numbers should restart each financial year';
    end if;
    if v_company->>'legal_name' <> 'Z Rainbow Pride Private Limited' or v_company->>'brand' <> 'RationMart' then raise exception 'company details wrong: %', v_company; end if;
    if (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'order_events' and column_name = 'id') <> 'uuid' then raise exception 'order_events should use uuid keys'; end if;
    if has_function_privilege('authenticated', 'core.next_document_number(uuid, text, timestamptz)', 'execute') then raise exception 'numbering must not be callable by clients'; end if;
    if not has_function_privilege('anon', 'public.company_details(text)', 'execute') then raise exception 'company details should be public'; end if;
  end;

  -- sections, invites, 2-day slots and the stock register (migration 0013)
  declare
    v_godown uuid := (select id from public.stores where code = 'GD01');
    v_slot record;
    v_o uuid;
    v_res jsonb;
    v_qty int;
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
  begin
    if (select count(*) from public.serving_locations(12.975, 77.60)) <> 2
       or (select code from public.serving_locations(12.975, 77.60) where channel = 'two_day') <> 'GD01'
       or (select code from public.serving_locations(12.975, 77.60) where channel = 'ten_min') <> 'RC01' then
      raise exception 'expected the nearest dark store and godown';
    end if;
    if (select auto_assign_riders from public.stores where id = v_godown) then raise exception 'godowns must not auto-assign riders'; end if;

    -- a 2-day order needs a bookable slot and is promised for the slot's end
    begin
      perform public.place_order(v_user, v_godown, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null, null, null);
      raise exception 'expected SLOT_REQUIRED';
    exception when others then
      if sqlerrm not like 'SLOT_REQUIRED%' then raise; end if;
    end;
    select * into v_slot from public.available_slots(v_godown) limit 1;
    if v_slot.remaining <> 30 then raise exception 'unexpected slot capacity %', to_jsonb(v_slot); end if;
    v_res := public.place_order(v_user, v_godown, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod', null, 0, null, null, v_slot.slot_start);
    v_o := (v_res->>'order_id')::uuid;
    if (select channel from public.orders where id = v_o) <> 'two_day'
       or (select promised_at from public.orders where id = v_o) <> v_slot.slot_end then
      raise exception 'two_day order not stamped with channel and slot';
    end if;
    if (select remaining from public.available_slots(v_godown) where slot_start = v_slot.slot_start) <> 29 then raise exception 'slot booking not counted'; end if;
    begin
      perform public.place_order(v_user, v_godown, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null, null, now() + interval '3 hours');
      raise exception 'expected SLOT_UNAVAILABLE';
    exception when others then
      if sqlerrm not like 'SLOT_UNAVAILABLE%' then raise; end if;
    end;
    -- customers cannot pick a farther dark store than the nearest one
    begin
      perform public.place_order(v_user, (select id from public.stores where code = 'TEST01'), v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
      raise exception 'expected ADDRESS_NOT_SERVICEABLE';
    exception when others then
      if sqlerrm not like 'ADDRESS_NOT_SERVICEABLE%' then raise; end if;
    end;

    -- invite-only: blocked until invited; a switched-off section is closed to everyone but staff
    update public.sections set invite_only = true where channel = 'ten_min';
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    if (select has_access from public.section_status() where channel = 'ten_min') then raise exception 'uninvited user should not have access'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
      raise exception 'expected INVITE_ONLY';
    exception when others then
      if sqlerrm not like 'INVITE_ONLY%' then raise; end if;
    end;
    insert into public.invites (phone, channels) values ('919999900001', array['ten_min']);
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
    update public.sections set is_enabled = false where channel = 'ten_min';
    begin
      perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
      raise exception 'expected SECTION_CLOSED';
    exception when others then
      if sqlerrm not like 'SECTION_CLOSED%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    perform public.join_waitlist('ten_min', 12.975, 77.60, '560001');
    perform public.join_waitlist('ten_min', 12.975, 77.60, null);
    if not (select on_waitlist from public.section_status() where channel = 'ten_min') then raise exception 'waitlist not recorded'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    update public.sections set is_enabled = true, invite_only = false where channel = 'ten_min';

    -- stock register: intake, damage, transfer and count are logged; sales come from deliveries.
    -- Only admins (and support agents through a ticket) change stock at RATION locations.
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    begin
      perform public.staff_record_stock(v_store, v_milk, 'intake', 1, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900099')::text, true);
    perform public.staff_record_stock(v_godown, v_milk, 'intake', 100, 'Supplier delivery', 'BILL-77', 2100);
    perform public.staff_record_stock(v_godown, v_milk, 'damage', 4, 'Burst pouches');
    -- transfer build (0172): the transfer is a one-line sheet, on the way until the store confirms it.
    perform set_config('test.sheet', public.staff_transfer_stock(v_godown, v_store, v_milk, 20, 'Morning top-up')::text, true);
    perform public.staff_confirm_transfer(current_setting('test.sheet')::uuid, (select jsonb_agg(jsonb_build_object('line_id', l.id, 'received', l.quantity_sent))
                                            from public.stock_transfer_lines l where l.transfer_id = current_setting('test.sheet')::uuid), null);
    perform public.staff_count_stock(v_godown, v_milk, 120, null);
    begin
      perform public.staff_record_stock(v_godown, v_dal, 'outtake', 1000, null);
      raise exception 'expected INVALID_QUANTITY';
    exception when others then
      if sqlerrm not like 'INVALID_QUANTITY%' then raise; end if;
    end;
    -- an admin may go below what open orders hold, without a reason or a confirmation (never below 0)
    -- (the 2-day order above holds 2 dal here; put the stock back afterwards so it can still be delivered)
    v_qty := (select quantity from public.inventory where store_id = v_godown and product_id = v_dal);
    if public.staff_count_stock(v_godown, v_dal, 0) <> 0 then raise exception 'admin count to 0 should apply'; end if;
    update public.inventory set quantity = v_qty where store_id = v_godown and product_id = v_dal;
    perform set_config('request.jwt.claim.sub', '', true);
    if (select string_agg(kind || ':' || quantity, ',' order by created_at) from public.stock_movements where store_id = v_godown and product_id = v_milk and kind <> 'opening')
       <> 'intake:100,damage:-4,transfer_out:-20,count:-6' then
      raise exception 'unexpected godown register: %', (select string_agg(kind || ':' || quantity, ',' order by created_at) from public.stock_movements where store_id = v_godown and product_id = v_milk);
    end if;
    if (select quantity from public.inventory where store_id = v_godown and product_id = v_milk) <> 120 then raise exception 'godown stock should match the count'; end if;
    if not exists (select 1 from public.stock_movements where store_id = v_store and product_id = v_milk and kind = 'transfer_in' and quantity = 20) then raise exception 'transfer not received'; end if;
    perform public.advance_order(v_o, 'delivered', null, null);
    if not exists (select 1 from public.stock_movements m join public.orders o on o.order_number = m.reference where o.id = v_o and m.kind = 'sale' and m.quantity = -2) then
      raise exception 'delivery should be logged as a sale';
    end if;
    if current_setting('ration.stock_kind', true) <> '' then raise exception 'stock context leaked'; end if;
  end;

  -- B2B, photo orders, collection (migrations 0014-0015)
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
    v_partner uuid := (select id from public.profiles where phone = '919999900097');
    v_rider uuid := (select id from public.profiles where phone = '919999900011');
    v_shop uuid;
    v_bread uuid := (select id from public.products where slug = 'brown-bread');
    v_res jsonb;
    v_o uuid;
    v_dal_line uuid;
    v_milk_line uuid;
    v_req uuid;
    v_rec record;
  begin
    insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, min_order_amount, delivery_fee, free_delivery_above)
    values ('Smoke Wholesale', 'RTS1', 'Market Road', 12.9760, 77.6010, 10000, 'retailer', 'self', 10000, 3000, 500000) returning id into v_shop;
    update public.stores set gstin = '29AAACR1234A1Z5' where id = v_shop;
    delete from public.inventory where store_id = v_shop;
    update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';

    -- HQ links the retailer's staff; they list products (never above MRP)
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.admin_add_store_member(v_shop, '9999900097', 'owner');
    if (select role from public.profiles where id = v_partner) <> 'partner' then raise exception 'partner role not set'; end if;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.partner_set_listing(v_shop, v_dal, 10, 16000);
    perform public.partner_set_listing(v_shop, v_milk, 10, null);
    perform public.partner_set_listing(v_shop, v_bread, 5, null);
    begin
      perform public.partner_set_listing(v_store, v_dal, 10, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', '', true);
    if not exists (select 1 from public.b2b_retailers(12.975, 77.60) where code = 'RTS1') then raise exception 'retailer should serve this point'; end if;

    -- a business profile is needed; the order waits for the retailer
    begin
      perform public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3)), 'cod');
      raise exception 'expected BUSINESS_PROFILE_REQUIRED';
    exception when others then
      if sqlerrm not like 'BUSINESS_PROFILE_REQUIRED%' then raise; end if;
    end;
    insert into public.business_profiles (user_id, business_name, gstin, business_type) values (v_user, 'Smoke Cafe', '29ABCDE1234F1ZW', 'tea_cafe');  -- a type too: the B2B gate needs one (0185)
    -- 3 x 16000 + 2 x 2700 = 53400, delivery 3000 => 56400
    v_res := public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3), jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'cod', null, 56400);
    v_o := (v_res->>'order_id')::uuid;
    if v_res->>'status' <> 'awaiting_confirmation' or (select channel from public.orders where id = v_o) <> 'b2b'
       or (select business_snapshot->>'business_name' from public.orders where id = v_o) <> 'Smoke Cafe' then
      raise exception 'b2b order not created as expected: %', v_res;
    end if;
    -- a shop that reviews every order does not keep stock in RATION: nothing is held
    if (select reserved from public.inventory where store_id = v_shop and product_id = v_dal) <> 0 then raise exception 'review shops must not hold stock'; end if;
    begin
      perform public.advance_order(v_o, 'accepted', null, null);
      raise exception 'expected INVALID_TRANSITION';
    exception when others then
      if sqlerrm not like 'INVALID_TRANSITION%' then raise; end if;
    end;

    -- only the shop's own staff can review it; it reduces dal and swaps milk for bread
    select id into v_dal_line from public.order_items where order_id = v_o and product_id = v_dal;
    select id into v_milk_line from public.order_items where order_id = v_o and product_id = v_milk;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      perform public.partner_review_order(v_o, '[]', '[]', null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    if public.partner_review_order(v_o,
         jsonb_build_array(jsonb_build_object('item_id', v_dal_line, 'quantity', 2), jsonb_build_object('item_id', v_milk_line, 'quantity', 0)),
         jsonb_build_array(jsonb_build_object('substitute_for', v_milk_line, 'product_id', v_bread, 'quantity', 1)), 'No milk today') <> 'awaiting_customer' then
      raise exception 'changes should go to the customer';
    end if;
    if (public.partner_order_contact(v_o)->'business'->>'gstin') <> '29ABCDE1234F1ZW' then raise exception 'partner should see the business details'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    -- 2 x 16000 + bread; prices unchanged
    if (select subtotal from public.orders where id = v_o) <> 32000 + (select price from public.products where id = v_bread)
       or (select unit_price from public.order_items where id = v_dal_line) <> 16000
       or (select original_quantity from public.order_items where id = v_dal_line) <> 3 then
      raise exception 'proposal totals wrong';
    end if;
    if (select reserved from public.inventory where store_id = v_shop and product_id = v_milk) <> 0
       or (select reserved from public.inventory where store_id = v_shop and product_id = v_bread) <> 0 then
      raise exception 'a review shop''s proposal must not hold stock';
    end if;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    if public.respond_to_proposal(v_o, true, null) <> 'placed' then raise exception 'accepted cod proposal should be placed'; end if;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.partner_advance_order(v_o, 'accepted');
    perform public.partner_advance_order(v_o, 'packing');
    perform public.partner_advance_order(v_o, 'ready');
    perform public.partner_advance_order(v_o, 'picked_up');
    perform public.partner_advance_order(v_o, 'out_for_delivery');
    begin
      perform public.partner_advance_order(v_o, 'delivered');
      raise exception 'expected COLLECTION_REQUIRED';
    exception when others then
      if sqlerrm not like 'COLLECTION_REQUIRED%' then raise; end if;
    end;
    perform public.partner_advance_order(v_o, 'delivered', 'upi');
    perform set_config('request.jwt.claim.sub', '', true);
    if (select collected_via from public.payments where order_id = v_o) <> 'upi' then raise exception 'collection not recorded'; end if;

    -- online B2B: confirmed unchanged -> pay within 2 hours -> placed
    v_o := (public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi')->>'order_id')::uuid;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    if public.partner_review_order(v_o) <> 'pending_payment' then raise exception 'online b2b order should wait for payment'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    if (select respond_by from public.orders where id = v_o) < now() + interval '100 minutes' then raise exception 'payment window should be 2 hours'; end if;
    if exists (select 1 from public.stale_unpaid_orders(30) where order_id = v_o) then raise exception 'confirmed order must not expire after 30 minutes'; end if;
    perform public.attach_provider_order(v_o, 'order_b2b');
    if public.confirm_payment(v_o, 'order_b2b', 'pay_b2b', 'upi', null, null) <> 'placed' then raise exception 'payment should place the b2b order'; end if;

    -- a retailer that does not answer in time: cancelled, stock released
    v_o := (public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
    update public.orders set respond_by = now() - interval '1 minute' where id = v_o;
    if public.expire_proposals() < 1 then raise exception 'expected an expired proposal'; end if;
    if (select status from public.orders where id = v_o) <> 'cancelled' then raise exception 'unanswered b2b order should be cancelled'; end if;
    if (select reserved from public.inventory where store_id = v_shop and product_id = v_dal) <> 0 then raise exception 'review shops must not hold stock'; end if;

    -- photo order (10 min): staff builds the bill, the customer accepts
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      perform public.create_photo_request(v_store, v_addr, array['someone-else/list.jpg'], null);
      raise exception 'expected BAD_REQUEST';
    exception when others then
      if sqlerrm not like 'BAD_REQUEST%' then raise; end if;
    end;
    v_req := public.create_photo_request(v_store, v_addr, array[v_user::text || '/list.jpg'], 'Usual monthly list');
    if not public.order_photo_access(v_user::text || '/list.jpg', true) then raise exception 'customer should upload to own folder'; end if;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    if public.order_photo_access(v_user::text || '/list.jpg', false) then raise exception 'other shops must not see the photo'; end if;
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    if not public.order_photo_access(v_user::text || '/list.jpg', false) then raise exception 'staff of the store should see the photo'; end if;
    -- photocall build (0121): the store always calls; the bill goes only once the list is confirmed.
    perform public.record_photo_call(v_req, 'confirmed', 'Usual brands', null);
    v_o := public.bill_photo_request(v_req, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)));
    perform set_config('request.jwt.claim.sub', '', true);
    -- 16500 + 2500 delivery (below 19900) + 500 handling + 2000 small order (below 9900? no) => compare with recompute
    if (select status from public.orders where id = v_o) <> 'awaiting_customer' or (select channel from public.orders where id = v_o) <> 'ten_min'
       or (select handling_fee from public.orders where id = v_o) < 500 or (select status from public.photo_requests where id = v_req) <> 'billed' then
      raise exception 'photo bill not created as expected';
    end if;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    if public.respond_to_proposal(v_o, true, 'upi') <> 'pending_payment' then raise exception 'online acceptance should wait for payment'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    if (select status from public.photo_requests where id = v_req) <> 'accepted'
       or (select count(*) from public.payments where order_id = v_o and provider = 'razorpay' and status = 'created') <> 1 then
      raise exception 'acceptance should switch to an online payment';
    end if;

    -- B2B photo order billed by total with the retailer's own bill
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    v_req := public.create_photo_request(v_shop, v_addr, array[v_user::text || '/b2b.jpg'], null);
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.record_photo_call(v_req, 'confirmed', null, null);  -- photocall build (0121): always call
    v_o := public.bill_photo_request(v_req, null, 50000, 'bills/' || v_shop::text || '/bill-1.jpg');
    perform set_config('request.jwt.claim.sub', '', true);
    if (select subtotal from public.orders where id = v_o) <> 50000 or (select total from public.orders where id = v_o) <> 53000 then raise exception 'billed-by-total order wrong'; end if;

    -- rider records cash; reconciliation shows it until handed over
    v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
    update public.orders set rider_id = v_rider where id = v_o;
    perform public.advance_order(v_o, 'out_for_delivery', null, null);
    perform set_config('request.jwt.claim.sub', v_rider::text, true);
    begin
      perform public.rider_advance_order(v_o, 'delivered', null);
      raise exception 'expected COLLECTION_REQUIRED';
    exception when others then
      if sqlerrm not like 'COLLECTION_REQUIRED%' then raise; end if;
    end;
    -- At the door (0073): the rider's reported location is at the customer's pin.
    insert into public.rider_locations (rider_id, lat, lng)
    select v_rider, (address_snapshot->>'lat')::float8, (address_snapshot->>'lng')::float8 from public.orders where id = v_o
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now(), hold_until = null;
    perform public.rider_complete_delivery(v_o, 'cash', null);
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    select * into v_rec from public.cash_reconciliation(null, v_store) where rider_id = v_rider;
    if v_rec.cash_collected <> (select total from public.orders where id = v_o) or v_rec.cash_due <> v_rec.cash_collected then raise exception 'reconciliation wrong: %', to_jsonb(v_rec); end if;
    perform public.staff_record_handover(v_store, v_rider, v_rec.cash_collected, 'Evening handover');
    if (select cash_due from public.cash_reconciliation(null, v_store) where rider_id = v_rider) <> 0 then raise exception 'handover not counted'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- customer support (migrations 0016-0017)
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_agent uuid := (select id from public.profiles where phone = '919999900096');
    v_o uuid;
    v_line uuid;
    v_t uuid;
    v_res jsonb;
    v_wallet bigint;
    v_ap uuid;
  begin
    -- a delivered order with two units of toor dal
    v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod', null, 0, null)->>'order_id')::uuid;
    perform public.advance_order(v_o, 'delivered', null, null);
    select id into v_line from public.order_items where order_id = v_o;

    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      perform public.create_support_ticket(v_o, 'missing_item', 'One dal missing', '[]');
      raise exception 'expected ITEMS_REQUIRED';
    exception when others then
      if sqlerrm not like 'ITEMS_REQUIRED%' then raise; end if;
    end;
    begin
      perform public.create_support_ticket(v_o, 'damaged_item', 'Torn pack', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)));
      raise exception 'expected PHOTO_REQUIRED';
    exception when others then
      if sqlerrm not like 'PHOTO_REQUIRED%' then raise; end if;
    end;
    -- a photo is needed for every item problem, a missing item too (0070)
    begin
      perform public.create_support_ticket(v_o, 'missing_item', 'One packet of dal was missing', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), '{}', 'wallet');
      raise exception 'expected PHOTO_REQUIRED for a missing item';
    exception when others then
      if sqlerrm not like 'PHOTO_REQUIRED%' then raise; end if;
    end;
    v_t := public.create_support_ticket(v_o, 'missing_item', 'One packet of dal was missing', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), array[v_user::text || '/m.jpg'], 'wallet');
    begin
      perform public.create_support_ticket(v_o, 'missing_item', 'again', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), array[v_user::text || '/m.jpg']);
      raise exception 'expected TICKET_ALREADY_OPEN';
    exception when others then
      if sqlerrm not like 'TICKET_ALREADY_OPEN%' then raise; end if;
    end;
    if (select ticket_number from public.support_tickets where id = v_t) !~ '^RTT[0-9]{2}0000001$' then raise exception 'unexpected ticket number'; end if;
    -- customers cannot act as agents
    begin
      perform public.support_refund(v_t, 100, 'wallet');
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;

    -- agent replies (first response), notes internally, refunds within policy to the wallet
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    perform public.support_reply(v_t, 'Sorry about that, checking now.');
    perform public.support_reply(v_t, 'Store confirms it was not packed.', true);
    if (select status from public.support_tickets where id = v_t) <> 'waiting_customer'
       or (select first_response_at from public.support_tickets where id = v_t) is null then
      raise exception 'public reply should be the first response';
    end if;
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    -- as the customer's database role, so row-level security applies (with the table privileges
    -- Supabase grants by default, which plain Postgres in CI does not have)
    grant select on public.support_messages, public.support_tickets, public.profiles to authenticated;
    perform set_config('role', 'authenticated', true);
    if (select count(*) from public.support_messages where ticket_id = v_t) <> 2 then raise exception 'customers must not see internal notes'; end if;
    perform set_config('role', 'postgres', true);
    perform public.support_customer_reply(v_t, 'Thanks');
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    v_wallet := (select wallet_balance from public.profiles where id = v_user);
    v_res := public.support_refund(v_t, 16500, 'wallet', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)));
    if v_res->>'status' <> 'paid' or (select wallet_balance from public.profiles where id = v_user) <> v_wallet + 16500 then raise exception 'refund within policy should pay: %', v_res; end if;
    -- the same item quantity cannot be refunded again (only one more unit exists)
    begin
      perform public.support_refund(v_t, 16500, 'wallet', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 2)));
      raise exception 'expected ITEM_ALREADY_REFUNDED';
    exception when others then
      if sqlerrm not like 'ITEM_ALREADY_REFUNDED%' then raise; end if;
    end;
    begin
      perform public.support_refund(v_t, 100, 'original');
      raise exception 'expected ORIGINAL_NOT_AVAILABLE';
    exception when others then
      if sqlerrm not like 'ORIGINAL_NOT_AVAILABLE%' then raise; end if;
    end;

    -- above Rs 200 on the ticket and off policy: waits for an admin; the agent cannot approve
    v_res := public.support_refund(v_t, 60000, 'manual', '[]', true, 'Goodwill for a regular', 'UPI ref 123');
    if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'above_amount' or not (v_res->'rules') ? 'off_policy' then
      raise exception 'approval rules not applied: %', v_res;
    end if;
    v_ap := (v_res->>'approval_id')::uuid;
    if (select status from public.support_tickets where id = v_t) <> 'waiting_approval' then raise exception 'ticket should wait for approval'; end if;
    begin
      perform public.support_update_ticket(v_t, 'resolved');
      raise exception 'expected APPROVAL_PENDING';
    exception when others then
      if sqlerrm not like 'APPROVAL_PENDING%' then raise; end if;
    end;
    begin
      perform public.support_decide_approval(v_ap, true);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    -- the admin approves a lower amount; the order total still caps all refunds
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    begin
      perform public.support_decide_approval(v_ap, true, 60000);
      raise exception 'expected REFUND_EXCEEDS_ORDER';
    exception when others then
      if sqlerrm not like 'REFUND_EXCEEDS_ORDER%' then raise; end if;
    end;
    perform public.support_decide_approval(v_ap, true, 5000, 'Rs 50 goodwill');
    if (select status from public.support_approvals where id = v_ap) <> 'approved'
       or (select count(*) from public.support_refunds where ticket_id = v_t) <> 2
       or (select status from public.support_tickets where id = v_t) <> 'open' then
      raise exception 'approval should pay the decided amount and reopen the ticket';
    end if;
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    perform public.support_update_ticket(v_t, 'resolved');
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    perform public.support_rate(v_t, 5, 'Quick help');

    -- outside the complaint window (48 hours, 0070): the customer cannot raise an item complaint
    update public.orders set delivered_at = now() - interval '3 days' where id = v_o;
    begin
      perform public.create_support_ticket(v_o, 'quality', 'Stale', jsonb_build_array(jsonb_build_object('order_item_id', v_line, 'quantity', 1)), array[v_user::text || '/q.jpg']);
      raise exception 'expected COMPLAINT_WINDOW_CLOSED';
    exception when others then
      if sqlerrm not like 'COMPLAINT_WINDOW_CLOSED%' then raise; end if;
    end;

    -- an agent logs a phone call; the repeat-claimant rule now applies to this customer
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    v_t := public.support_log_ticket('9999900001', (select order_number from public.orders where id = v_o), 'late_delivery', 'Called: order was very late', 'phone');
    if (select source from public.support_tickets where id = v_t) <> 'phone' then raise exception 'phone ticket not logged'; end if;
    insert into public.support_refunds (ticket_id, order_id, amount, destination, created_by) values (v_t, v_o, 100, 'wallet', v_agent);
    v_res := public.support_refund(v_t, 2000, 'wallet');
    if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'repeat_claimant' then raise exception 'repeat claimant rule not applied: %', v_res; end if;
    if (public.support_customer_summary(v_user)->>'refunded_tickets_30d')::int < 2 then raise exception 'customer summary wrong'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- HQ adds people from the console; the add-person function has already created their logins
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_agent uuid := (select id from public.profiles where phone = '919999900096');
    v_shop uuid := (select id from public.stores where code = 'RTS1');
    v_new uuid;
  begin
    insert into auth.users (phone) values ('919999900094'), ('919999900093');
    v_new := public.admin_add_person(v_admin, '9999900094', 'Smoke Rider', 'rider');
    if (select role::text || full_name from public.profiles where id = v_new) <> 'riderSmoke Rider' then raise exception 'rider not added'; end if;
    if not exists (select 1 from public.invites where phone = '919999900094') then raise exception 'added person not invited'; end if;
    perform public.admin_add_person(v_admin, '9999900094', null, 'rider');
    if (select full_name from public.profiles where id = v_new) <> 'Smoke Rider' then raise exception 'name lost when adding again'; end if;
    perform public.admin_add_person(v_admin, '919999900093', 'Shop Hand', 'partner', v_shop, 'staff');
    if not exists (select 1 from public.store_members m join public.profiles p on p.id = m.user_id where p.phone = '919999900093' and m.store_id = v_shop and m.role = 'staff') then
      raise exception 'retailer staff not linked';
    end if;
    begin
      perform public.admin_add_person(v_admin, '9999900094', null, 'store_staff');
      raise exception 'expected ALREADY_HAS_ROLE';
    exception when others then
      if sqlerrm <> 'ALREADY_HAS_ROLE:rider' then raise; end if;
    end;
    begin
      perform public.admin_add_person(v_agent, '9999900001', null, 'admin');
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    begin
      perform public.admin_add_person(v_admin, '9999900092', null, 'rider');
      raise exception 'expected USER_NOT_FOUND';
    exception when others then
      if sqlerrm not like 'USER_NOT_FOUND%' then raise; end if;
    end;
    begin
      perform public.admin_add_person(v_admin, '9999900001', null, 'partner', (select id from public.stores where code = 'RC01'));
      raise exception 'expected NOT_A_RETAILER';
    exception when others then
      if sqlerrm not like 'NOT_A_RETAILER%' then raise; end if;
    end;
  end;

  -- HQ removes people: access goes, and the removal is queued for the fixed login codes
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_agent uuid := (select id from public.profiles where phone = '919999900096');
    v_hand uuid := (select id from public.profiles where phone = '919999900093');
  begin
    perform public.admin_remove_person(v_admin, v_hand);
    if (select role from public.profiles where id = v_hand) <> 'customer' then raise exception 'removed person kept their role'; end if;
    if exists (select 1 from public.store_members where user_id = v_hand) then raise exception 'removed person still linked to the shop'; end if;
    if exists (select 1 from public.invites where phone = '919999900093') then raise exception 'removed person still invited'; end if;
    if not (select removed from public.tester_codes where phone = '919999900093') then raise exception 'removal not queued for the fixed login codes'; end if;
    begin
      perform public.admin_remove_person(v_admin, v_admin);
      raise exception 'expected CANNOT_REMOVE_SELF';
    exception when others then
      if sqlerrm not like 'CANNOT_REMOVE_SELF%' then raise; end if;
    end;
    begin
      perform public.admin_remove_person(v_agent, v_hand);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    -- no one signed in can read login codes, not even an admin (as Supabase grants tables by default)
    grant select on public.tester_codes to authenticated;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('role', 'authenticated', true);
    if exists (select 1 from public.tester_codes) then raise exception 'tester codes must not be readable'; end if;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- Store staff only see and act on their own locations
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
    v_store uuid := (select id from public.stores where code = 'RC01');
    v_godown uuid := (select id from public.stores where code = 'GD01');
    v_rider uuid := (select id from public.profiles where phone = '919999900011');
    v_other uuid := (select id from public.orders where store_id = v_godown order by created_at limit 1);
  begin
    if v_other is null then raise exception 'smoke needs a godown order'; end if;
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    begin
      perform public.staff_cancel_order(v_other, 'not my store');
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    begin
      perform public.staff_record_handover(v_godown, v_rider, 100, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    if (public.staff_dashboard(v_godown)) is not null then raise exception 'staff must not see another location''s dashboard'; end if;
    if (public.staff_dashboard(null)) is null then raise exception 'staff should see their own locations'' dashboard'; end if;
    -- row rules (granting what Supabase grants by default, which plain Postgres in CI does not)
    grant select on public.orders, public.profiles, public.wallet_transactions, public.addresses to authenticated;
    perform set_config('role', 'authenticated', true);
    if exists (select 1 from public.orders where store_id = v_godown) then raise exception 'staff must not read another location''s orders'; end if;
    if not exists (select 1 from public.orders where store_id = v_store) then raise exception 'staff should read their location''s orders'; end if;
    if exists (select 1 from public.addresses) then raise exception 'staff must not read customers'' addresses'; end if;
    if exists (select 1 from public.wallet_transactions where user_id <> v_staff) then raise exception 'staff must not read others'' wallets'; end if;
    if exists (select 1 from public.profiles p where p.role = 'admin') then raise exception 'staff must not read unrelated profiles'; end if;
    perform set_config('role', 'postgres', true);
    -- adding store staff from People needs their location
    perform set_config('request.jwt.claim.sub', '', true);
    insert into auth.users (phone) values ('919999900091');
    begin
      perform public.admin_add_person(v_admin, '9999900091', 'New Packer', 'store_staff');
      raise exception 'expected LOCATION_REQUIRED';
    exception when others then
      if sqlerrm not like 'LOCATION_REQUIRED%' then raise; end if;
    end;
    perform public.admin_add_person(v_admin, '9999900091', 'New Packer', 'store_staff', v_godown);
    if not exists (select 1 from public.store_members m join public.profiles p on p.id = m.user_id where p.phone = '919999900091' and m.store_id = v_godown) then
      raise exception 'store staff not assigned to the location';
    end if;
    -- a new role drops location links that no longer fit
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.staff_set_role((select id from public.profiles where phone = '919999900091'), 'rider');
    if exists (select 1 from public.store_members m join public.profiles p on p.id = m.user_id where p.phone = '919999900091') then
      raise exception 'location link kept after role change';
    end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- Store support: staff report a stock problem, the assigned agent fixes the stock from the ticket
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
    v_agent uuid := (select id from public.profiles where phone = '919999900096');
    v_store uuid := (select id from public.stores where code = 'RC01');
    v_godown uuid := (select id from public.stores where code = 'GD01');
    v_bread uuid := (select id from public.products where slug = 'brown-bread');
    v_t uuid;
    v_before integer;
  begin
    if not exists (select 1 from public.support_agents where user_id = v_agent) then raise exception 'support agent settings not created'; end if;
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    begin
      perform public.create_store_ticket(v_godown, 'stock_wrong', 'Not my location');
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    begin
      perform public.create_store_ticket(v_store, 'stock_received', 'Delivery from Sri Traders');
      raise exception 'expected PHOTO_REQUIRED';
    exception when others then
      if sqlerrm not like 'PHOTO_REQUIRED%' then raise; end if;
    end;
    begin
      perform public.create_store_ticket(v_store, 'missing_item', 'Customer topic');
      raise exception 'expected BAD_REQUEST';
    exception when others then
      if sqlerrm not like 'BAD_REQUEST%' then raise; end if;
    end;
    v_t := public.create_store_ticket(v_store, 'stock_wrong', 'Brown bread shows more than the shelf has');
    begin
      perform public.support_stock_change(v_t, v_bread, 'count', 0, 'staff try');
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform public.support_customer_reply(v_t, 'Counted again: 2 on the shelf');

    -- the agent comes online; store tickets reach them once they handle the store queue
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    perform public.support_heartbeat();
    if (select assignee_id from public.support_tickets where id = v_t) is not null then raise exception 'store ticket given to a customer-only agent'; end if;
    update public.support_agents set handles_store = true, first_queue = 'store' where user_id = v_agent;
    perform public.support_heartbeat();
    if (select assignee_id from public.support_tickets where id = v_t) is distinct from v_agent then raise exception 'store ticket not assigned to the online agent'; end if;

    -- stock goes below what open orders hold only when the agent confirms
    update public.inventory set reserved = reserved + 3, quantity = greatest(quantity, reserved + 3) where store_id = v_store and product_id = v_bread;
    -- (the stock left after a count is a request an admin approves: supabase/tests/stock-rules.sql)
    v_before := (select quantity from public.inventory where store_id = v_store and product_id = v_bread);
    begin
      perform public.support_stock_change(v_t, v_bread, 'damage', v_before - 2, 'Torn packets');
      raise exception 'expected STOCK_BELOW_RESERVED';
    exception when others then
      if sqlerrm not like 'STOCK_BELOW_RESERVED%' then raise; end if;
    end;
    if public.support_stock_change(v_t, v_bread, 'damage', v_before - 2, 'Torn packets', null, null, null, true) <> 2 then raise exception 'damage not applied'; end if;
    v_before := (select quantity from public.inventory where store_id = v_godown and product_id = v_bread);
    perform public.support_stock_change(v_t, v_bread, 'transfer', 1, 'Top-up to the godown', null, null, v_godown, true);
    -- transfer build (0172): on the way until the godown confirms it (an admin here).
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.staff_confirm_transfer(t.id, (select jsonb_agg(jsonb_build_object('line_id', l.id, 'received', l.quantity_sent)) from public.stock_transfer_lines l where l.transfer_id = t.id), null)
       from public.stock_transfers t where t.ticket_id = v_t;
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    if (select quantity from public.inventory where store_id = v_godown and product_id = v_bread) <> coalesce(v_before, 0) + 1 then raise exception 'transfer not applied'; end if;
    update public.inventory set reserved = greatest(0, reserved - 3) where store_id = v_store and product_id = v_bread;
    if (select reference from public.stock_movements where store_id = v_store and product_id = v_bread and kind = 'damage' order by created_at desc limit 1)
       not like (select ticket_number from public.support_tickets where id = v_t) || '%'
       or (select ticket_id from public.stock_movements where store_id = v_store and product_id = v_bread and kind = 'damage' order by created_at desc limit 1) is distinct from v_t then
      raise exception 'stock change not recorded against the ticket';
    end if;
    if not exists (select 1 from public.support_actions where ticket_id = v_t and kind = 'stock_change') then raise exception 'stock change not logged on the ticket'; end if;

    -- staff of the location see the store ticket, but not internal notes
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    grant select on public.support_tickets, public.support_messages to authenticated;
    perform set_config('role', 'authenticated', true);
    if not exists (select 1 from public.support_tickets where id = v_t) then raise exception 'staff should see their store ticket'; end if;
    if exists (select 1 from public.support_messages where ticket_id = v_t and internal) then raise exception 'staff must not see internal notes'; end if;
    perform set_config('role', 'postgres', true);

    -- an agent away for 10 minutes loses the tickets they have not answered
    update public.support_tickets set first_response_at = null where id = v_t;
    update public.support_agents set last_seen_at = now() - interval '11 minutes' where user_id = v_agent;
    perform public.support_requeue_stale();
    if (select assignee_id from public.support_tickets where id = v_t) is not null then raise exception 'unanswered ticket not returned to the queue'; end if;

    -- a customer's ticket about an order belongs to that order's location
    if exists (select 1 from public.support_tickets t join public.orders o on o.id = t.order_id where t.store_id is distinct from o.store_id) then
      raise exception 'customer ticket missing its order''s location';
    end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- B2B shops: stock kept in RATION (orders accepted at once) or not (listed items, every order reviewed);
  -- shop-only items
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_partner uuid := (select id from public.profiles where phone = '919999900097');
    v_user uuid := (select id from public.profiles where phone = '919999900001');
    v_shop uuid := (select id from public.stores where code = 'RTS1');
    v_store uuid := (select id from public.stores where code = 'RC01');
    v_dal uuid := (select id from public.products where slug = 'toor-dal');
    v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') limit 1);
    v_cat uuid := (select category_id from public.products where slug = 'toor-dal');
    v_res jsonb;
    v_item uuid;
  begin
    -- review shop: a listed product is orderable whatever its stock; an unlisted one is not
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.partner_set_listing(v_shop, v_dal, 0, null, true);
    if (select public.available(i) from public.inventory i where store_id = v_shop and product_id = v_dal) <> 999 then raise exception 'listed review item should be orderable'; end if;
    perform public.partner_set_listing(v_shop, v_dal, 0, null, false);
    if (select public.available(i) from public.inventory i where store_id = v_shop and product_id = v_dal) <> 0 then raise exception 'unlisted item must not be orderable'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      perform public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 4)), 'cod');
      raise exception 'expected OUT_OF_STOCK';
    exception when others then
      if sqlerrm not like 'OUT_OF_STOCK%' then raise; end if;
    end;

    -- auto shop: only real stock is orderable, and an in-stock order is accepted at once
    update public.stores set order_mode = 'auto' where id = v_shop;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.partner_set_listing(v_shop, v_dal, 5, null, true);
    perform set_config('request.jwt.claim.sub', '', true);
    if (select public.available(i) from public.inventory i where store_id = v_shop and product_id = v_dal) <> 5 then raise exception 'auto shop shows real stock'; end if;
    v_res := public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 4)), 'cod');
    if v_res->>'status' <> 'placed' then raise exception 'in-stock order at an auto shop should be accepted: %', v_res; end if;
    if (select reserved from public.inventory where store_id = v_shop and product_id = v_dal) <> 4 then raise exception 'auto shop should hold stock'; end if;
    begin
      perform public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 4)), 'cod');
      raise exception 'expected OUT_OF_STOCK';
    exception when others then
      if sqlerrm not like 'OUT_OF_STOCK%' then raise; end if;
    end;
    perform public.cancel_order((v_res->>'order_id')::uuid, v_admin, 'smoke', false);
    update public.stores set order_mode = 'review' where id = v_shop;

    -- the shop adds its own item: live at once, only in its shop
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    begin
      perform public.partner_add_item(v_shop, 'Fresh Paneer', '200 g', v_cat, 9000, 9500, 5);
      raise exception 'expected PRICE_ABOVE_MRP';
    exception when others then
      if sqlerrm not like 'PRICE_ABOVE_MRP%' then raise; end if;
    end;
    v_item := public.partner_add_item(v_shop, 'Fresh Paneer', '200 g', v_cat, 9000, 8500, 5, 10);
    if not exists (select 1 from public.inventory where store_id = v_shop and product_id = v_item and quantity = 10) then raise exception 'shop item not stocked'; end if;
    if (select owner_store_id from public.products where id = v_item) <> v_shop then raise exception 'shop item not owned by the shop'; end if;
    perform public.partner_update_item(v_item, 'Fresh Paneer', '200 g', 9000, 8000, 5, 'Made this morning', true);
    if (select price from public.products where id = v_item) <> 8000 then raise exception 'shop item not updated'; end if;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    begin
      perform public.staff_record_stock(v_store, v_item, 'intake', 1, null);
      raise exception 'expected SHOP_ITEM';
    exception when others then
      if sqlerrm not like 'SHOP_ITEM%' then raise; end if;
    end;
    perform public.admin_hide_shop_item(v_item, true);
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    begin
      perform public.partner_update_item(v_item, 'Fresh Paneer', '200 g', 9000, 8000, 5, null, true);
      raise exception 'expected HIDDEN_BY_RATION';
    exception when others then
      if sqlerrm not like 'HIDDEN_BY_RATION%' then raise; end if;
    end;
    -- another shop's people cannot touch it
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      perform public.partner_update_item(v_item, 'Mine now', '200 g', 9000, 8000, 5, null, false);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- A shop that delivers itself adds its own delivery partners; they take only that shop's orders
  declare
    v_partner uuid := (select id from public.profiles where phone = '919999900097');
    v_user uuid := (select id from public.profiles where phone = '919999900001');
    v_rider uuid := (select id from public.profiles where phone = '919999900011');
    v_shop uuid := (select id from public.stores where code = 'RTS1');
    v_store uuid := (select id from public.stores where code = 'RC01');
    v_shop_rider uuid;
  begin
    insert into auth.users (phone) values ('919999900090');
    begin
      perform public.partner_add_delivery_partner(v_user, '9999900090', 'Not my shop', v_shop);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    begin
      perform public.partner_add_delivery_partner(v_partner, '9999900011', 'RATION rider', v_shop);
      raise exception 'expected ALREADY_HAS_ROLE';
    exception when others then
      if sqlerrm <> 'ALREADY_HAS_ROLE:rider' then raise; end if;
    end;
    v_shop_rider := public.partner_add_delivery_partner(v_partner, '9999900090', 'Shop Rider', v_shop);
    if (select role from public.profiles where id = v_shop_rider) <> 'rider' then raise exception 'shop rider not a rider'; end if;
    if not public.rider_serves_store(v_shop_rider, v_shop) or public.rider_serves_store(v_shop_rider, v_store) then raise exception 'shop rider must take only their shop''s orders'; end if;
    if public.rider_serves_store(v_rider, v_shop) or not public.rider_serves_store(v_rider, v_store) then raise exception 'RATION riders must not take a self-delivering shop''s orders'; end if;
    -- a shop rider is not shop staff: no access to the shop's orders or listing
    perform set_config('request.jwt.claim.sub', v_shop_rider::text, true);
    if public.is_store_member(v_shop) then raise exception 'delivery partners must not be shop staff'; end if;
    perform set_config('request.jwt.claim.sub', v_partner::text, true);
    perform public.partner_remove_delivery_partner(v_shop, v_shop_rider);
    if (select role from public.profiles where id = v_shop_rider) <> 'customer' then raise exception 'removed delivery partner should be an ordinary account'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- Admins can act as any role anywhere: a rider for any location, any shop's orders
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
  begin
    if not public.rider_serves_store(v_admin, (select id from public.stores where code = 'RTS1')) then raise exception 'admins may take any location''s deliveries'; end if;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    if public.rider_summary() is null then raise exception 'admins may use the delivery app'; end if;
    -- working as a support agent: online while the view sends heartbeats, offline after
    if public.support_heartbeat() is null then raise exception 'admins may work as support agents'; end if;
    if not public.support_agent_online(v_admin) then raise exception 'admin working as an agent should be online'; end if;
    perform public.support_go_offline();
    if public.support_agent_online(v_admin) then raise exception 'admin should go offline'; end if;
    -- deliveries only when the admin opts in
    if not public.admin_set_auto_deliveries(true) or not (select deliveries from public.admin_auto_work where user_id = v_admin) then raise exception 'auto deliveries not switched on'; end if;
    perform public.admin_set_auto_deliveries(false);
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  -- B2B shop tools (0028): a new shop starts with RATION's catalogue, trims it in bulk, imports a
  -- CSV, keeps its own stock register, changes its settings, and the owner manages staff
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_owner uuid;
    v_helper uuid;
    v_shop uuid;
    v_dal uuid := (select id from public.products where slug = 'toor-dal');
    v_milk uuid := (select id from public.products where slug = 'toned-milk');
    v_catalogue integer := (select count(*) from public.products where owner_store_id is null and is_active);
    v_res jsonb;
  begin
    insert into auth.users (phone) values ('919999900081'), ('919999900082');
    v_owner := (select id from public.profiles where phone = '919999900081');
    v_helper := (select id from public.profiles where phone = '919999900082');
    insert into public.stores (name, code, address, lat, lng, kind, delivery_mode)
    values ('Tools Wholesale', 'RTT1', 'Market Road', 12.9760, 77.6010, 'retailer', 'self') returning id into v_shop;
    if (select count(*) from public.inventory where store_id = v_shop and listed and price_override is null and quantity = 0) <> v_catalogue then
      raise exception 'a new shop should start with the whole catalogue at RATION prices';
    end if;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.admin_add_store_member(v_shop, '9999900081', 'owner');

    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    -- bulk: 10 % off MRP rounds to whole rupees; RATION price again; stop offering; stock; remove
    v_res := public.partner_bulk_update(v_shop, array[v_dal, v_milk], 'price_off_mrp', 10);
    if (v_res->>'changed')::int <> 2 then raise exception 'bulk price: %', v_res; end if;
    if (select price_override from public.inventory where store_id = v_shop and product_id = v_dal)
       <> least((select mrp from public.products where id = v_dal), round((select mrp from public.products where id = v_dal) * 0.9 / 100) * 100) then
      raise exception 'unexpected bulk price %', (select price_override from public.inventory where store_id = v_shop and product_id = v_dal);
    end if;
    perform public.partner_bulk_update(v_shop, array[v_dal], 'price_ration');
    if (select price_override from public.inventory where store_id = v_shop and product_id = v_dal) is not null then raise exception 'RATION price not restored'; end if;
    perform public.partner_bulk_update(v_shop, array[v_milk], 'stop');
    if (select listed from public.inventory where store_id = v_shop and product_id = v_milk) then raise exception 'bulk stop offering failed'; end if;
    perform public.partner_bulk_update(v_shop, array[v_dal, v_milk], 'stock', 7);
    if (select sum(quantity) from public.inventory where store_id = v_shop and product_id in (v_dal, v_milk)) <> 14 then raise exception 'bulk stock failed'; end if;
    update public.inventory set reserved = 1 where store_id = v_shop and product_id = v_dal;
    v_res := public.partner_bulk_update(v_shop, array[v_dal, v_milk], 'remove');
    if (v_res->>'changed')::int <> 1 or (v_res->>'skipped')::int <> 1 then raise exception 'bulk remove: %', v_res; end if;
    if exists (select 1 from public.inventory where store_id = v_shop and product_id = v_milk) then raise exception 'removed product still listed'; end if;
    if not exists (select 1 from public.stock_movements where store_id = v_shop and product_id = v_milk and kind = 'adjustment' and quantity = -7) then raise exception 'removal should log the stock written off'; end if;
    update public.inventory set reserved = 0 where store_id = v_shop and product_id = v_dal;
    if public.partner_fill_catalogue(v_shop) <> 1 then raise exception 'filling the catalogue should bring back the removed product'; end if;

    -- CSV import: one good row, one above MRP (reported, the rest still applies)
    v_res := public.partner_import_listing(v_shop, jsonb_build_array(
      jsonb_build_object('line', 2, 'product_id', v_milk, 'price', (select mrp from public.products where id = v_milk), 'stock', 3, 'offered', false),
      jsonb_build_object('line', 3, 'product_id', v_dal, 'price', (select mrp from public.products where id = v_dal) + 100)));
    if (v_res->>'updated')::int <> 1 or jsonb_array_length(v_res->'errors') <> 1 or v_res->'errors'->0->>'error' <> 'PRICE_ABOVE_MRP' then raise exception 'import: %', v_res; end if;
    if (select quantity from public.inventory where store_id = v_shop and product_id = v_milk) <> 3 then raise exception 'import stock not applied'; end if;

    -- the shop's own stock register, without reasons; not at other locations
    if public.staff_record_stock(v_shop, v_dal, 'intake', 5, null) <> 12 then raise exception 'shop intake failed'; end if;
    if public.staff_count_stock(v_shop, v_dal, 2) <> 2 then raise exception 'shop count failed'; end if;
    begin
      perform public.staff_record_stock((select id from public.stores where code = 'RC01'), v_dal, 'intake', 1, null);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;

    -- settings: the shop opens and closes; how orders are taken is for admins
    perform public.partner_update_shop(v_shop, jsonb_build_object('is_open', false, 'min_order_amount', 50000, 'contact_phone', '9876543210'));
    if (select is_open or min_order_amount <> 50000 or contact_phone <> '919876543210' from public.stores where id = v_shop) then raise exception 'shop settings not saved'; end if;
    begin
      perform public.partner_update_shop(v_shop, jsonb_build_object('order_mode', 'auto'));
      raise exception 'expected ADMIN_ONLY';
    exception when others then
      if sqlerrm not like 'ADMIN_ONLY%' then raise; end if;
    end;
    if (public.partner_dashboard(v_shop)->>'products')::int <> v_catalogue then raise exception 'dashboard product count'; end if;

    -- the owner adds and removes staff (through add-person); staff cannot remove the owner
    perform set_config('request.jwt.claim.sub', '', true);
    perform public.partner_add_staff(v_owner, '9999900082', 'Helper', v_shop);
    if (select role from public.store_members where store_id = v_shop and user_id = v_helper) <> 'staff' then raise exception 'staff not added'; end if;
    perform set_config('request.jwt.claim.sub', v_helper::text, true);
    begin
      perform public.partner_remove_member(v_shop, v_owner);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform public.partner_remove_member(v_shop, v_helper);
    if (select role from public.profiles where id = v_helper) <> 'customer' then raise exception 'removed staff should be an ordinary account'; end if;

    -- an admin changes what only admins may
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.partner_update_shop(v_shop, jsonb_build_object('order_mode', 'auto', 'confirm_minutes', 60));
    if (select order_mode <> 'auto' or confirm_minutes <> 60 from public.stores where id = v_shop) then raise exception 'admin shop settings not saved'; end if;
    perform set_config('request.jwt.claim.sub', '', true);
  end;
  -- Location inventory (0029): every location starts with the catalogue, admins edit dark stores and
  -- godowns with the listing tools, store staff cannot, imports find products by name and create a
  -- shop's own items on a sub category, and a location can be cleared
  declare
    v_admin uuid := (select id from public.profiles where phone = '919999900099');
    v_staff uuid := (select id from public.profiles where phone = '919999900098');
    v_owner uuid := (select id from public.profiles where phone = '919999900081');
    v_shop uuid := (select id from public.stores where code = 'RTT1');
    v_dark uuid;
    v_new uuid;
    v_dal uuid := (select id from public.products where slug = 'toor-dal');
    v_sub record;
    v_res jsonb;
  begin
    -- 0069: a new dark store starts from its section's active default list (empty here, so with
    -- nothing), and a new catalogue product no longer goes into every dark store and godown.
    insert into public.stores (name, code, address, lat, lng, kind) values ('Smoke Dark Store', 'DSX1', 'Lane 1', 12.9, 77.5, 'dark_store') returning id into v_dark;
    if exists (select 1 from public.default_list_items where section = 'dark_store' and slot = 'active') then
      raise exception 'this test expects the 10-minute active list to be empty here';
    end if;
    if exists (select 1 from public.inventory where store_id = v_dark) then
      raise exception 'a new dark store with an empty default list should start with nothing';
    end if;
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values ((select category_id from public.products where id = v_dal), 'Smoke New Product', 'smoke-new-product', '1 kg', 10000, 9000) returning id into v_new;
    if exists (select 1 from public.inventory where product_id = v_new) then raise exception 'new catalogue products must not be pushed into any location (0069)'; end if;
    if exists (select 1 from public.inventory where store_id = v_shop and product_id = v_new) then raise exception 'new catalogue products must not be pushed into shops'; end if;
    -- shown, not hidden: unlisted products come back from search with nothing available
    update public.inventory set listed = false where store_id = v_dark and product_id = v_new;
    if (select available from public.search_products(v_dark, 'Smoke New Product') where id = v_new) <> 0 then raise exception 'out-of-stock products should still be found'; end if;

    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    begin
      perform public.partner_bulk_update(v_dark, array[v_dal], 'stock', 5);
      raise exception 'expected FORBIDDEN';
    exception when others then
      if sqlerrm not like 'FORBIDDEN%' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform public.partner_set_listing(v_dark, v_dal, 9, 15000, true);
    if (select quantity <> 9 or price_override <> 15000 from public.inventory where store_id = v_dark and product_id = v_dal) then raise exception 'admin listing edit at a dark store failed'; end if;
    v_res := public.partner_import_listing(v_dark, jsonb_build_array(
      jsonb_build_object('line', 2, 'name', 'Smoke New Product', 'unit', '1 KG', 'stock', 4),
      jsonb_build_object('line', 3, 'name', 'Not A Real Product', 'mrp', 1000, 'price', 900, 'sub_category', 'Anything')));
    if (v_res->>'added')::int <> 1 or v_res->'errors'->0->>'error' <> 'NOT_IN_CATALOGUE' then raise exception 'dark store import: %', v_res; end if;
    if (select not listed or quantity <> 4 from public.inventory where store_id = v_dark and product_id = v_new) then raise exception 'an imported product with stock should be offered'; end if;
    v_res := public.partner_clear_listing(v_dark);
    if exists (select 1 from public.inventory where store_id = v_dark) then raise exception 'clear all left products: %', v_res; end if;

    -- a shop's import creates its own item on a category > sub category
    select c.name as sub, pc.name as cat into v_sub from public.categories c join public.categories pc on pc.id = c.parent_id
     where not exists (select 1 from public.categories x where x.parent_id = c.id) and pc.parent_id is not null limit 1;
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    v_res := public.partner_import_listing(v_shop, jsonb_build_array(
      jsonb_build_object('line', 2, 'name', 'Smoke House Masala', 'unit', '100 g', 'category', v_sub.cat, 'sub_category', v_sub.sub, 'mrp', 6000, 'price', 5500, 'stock', 6),
      jsonb_build_object('line', 3, 'name', 'Smoke Odd Item', 'unit', '1 pc', 'sub_category', 'No Such Shelf', 'mrp', 6000, 'price', 5500)));
    if (v_res->>'created')::int <> 1 or v_res->'errors'->0->>'error' <> 'UNKNOWN_CATEGORY' then raise exception 'shop import: %', v_res; end if;
    if not exists (select 1 from public.inventory i join public.products p on p.id = i.product_id where i.store_id = v_shop and p.name = 'Smoke House Masala' and p.owner_store_id = v_shop and i.quantity = 6) then
      raise exception 'imported own item not created with its stock';
    end if;

    -- the shop arranges categories for its own customers only
    declare
      v_dept uuid := (select id from public.categories where parent_id is null and owner_store_id is null order by sort_order limit 1);
      v_own uuid;
      v_item uuid := (select id from public.products where name = 'Smoke House Masala' and owner_store_id = v_shop);
    begin
      perform public.partner_set_category(v_shop, v_dept, 'Our Staples', false, 0);
      if (select name from public.store_categories(v_shop) where id = v_dept) <> 'Our Staples' then raise exception 'shop rename not applied'; end if;
      if (select name from public.store_categories(null) where id = v_dept) = 'Our Staples' then raise exception 'shop rename leaked into RATION''s tree'; end if;
      perform public.partner_set_category(v_shop, v_dept, null, true);
      if exists (select 1 from public.store_categories(v_shop) where id = v_dept) then raise exception 'hidden category still shown'; end if;
      if not (select hidden from public.store_categories(v_shop, true) where id = v_dept) then raise exception 'console should list hidden categories'; end if;
      v_own := public.partner_add_category(v_shop, null, 'House Specials');
      v_own := public.partner_add_category(v_shop, v_own, 'Masalas');
      -- An empty category is for the Console only; customers see it once an offered item is in it (0064).
      if not exists (select 1 from public.store_categories(v_shop, true) where id = v_own and own) then raise exception 'own category missing'; end if;
      if exists (select 1 from public.store_categories(v_shop) where id = v_own) then raise exception 'empty own category shown to customers'; end if;
      if exists (select 1 from public.store_categories((select id from public.stores where code = 'RTS1'), true) where id = v_own) then raise exception 'own category leaked to another shop'; end if;
      perform public.partner_move_item(v_item, v_own);
      -- (customers see only products with a photo, 0108)
      update public.products set images = array['https://img.test/smoke-house-masala.jpg'] where id = v_item;
      if exists (select 1 from public.store_categories(v_shop) where id = v_own) is distinct from exists (
           select 1 from public.inventory i join public.products p on p.id = i.product_id and p.is_active and not p.admin_hidden
            where i.store_id = v_shop and i.product_id = v_item and i.listed) then
        raise exception 'own category shown to customers does not follow its offered item';
      end if;
      begin
        perform public.partner_delete_category(v_shop, v_own);
        raise exception 'expected NOT_EMPTY';
      exception when others then
        if sqlerrm not like 'NOT_EMPTY%' then raise; end if;
      end;
    end;
    perform set_config('request.jwt.claim.sub', '', true);
  end;

  if has_function_privilege('authenticated', 'public.partner_add_staff(uuid, text, text, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.fill_shop_catalogue(uuid)', 'execute') then
    raise exception 'partner_add_staff and fill_shop_catalogue must not be callable by authenticated';
  end if;

  if has_function_privilege('authenticated', 'public.admin_remove_person(uuid, uuid)', 'execute') then
    raise exception 'admin_remove_person must only be callable by the remove-person function';
  end if;
  if has_function_privilege('authenticated', 'public.admin_add_person(uuid, text, text, public.user_role, uuid, text)', 'execute') then
    raise exception 'admin_add_person must only be callable by the add-person function';
  end if;
  if has_function_privilege('authenticated', 'public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean)', 'execute') then
    raise exception 'place_order must not be callable by authenticated';
  end if;
  if has_function_privilege('authenticated', 'public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint, text)', 'execute')
     or has_function_privilege('authenticated', 'public.queue_refund(uuid, bigint, text)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_due_refunds(integer)', 'execute') then
    raise exception 'payment functions must not be callable by authenticated';
  end if;
  raise notice 'smoke OK';
end $$;
