-- Runs after migrations + seed in CI against a stub auth schema. Exercises the
-- order lifecycle end to end and asserts the numbers.
\set ON_ERROR_STOP on
insert into auth.users (phone) values ('919999900001'), ('919999900011'), ('919999900012'), ('919999900013'), ('919999900098'), ('919999900099');
update public.profiles set role = 'admin' where phone = '919999900099';
update public.profiles set role = 'store_staff' where phone = '919999900098';
update public.profiles set role = 'rider' where phone in ('919999900011', '919999900012', '919999900013');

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

  v_cancel := public.cancel_order(v_order, v_user, 'test', true);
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

    -- a rider with a stale location is skipped; a busy rider (c) is skipped
    update public.rider_locations set updated_at = now() - interval '20 minutes' where rider_id = v_a;
    v_cancel := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', null, 0, null);
    perform public.advance_order((v_cancel->>'order_id')::uuid, 'packing', null, null);
    if (select rider_id from public.orders where id = (v_cancel->>'order_id')::uuid) is distinct from v_b then raise exception 'stale or busy riders must be skipped'; end if;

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
        'mrp', 35000, 'price', 33000, 'tax_rate', 12, 'tags', jsonb_build_array('ghee'), 'is_veg', true, 'stock', 7),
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
    perform public.staff_advance_order(v_o, 'delivered', null);
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      perform public.advance_order(v_o, 'delivered', null, null);
      raise exception 'expected INVALID_TRANSITION';
    exception when others then
      if sqlerrm not like 'INVALID_TRANSITION%' then raise; end if;
    end;

    -- a payment that arrives after the order was cancelled is refunded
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
    if v_o.order_number !~ ('^RT' || v_fy || '-01[0-9]{5}$') then raise exception 'unexpected order number %', v_o.order_number; end if;
    if v_o.brand_id is distinct from public.default_brand_id()
       or v_o.legal_entity_id is distinct from (select id from core.legal_entities where code = 'ZRP') then
      raise exception 'order not stamped with brand and legal entity';
    end if;
    if exists (select 1 from public.payments where legal_entity_id is null) then raise exception 'payment not stamped with legal entity'; end if;
    if (select count(distinct order_number) from public.orders) <> (select count(*) from public.orders) then raise exception 'order numbers repeat'; end if;
    select * into v_line from public.order_items oi join public.products p on p.id = oi.product_id where p.tax_rate = 5 limit 1;
    if v_line is null then
      -- the smoke ghee was imported at 12%
      select * into v_line from public.order_items limit 1;
    end if;
    if v_line.taxable_value + v_line.tax_amount <> v_line.line_total then raise exception 'tax snapshot does not add up'; end if;
    if core.next_document_number(public.default_brand_id(), 'invoice', '2027-03-31 23:00+05:30') <> 'RTI26-0000001'
       or core.next_document_number(public.default_brand_id(), 'invoice', '2027-04-01 00:30+05:30') <> 'RTI27-0000001' then
      raise exception 'invoice numbers should restart each financial year';
    end if;
    if v_company->>'legal_name' <> 'Z Rainbow Pride Private Limited' or v_company->>'brand' <> 'RATION' then raise exception 'company details wrong: %', v_company; end if;
    if (select data_type from information_schema.columns where table_name = 'order_events' and column_name = 'id') <> 'uuid' then raise exception 'order_events should use uuid keys'; end if;
    if has_function_privilege('authenticated', 'core.next_document_number(uuid, text, timestamptz)', 'execute') then raise exception 'numbering must not be callable by clients'; end if;
    if not has_function_privilege('anon', 'public.company_details(text)', 'execute') then raise exception 'company details should be public'; end if;
  end;

  -- sections, invites, 2-day slots and the stock register (migration 0013)
  declare
    v_godown uuid := (select id from public.stores where code = 'GD01');
    v_slot record;
    v_o uuid;
    v_res jsonb;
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

    -- stock register: intake, damage, transfer and count are logged; sales come from deliveries
    perform set_config('request.jwt.claim.sub', v_staff::text, true);
    perform public.staff_record_stock(v_godown, v_milk, 'intake', 100, 'Supplier delivery', 'BILL-77', 2100);
    perform public.staff_record_stock(v_godown, v_milk, 'damage', 4, 'Burst pouches');
    perform public.staff_transfer_stock(v_godown, v_store, v_milk, 20, 'Morning top-up');
    perform public.staff_count_stock(v_godown, v_milk, 120, null);
    begin
      perform public.staff_record_stock(v_godown, v_dal, 'outtake', 1000, null);
      raise exception 'expected STOCK_BELOW_RESERVED';
    exception when others then
      if sqlerrm not like 'STOCK_BELOW_RESERVED%' then raise; end if;
    end;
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

  if has_function_privilege('authenticated', 'public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz)', 'execute') then
    raise exception 'place_order must not be callable by authenticated';
  end if;
  if has_function_privilege('authenticated', 'public.confirm_payment(uuid, text, text, public.payment_method, jsonb, bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.queue_refund(uuid, bigint, text)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_due_refunds(integer)', 'execute') then
    raise exception 'payment functions must not be callable by authenticated';
  end if;
  raise notice 'smoke OK';
end $$;
