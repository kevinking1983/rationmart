-- Runs after smoke.sql. Console A (0086). Rolled back.
-- A. Order search: by number, phone digits, status, day and customer; page by page with the total;
--    store staff only their locations', support and admins every order; customers refused.
-- B. Categories: three levels at most (new and moved), never under itself.
-- C. People search and the customer page: admins only.
-- D. Private notes on an order: location staff, support and admins write and read them; customers
--    never; the assigned rider reads only the notes marked for them; the table is closed to apps.
-- E. An order nobody accepts: the stages by time (10-minute and B2B), each alert sent once, the
--    control room list, what the customer sees, the customer's cancel with full refund only after the
--    longer limit, and the rules in Settings (admins only, checked).
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_r1 uuid := (select id from public.profiles where phone = '919999900011');
  v_r2 uuid := (select id from public.profiles where phone = '919999900012');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid;
  v_product uuid;
  v_order uuid;
  v_order2 uuid;
  v_number text;
  v_phone text;
  v_n bigint;
  v_err text;
  v jsonb;
  v_dept uuid;
  v_cat uuid;
  v_sub uuid;
  v_dept2 uuid;
  v_cat2 uuid;
  v_notes integer;
  v_wallet bigint;
begin
  if v_admin is null or v_staff is null or v_agent is null or v_user is null or v_r1 is null or v_store is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- An address at RATION Central, so it serves the orders; the other dark stores closed so none of them does.
  update public.stores set is_open = false where kind = 'dark_store' and id <> v_store;
  update public.stores set is_open = true where id = v_store;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  select v_user, '1 Console Road', 'Bengaluru', 'KA', '560001', s.lat, s.lng from public.stores s where s.id = v_store returning id into v_addr;
  update public.profiles set role = 'rider' where id in (v_r1, v_r2);
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 10 order by p.name limit 1);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  v_number := (select order_number from public.orders where id = v_order);
  v_phone := (select phone from public.profiles where id = v_user);

  -- A. Order search ---------------------------------------------------------------------------
  select count(*) into v_n from public.console_order_search(jsonb_build_object('q', '#' || v_number));
  if v_n <> 1 then raise exception 'search by order number found % rows', v_n; end if;
  if not exists (select 1 from public.console_order_search(jsonb_build_object('q', right(v_phone, 5))) s where s.id = v_order) then
    raise exception 'search by the last digits of the phone missed the order';
  end if;
  if not exists (select 1 from public.console_order_search(jsonb_build_object('q', '+91 ' || right(v_phone, 10), 'statuses', jsonb_build_array('placed'),
                                                                             'from', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
                                                                             'to', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'channel', 'ten_min',
                                                                             'store_id', v_store, 'payment_method', 'cod', 'failed', false)) s
                  where s.id = v_order and s.units = 2 and s.items = 1 and s.store_code = 'RC01') then
    raise exception 'search with every filter missed the order';
  end if;
  if exists (select 1 from public.console_order_search(jsonb_build_object('q', v_number, 'statuses', jsonb_build_array('delivered')))) then
    raise exception 'a status filter let a placed order through';
  end if;
  if exists (select 1 from public.console_order_search(jsonb_build_object('q', v_number, 'to', '2020-01-01'))) then
    raise exception 'a day filter let a newer order through';
  end if;
  -- Paging: the total is every match, the page only its rows.
  select count(*), max(total_count) into v_n, v from public.console_order_search('{}'::jsonb, 2, 0);
  if v_n > 2 or (v #>> '{}')::bigint <> (select count(*) from public.orders) then
    raise exception 'paging: % rows, total % (orders %)', v_n, v, (select count(*) from public.orders);
  end if;
  if (select count(*) from public.console_order_search(jsonb_build_object('customer_id', v_user), 1000, 0)) <> (select count(*) from public.orders where user_id = v_user) then
    raise exception 'the customer filter does not match the customer''s orders';
  end if;
  begin
    perform public.console_order_search(jsonb_build_object('from', 'yesterday-ish'));
    raise exception 'a bad day was accepted';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'expected BAD_REQUEST, got %', v_err; end if;
  end;
  -- Store staff: their location's orders only.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if not exists (select 1 from public.console_order_search(jsonb_build_object('q', v_number))) then raise exception 'staff cannot find their store''s order'; end if;
  if exists (select 1 from public.console_order_search('{}'::jsonb, 1000, 0) s where not exists (select 1 from public.store_members m where m.user_id = v_staff and m.store_id = s.store_id)) then
    raise exception 'staff found another location''s orders';
  end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  if not exists (select 1 from public.console_order_search(jsonb_build_object('q', v_number))) then raise exception 'support cannot find the order'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.console_order_search('{}'::jsonb);
    raise exception 'a customer searched every order';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;

  -- B. Categories: three levels ------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.categories (name, slug) values ('CA Dept', 'ca-dept') returning id into v_dept;
  insert into public.categories (name, slug, parent_id) values ('CA Cat', 'ca-cat', v_dept) returning id into v_cat;
  insert into public.categories (name, slug, parent_id, icon, description) values ('CA Sub', 'ca-sub', v_cat, '🍚', 'Rice of every kind') returning id into v_sub;
  begin
    insert into public.categories (name, slug, parent_id) values ('CA Too deep', 'ca-too-deep', v_sub);
    raise exception 'a fourth level was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'TOO_DEEP' then raise exception 'expected TOO_DEEP, got %', v_err; end if;
  end;
  insert into public.categories (name, slug) values ('CA Dept 2', 'ca-dept-2') returning id into v_dept2;
  insert into public.categories (name, slug, parent_id) values ('CA Cat 2', 'ca-cat-2', v_dept2) returning id into v_cat2;
  -- Moving a category that has sub categories under another category would make four levels.
  begin
    update public.categories set parent_id = v_cat2 where id = v_cat;
    raise exception 'a move to four levels was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'TOO_DEEP' then raise exception 'expected TOO_DEEP on a move, got %', v_err; end if;
  end;
  begin
    update public.categories set parent_id = v_cat where id = v_dept;
    raise exception 'a category was put under its own child';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not in ('CATEGORY_LOOP', 'TOO_DEEP') then raise exception 'expected CATEGORY_LOOP, got %', v_err; end if;
  end;
  -- A sub category moves to another category; a category without children moves under another department.
  update public.categories set parent_id = v_cat2 where id = v_sub;
  update public.categories set parent_id = v_dept2 where id = v_cat;
  begin
    update public.categories set description = repeat('x', 501) where id = v_sub;
    raise exception 'a 501-character description was saved';
  exception when check_violation then null;
  end;
  update public.categories set icon = null, description = null where id = v_sub;

  -- C. People search and the customer page -------------------------------------------------------
  if not exists (select 1 from public.admin_people_search(right(v_phone, 6)) s where s.id = v_user and s.orders >= 1) then
    raise exception 'people search by phone missed the customer';
  end if;
  if exists (select 1 from public.admin_people_search(null, 'rider') s where s.role <> 'rider') then raise exception 'the role filter let others through'; end if;
  v := public.admin_customer(v_user);
  if v->'profile'->>'phone' <> v_phone or (v->'stats'->>'orders')::int < 1 or jsonb_typeof(v->'tickets') <> 'array' or jsonb_typeof(v->'addresses') <> 'array' then
    raise exception 'customer page incomplete: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.admin_customer(v_user);
    raise exception 'a support agent opened the admins'' customer page';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;

  -- D. Private notes ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform public.order_note_add(v_order, 'Customer asked for no plastic bags', false);
  perform public.order_note_add(v_order, 'Gate 2, ring the bell twice', true);
  begin
    perform public.order_note_add(v_order, '   ', false);
    raise exception 'an empty note was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'expected BAD_REQUEST, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  perform public.order_note_add(v_order, 'Called the customer: all fine', false);
  select count(*) into v_notes from public.order_notes_list(v_order) n where n.author_name is not null or n.author_id is not null;
  if v_notes <> 3 then raise exception 'support should read 3 notes with their authors, got %', v_notes; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.order_notes_list(v_order);
    raise exception 'a customer read the private notes';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;
  if has_table_privilege('authenticated', 'public.order_notes', 'select') or has_table_privilege('anon', 'public.order_notes', 'select') then
    raise exception 'the notes table is open to apps';
  end if;
  update public.orders set rider_id = v_r1 where id = v_order;
  perform set_config('request.jwt.claim.sub', v_r1::text, true);
  if (select array_agg(n.body) from public.rider_order_notes(v_order) n) is distinct from array['Gate 2, ring the bell twice'] then
    raise exception 'the rider should see only the note marked for them';
  end if;
  perform set_config('request.jwt.claim.sub', v_r2::text, true);
  if exists (select 1 from public.rider_order_notes(v_order)) then raise exception 'another rider read the order''s notes'; end if;
  update public.orders set rider_id = null where id = v_order;

  -- E. An order nobody accepts ---------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (select (ten_min_store_min, b2b_store_min, admins_after_min) from public.order_wait_rules) is distinct from (2, 15, 3) then
    raise exception 'the rules should start at 2, 15 and 3 minutes';
  end if;
  -- Just placed: nothing yet; the customer sees nothing.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_order_wait(v_order)->>'stage' is not null then raise exception 'a new order should not be slow yet'; end if;
  begin
    perform public.cancel_order(v_order, v_user, 'Not accepted in time', true);
    raise exception 'a customer cancelled a fresh placed order';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'ORDER_CANNOT_BE_CANCELLED' then raise exception 'expected ORDER_CANNOT_BE_CANCELLED, got %', v_err; end if;
  end;
  -- 3 minutes: the store's manager.
  update public.order_events set created_at = now() - interval '3 minutes' where order_id = v_order and status = 'placed';
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_order_wait_checks();
  if (select store_alerted_at is null or admins_alerted_at is not null from public.order_wait_alerts where order_id = v_order) is distinct from false then
    raise exception 'after 3 minutes only the store should be alerted';
  end if;
  if (select store_people from public.order_wait_alerts where order_id = v_order) <> (select count(*) from public.store_members where store_id = v_store and role = 'staff')
     and not exists (select 1 from public.store_members where store_id = v_store and role = 'owner') then
    raise exception 'the store''s staff should be alerted when it has no owner';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_order_wait(v_order)->>'stage' is not null then raise exception 'the customer is told only with the admins'; end if;
  -- Run again: nothing is sent twice (an alert already sent keeps its time).
  update public.order_wait_alerts set store_alerted_at = now() - interval '1 hour' where order_id = v_order;
  perform public.run_order_wait_checks();
  if (select store_alerted_at from public.order_wait_alerts where order_id = v_order) <> now() - interval '1 hour' then
    raise exception 'an alert went out twice';
  end if;
  -- 6 minutes: the admins, red in the control room, and the customer told.
  update public.order_events set created_at = now() - interval '6 minutes' where order_id = v_order and status = 'placed';
  perform public.run_order_wait_checks();
  if (select admins_alerted_at is null or cancel_offered_at is not null from public.order_wait_alerts where order_id = v_order) is distinct from false then
    raise exception 'after 6 minutes the admins should be alerted, no cancel yet';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from public.admin_waiting_orders() w where w.id = v_order and w.stage = 'admins' and w.minutes >= 6) then
    raise exception 'the control room should list the waiting order';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_order_wait(v_order)->>'stage' <> 'slow' then raise exception 'the customer should be told the store is taking longer'; end if;
  begin
    perform public.cancel_order(v_order, v_user, 'Not accepted in time', true);
    raise exception 'cancelled before the longer limit';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'ORDER_CANNOT_BE_CANCELLED' then raise exception 'expected ORDER_CANNOT_BE_CANCELLED, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_waiting_orders();
    raise exception 'store staff opened the control room list';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;
  -- 11 minutes: the customer may cancel; the order closes with its stock back.
  update public.order_events set created_at = now() - interval '11 minutes' where order_id = v_order and status = 'placed';
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_order_wait_checks();
  if (select cancel_offered_at is null from public.order_wait_alerts where order_id = v_order) then raise exception 'the cancel offer was not sent'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_order_wait(v_order)->>'stage' <> 'cancel' then raise exception 'the customer should be offered the cancel'; end if;
  -- Another customer still cannot.
  begin
    perform public.cancel_order(v_order, v_r2, 'Not accepted in time', true);
    raise exception 'someone else cancelled the order';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;
  v_n := (select reserved from public.inventory where store_id = v_store and product_id = v_product);
  perform public.cancel_order(v_order, v_user, 'Not accepted in time', true);
  if (select status from public.orders where id = v_order) <> 'cancelled' then raise exception 'the customer''s cancel did not close the order'; end if;
  if (select reserved from public.inventory where store_id = v_store and product_id = v_product) <> v_n - 2 then raise exception 'the stock held was not freed'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_order_wait_checks();
  if exists (select 1 from public.order_wait_alerts where order_id = v_order) then raise exception 'a closed order kept its alerts'; end if;

  -- Paid from the wallet: the full amount goes back.
  update public.profiles set wallet_balance = 100000 where id = v_user;
  v_order2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'ration_wallet')->>'order_id')::uuid;
  if (select status from public.orders where id = v_order2) <> 'placed' then raise exception 'a wallet order should be placed at once'; end if;
  v_wallet := (select wallet_balance from public.profiles where id = v_user);
  update public.order_events set created_at = now() - interval '11 minutes' where order_id = v_order2 and status = 'placed';
  perform public.cancel_order(v_order2, v_user, 'Not accepted in time', true);
  if (select wallet_balance from public.profiles where id = v_user) <> v_wallet + (select total from public.orders where id = v_order2) then
    raise exception 'the wallet payment was not refunded in full';
  end if;

  -- B2B: waiting for the shop to confirm; 15 minutes to the shop, then the admins.
  v_order2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set channel = 'b2b', status = 'awaiting_confirmation', created_at = now() - interval '10 minutes' where id = v_order2;
  delete from public.order_events where order_id = v_order2;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_order_wait_checks();
  if exists (select 1 from public.order_wait_alerts where order_id = v_order2) then raise exception 'a B2B order at 10 minutes is not late yet'; end if;
  update public.orders set created_at = now() - interval '16 minutes' where id = v_order2;
  perform public.run_order_wait_checks();
  if (select store_alerted_at is null or admins_alerted_at is not null from public.order_wait_alerts where order_id = v_order2) is distinct from false then
    raise exception 'a B2B order at 16 minutes should alert the shop only';
  end if;
  -- Accepted (here: moved on): the order leaves the list.
  update public.orders set status = 'pending_payment' where id = v_order2;
  perform public.run_order_wait_checks();
  if exists (select 1 from public.order_wait_alerts where order_id = v_order2) then raise exception 'a confirmed B2B order kept its alerts'; end if;

  -- The rules: admins only, checked.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_set_order_wait_rules(jsonb_build_object('ten_min_store_min', 3, 'admins_after_min', 4, 'ten_min_cancel_min', 12));
  if (v->>'ten_min_store_min')::int <> 3 or (v->>'b2b_store_min')::int <> 15 or (v->>'ten_min_cancel_min')::int <> 12 then
    raise exception 'rules not saved: %', v;
  end if;
  begin
    perform public.admin_set_order_wait_rules(jsonb_build_object('ten_min_cancel_min', 5));
    raise exception 'a cancel limit before the admins'' alert was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_RULES' then raise exception 'expected BAD_RULES, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_set_order_wait_rules(jsonb_build_object('ten_min_store_min', 1));
    raise exception 'store staff changed the rules';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'expected FORBIDDEN, got %', v_err; end if;
  end;
  -- The job's functions are the database's own.
  if has_function_privilege('authenticated', 'public.run_order_wait_checks()', 'execute') then
    raise exception 'apps can run the alert job';
  end if;
end $$;
rollback;
