-- Runs after the other tests (0087). Console controls, everything rolled back:
-- A. Low-stock levels: the fixed default, the forecast (N days plus the lead time), a loose basin in
--    base units with its leeway, an admin's own level, alerts that open and close with the stock,
--    who sees them.
-- B. Coupons and banners: targeting by store, private codes (used by code, never listed), customers
--    inactive for N days, delete (unused: gone; used: archived), banners per store.
-- C. Payment options from Settings and the payment figures.
-- D. Cost prices for admins only: the stock lines' and batches' cost, the registers.
-- E. Tightening: inventory, reviews, rider locations, admin wallet credit.
-- F. Login codes: the Console's ceiling, the hourly counts, the alert, the AI card (warning, raise)
--    accepted through the admin's own path.
-- G. Missing-item refunds by agents: within the limit at once, without a photo or for a frequent
--    claimant an admin decides.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid;
  v_other_store uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_cat uuid := (select category_id from public.products where slug = 'toor-dal');
  v_half uuid;
  v_kg uuid;
  v_group uuid;
  v_basin uuid;
  v_level public.stock_levels%rowtype;
  v_free integer;
  v_res jsonb;
  v_o uuid;
  v_t uuid;
  v_id uuid;
  v_n integer;
  v_err text;
  v_code text;
  v_bal bigint;
  v_i integer;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  v_other_store := (select id from public.stores where kind = 'dark_store' and id <> v_store order by code limit 1);
  if v_admin is null or v_staff is null or v_agent is null or v_user is null or v_addr is null or v_store is null or v_dal is null or v_milk is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff') on conflict do nothing;

  -- ------------------------------------------------------------------ A. Low-stock levels
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 40, 'levels test');
  update public.inventory set listed = true where store_id = v_store and product_id in (v_dal, v_milk);
  perform public.admin_refresh_stock_levels(v_store);
  select * into v_level from public.stock_levels where store_id = v_store and product_id = v_dal;
  if v_level.product_id is null then raise exception 'no level for a listed item'; end if;
  if v_level.basis = 'default' and v_level.level <> 5 then raise exception 'default level should be 5: %', to_jsonb(v_level); end if;
  -- The forecast: 2 a day over 3 cover days and 2 days' lead time = 10
  update public.ai_features set mode = 'admins_only' where key = 'demand_forecast';
  insert into public.demand_forecasts (store_id, product_id, as_of, level, dow_index, forecast, next_7, next_14, history_days, observed_days, censored_days, adjusted_days, wanted_while_out, units_history)
  values (v_store, v_dal, current_date, 2, array[1,1,1,1,1,1,1], array_fill(2::numeric, array[14]), 14, 28, 56, 56, 0, 0, 0, 112)
  on conflict (store_id, product_id) do update set forecast = excluded.forecast, made_at = now();
  delete from public.supplier_products where product_id = v_dal;
  perform public.admin_refresh_stock_levels(v_store);
  select * into v_level from public.stock_levels where store_id = v_store and product_id = v_dal;
  if v_level.basis <> 'forecast' or v_level.level <> 10 or v_level.lead_days <> 2 or v_level.cover_days <> 3 then
    raise exception 'forecast level should be 10 (2 a day x (3 + 2)): %', to_jsonb(v_level);
  end if;
  perform public.admin_update_stock_level_settings('{"cover_days": 5}');
  perform public.admin_refresh_stock_levels(v_store);
  if (select level from public.stock_levels where store_id = v_store and product_id = v_dal) <> 14 then raise exception 'N = 5 should give 14'; end if;
  begin
    perform public.admin_update_stock_level_settings('{"cover_days": 99}');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- The alert opens when free stock falls to the level, and closes when it is back above
  update public.console_alerts set closed_at = now() where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null;
  v_free := (select quantity - reserved from public.inventory where store_id = v_store and product_id = v_dal);
  perform public.staff_record_stock(v_store, v_dal, 'outtake', v_free - 14, 'levels test', null, null, true);
  if not exists (select 1 from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null) then
    raise exception 'no alert at the level';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(v_store)) a where (a->>'product_id')::uuid = v_dal and (a->>'level')::int = 14 and (a->>'free')::int = 14) then
    raise exception 'admins should see the alert: %', public.console_alerts_open(v_store);
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) a where (a->>'product_id')::uuid = v_dal) then
    raise exception 'the store''s staff should see the alert';
  end if;
  perform public.console_alert_seen((select id from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null));
  if (select seen_by from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null) <> v_staff then
    raise exception 'seen should stay open, marked by the staff member';
  end if;
  begin
    perform public.admin_stock_levels(v_store);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.console_alerts_open(null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, 'levels test');
  if exists (select 1 from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null)
     or (select close_reason from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal order by opened_at desc limit 1) <> 'back_in_stock' then
    raise exception 'the alert should close when stock is back above the level';
  end if;
  -- An admin's own level
  perform public.admin_set_stock_level(v_store, v_dal, 100);
  if not exists (select 1 from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null) then
    raise exception 'an own level above the stock should open an alert';
  end if;
  perform public.admin_refresh_stock_levels(v_store);
  if (select override from public.stock_levels where store_id = v_store and product_id = v_dal) <> 100 then raise exception 'working out again keeps the own level'; end if;
  perform public.admin_set_stock_level(v_store, v_dal, null);
  if exists (select 1 from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_dal and closed_at is null) then
    raise exception 'back to the worked-out level should close the alert';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_stock_levels(v_store, 'toor')->'items') x where (x->>'product_id')::uuid = v_dal and x->>'basis' = 'forecast') then
    raise exception 'the levels page should list the item';
  end if;

  -- A loose basin: the sizes' forecasts in base units plus the leeway
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Test Chana Dal (Loose)', 'test-chana-dal-loose-500g', '500 g', 6500, 6000) returning id into v_half;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Test Chana Dal (Loose)', 'test-chana-dal-loose-1kg', '1 kg', 12000, 11000) returning id into v_kg;
  update public.inventory set listed = true where store_id = v_store and product_id in (v_half, v_kg);
  perform public.staff_record_stock(v_store, v_kg, 'intake', 20, 'levels test');
  v_group := public.admin_size_make_loose('Test Chana Dal', array[v_half, v_kg], 'dals');
  select basin_product_id into v_basin from public.product_groups where id = v_group;
  perform public.admin_set_leeway(v_group, null, 250);
  insert into public.demand_forecasts (store_id, product_id, as_of, level, dow_index, forecast, next_7, next_14, history_days, observed_days, censored_days, adjusted_days, wanted_while_out, units_history)
  values (v_store, v_half, current_date, 2, array[1,1,1,1,1,1,1], array_fill(2::numeric, array[14]), 14, 28, 56, 56, 0, 0, 0, 112),
         (v_store, v_kg, current_date, 1, array[1,1,1,1,1,1,1], array_fill(1::numeric, array[14]), 7, 14, 56, 56, 0, 0, 0, 56);
  perform public.admin_update_stock_level_settings('{"cover_days": 3}');
  perform public.admin_refresh_stock_levels(v_store);
  -- 5 days x (2 x 500 g + 1 x 1000 g) = 10000 g, plus 250 g leeway
  if (select level from public.stock_levels where store_id = v_store and product_id = v_basin) <> 10250 then
    raise exception 'basin level should be 10250 g: %', (select to_jsonb(l) from public.stock_levels l where store_id = v_store and product_id = v_basin);
  end if;
  if exists (select 1 from public.stock_levels where store_id = v_store and product_id in (v_half, v_kg)) then
    raise exception 'loose sizes work from their basin, not their own level';
  end if;
  -- 20 kg in the basin is above it; an order of 1 kg does not alert, taking 10 kg out does
  if exists (select 1 from public.console_alerts where kind = 'low_stock' and product_id = v_basin and closed_at is null) then raise exception 'basin above its level alerted'; end if;
  perform public.staff_record_stock(v_store, v_basin, 'outtake', 10000, 'levels test', null, null, true);
  if not exists (select 1 from public.console_alerts where kind = 'low_stock' and store_id = v_store and product_id = v_basin and closed_at is null) then
    raise exception 'the basin at its level should alert';
  end if;
  update public.ai_features set mode = 'off' where key = 'demand_forecast';
  raise notice 'A. low-stock levels OK';

  -- ------------------------------------------------------------------ B. Coupons and banners
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.coupons (code, title, discount_type, discount_value, store_ids) values ('ELSEWHERE50', 'Elsewhere', 'flat', 5000, array[v_other_store]);
  insert into public.coupons (code, title, discount_type, discount_value, listed) values ('SECRET20', 'Private', 'flat', 2000, false);
  insert into public.coupons (code, title, discount_type, discount_value, inactive_days) values ('COMEBACK', 'Come back', 'flat', 3000, 30);
  insert into public.coupons (code, title, discount_type, discount_value) values ('OPEN10', 'Open', 'flat', 1000);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_res := public.customer_coupons(v_store, null);
  if exists (select 1 from jsonb_array_elements(v_res) c where c->>'code' in ('ELSEWHERE50', 'SECRET20')) or not exists (select 1 from jsonb_array_elements(v_res) c where c->>'code' = 'OPEN10') then
    raise exception 'the list should leave out other stores'' and private coupons: %', v_res;
  end if;
  if public.coupon_by_code('secret20', v_store) ->> 'code' <> 'SECRET20' then raise exception 'a private code the customer knows should work'; end if;
  if public.coupon_by_code('ELSEWHERE50', v_store) is not null then raise exception 'another store''s coupon should not answer here'; end if;
  if public.coupon_by_code('COMEBACK', v_store) is not null and exists (select 1 from public.orders where user_id = v_user and created_at > now() - interval '30 days' and status not in ('cancelled', 'pending_payment')) then
    raise exception 'an active customer should not get the come-back coupon';
  end if;
  -- the table: private and targeted ones are not readable by customers
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  execute 'set local role authenticated';
  if exists (select 1 from public.coupons where code in ('SECRET20', 'ELSEWHERE50')) or not exists (select 1 from public.coupons where code = 'OPEN10') then
    execute 'reset role';
    raise exception 'customers list private or targeted coupons from the table';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 10, 'coupon test');
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', 'ELSEWHERE50');
    raise exception 'expected COUPON_NOT_HERE';
  exception when others then
    if sqlerrm <> 'COUPON_NOT_HERE' then raise; end if;
  end;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod', 'SECRET20')->>'order_id')::uuid;
  if (select discount from public.orders where id = v_o) <> 2000 then raise exception 'the private coupon should apply at checkout'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.admin_delete_coupon((select id from public.coupons where code = 'SECRET20')) <> 'archived' then raise exception 'a used coupon is archived'; end if;
  if (select is_active or deleted_at is null from public.coupons where code = 'SECRET20') then raise exception 'archived coupon still on'; end if;
  v_code := public.admin_delete_coupon((select id from public.coupons where code = 'OPEN10'));
  if v_code <> 'deleted' or exists (select 1 from public.coupons where code = 'OPEN10') then
    raise exception 'an unused coupon is deleted: %', v_code;
  end if;
  -- banners per store
  insert into public.banners (title, image_url, store_ids) values ('Here only', 'https://x.test/a.png', array[v_store]), ('There only', 'https://x.test/b.png', array[v_other_store]);
  perform set_config('request.jwt.claim.sub', '', true);
  v_res := public.customer_banners(v_store, null);
  if not exists (select 1 from jsonb_array_elements(v_res) b where b->>'title' = 'Here only') or exists (select 1 from jsonb_array_elements(v_res) b where b->>'title' = 'There only') then
    raise exception 'banners should follow the store: %', v_res;
  end if;
  raise notice 'B. coupons and banners OK';

  -- ------------------------------------------------------------------ C. Payments
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.admin_update_payment_settings('{"card_on": false, "cod_on": false}');
  if (v_res->>'card_on')::boolean or (v_res->>'cod_on')::boolean or not (v_res->>'upi_on')::boolean then raise exception 'payment settings not saved: %', v_res; end if;
  begin
    perform public.admin_update_payment_settings('{"online_on": false}');
    raise exception 'expected NO_PAYMENT_METHOD';
  exception when others then
    if sqlerrm <> 'NO_PAYMENT_METHOD' then raise; end if;
  end;
  begin
    perform public.admin_update_payment_settings('{"upi_on": false, "netbanking_on": false}');
    raise exception 'expected NO_ONLINE_METHOD';
  exception when others then
    if sqlerrm <> 'NO_ONLINE_METHOD' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  update public.payments set status = 'failed', raw = '{"error_description": "Bank server down"}' where order_id = v_o;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.admin_payment_figures(v_today - 1, v_today, v_store);
  if (v_res->'online'->>'failed')::int < 1 or not exists (select 1 from jsonb_array_elements(v_res->'reasons') r where r->>'reason' = 'Bank server down')
     or not exists (select 1 from jsonb_array_elements(v_res->'methods') m where m->>'method' = 'upi')
     or not exists (select 1 from jsonb_array_elements(v_res->'mix') m where m->>'method' = 'cod') then
    raise exception 'payment figures wrong: %', v_res;
  end if;
  if (select count(*) from jsonb_array_elements(public.report_payment_figures_core(v_today - 1, v_today, v_store, null, array[v_o])->'recent_failures')) <> 1 then
    raise exception 'the core should take the order lists';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_payment_figures(current_date, current_date, null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'C. payments OK';

  -- ------------------------------------------------------------------ D. Cost prices for admins only
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 10, 'cost test', 'BILL-C1', 2100);
  v_id := (select id from public.stock_movements where store_id = v_store and product_id = v_milk and reference = 'BILL-C1');
  if (select unit_cost from public.admin_stock_line_costs(array[v_id])) <> 2100 then raise exception 'admins read the cost'; end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  if exists (select 1 from public.admin_stock_line_costs(array[v_id])) then raise exception 'support should not read the cost'; end if;
  if exists (select 1 from public.stock_inward_register(v_today - 1, v_today, v_store, v_milk) r where r.unit_cost is not null) then
    raise exception 'the register shows support a cost';
  end if;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    perform unit_cost from public.stock_movements limit 1;
    execute 'reset role';
    raise exception 'unit cost readable from the stock lines';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  execute 'set local role authenticated';
  begin
    perform unit_cost from public.stock_batches limit 1;
    execute 'reset role';
    raise exception 'unit cost readable from the batches';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  execute 'set local role authenticated';
  perform id, quantity, reference from public.stock_movements limit 1;   -- the rest stays readable
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from public.stock_inward_register(v_today - 1, v_today, v_store, v_milk) r where r.unit_cost = 2100) then
    raise exception 'the register shows admins the cost';
  end if;
  raise notice 'D. cost prices OK';

  -- ------------------------------------------------------------------ E. Tightening
  -- Inventory: visitors read store_stock (capped at 50), not the inventory
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  v_n := (select count(*) from public.inventory);
  v_i := (select max(available) from public.store_stock);
  execute 'reset role';
  if v_n <> 0 then raise exception 'visitors read the inventory (% rows)', v_n; end if;
  if v_i is null or v_i > 50 then raise exception 'store_stock should show stock up to 50: %', v_i; end if;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role authenticated';
  v_n := (select count(*) from public.inventory where store_id = v_store);
  v_i := (select count(*) from public.inventory where store_id = v_other_store);
  execute 'reset role';
  if v_n = 0 or (v_i > 0 and not exists (select 1 from public.store_members where store_id = v_other_store and user_id = v_staff)) then
    raise exception 'store staff read their own store''s inventory only (% / %)', v_n, v_i;
  end if;
  if (select count(*) from public.search_products(v_store, 'dal', 5)) = 0 then raise exception 'search should still work'; end if;
  -- Reviews
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  v_o := (select o.id from public.orders o where o.user_id = v_user order by created_at desc limit 1);
  perform public.advance_order(v_o, 'delivered', null, null);
  insert into public.product_reviews (product_id, user_id, order_id, rating, body)
  select oi.product_id, v_user, v_o, 4, 'Good' from public.order_items oi where oi.order_id = v_o limit 1 returning id into v_id;
  begin
    update public.product_reviews set product_id = v_milk where id = v_id;
    raise exception 'expected REVIEW_FIXED';
  exception when others then
    if sqlerrm <> 'REVIEW_FIXED' then raise; end if;
  end;
  if not exists (select 1 from public.product_reviews_public((select product_id from public.product_reviews where id = v_id)) where body = 'Good') then
    raise exception 'the public reads the review words';
  end if;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role authenticated';
  v_n := (select count(*) from public.product_reviews where id = v_id);
  execute 'reset role';
  if v_n <> 0 then raise exception 'someone else read who wrote a review'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  v_n := (select count(*) from public.product_reviews where id = v_id);
  update public.product_reviews set rating = 5 where id = v_id;
  execute 'reset role';
  if v_n <> 1 or (select rating from public.product_reviews where id = v_id) <> 5 then raise exception 'the reviewer reads and changes their own review'; end if;
  -- Rider locations: no direct writes
  execute 'set local role authenticated';
  begin
    insert into public.rider_locations (rider_id, lat, lng) values (v_user, 17.4, 78.4);
    execute 'reset role';
    raise exception 'a customer wrote a rider location';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  -- Wallet credit: a reason, the limit, a confirmation, logged under the admin
  execute 'set local role authenticated';
  begin
    insert into public.wallet_transactions (user_id, amount, kind, note) values (v_user, 100, 'refund', 'x');
    execute 'reset role';
    raise exception 'a bare wallet row was written';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_wallet_credit_settings(100000, 20000);
  v_bal := (select wallet_balance from public.profiles where id = v_user);
  begin
    perform public.admin_credit_wallet(v_user, 150000, 'Goodwill');
    raise exception 'expected CREDIT_TOO_BIG';
  exception when others then
    if sqlerrm <> 'CREDIT_TOO_BIG:100000' then raise; end if;
  end;
  begin
    perform public.admin_credit_wallet(v_user, 50000, 'Goodwill');
    raise exception 'expected CONFIRM_NEEDED';
  exception when others then
    if sqlerrm <> 'CONFIRM_NEEDED:20000' then raise; end if;
  end;
  if public.admin_credit_wallet(v_user, 50000, 'Goodwill for a late order', true) <> v_bal + 50000 then raise exception 'credit should change the balance'; end if;
  if (select created_by from public.wallet_transactions where user_id = v_user and kind = 'admin_credit' order by created_at desc limit 1) <> v_admin then
    raise exception 'the credit is logged under the admin';
  end if;
  if (public.admin_wallet_lookup('9999900001')->>'wallet_balance')::bigint <> v_bal + 50000 then raise exception 'lookup by phone'; end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.admin_credit_wallet(v_user, 100, 'Goodwill');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'E. tightening OK';

  -- ------------------------------------------------------------------ F. Login codes
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_login_code_settings('{"per_hour": 10}');
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.sms_sends;
  delete from public.login_code_hours;
  delete from public.console_alerts where kind = 'login_codes';
  for v_i in 1..10 loop
    if public.sms_send_check(md5('n' || v_i) || md5('x'), lpad(v_i::text, 4, '0')) <> 'ok' then raise exception 'code % should go', v_i; end if;
  end loop;
  if public.sms_send_check(md5('n11') || md5('x'), '0011') <> 'ALL_HOUR' then raise exception 'the Console''s ceiling of 10 should stop the 11th'; end if;
  if (select codes || '/' || refused || '/' || numbers from public.login_code_hours where hour = public.ist_hour(now())) <> '10/1/10' then
    raise exception 'hourly counts wrong: %', (select to_jsonb(h) from public.login_code_hours h where hour = public.ist_hour(now()));
  end if;
  if (select details->>'why' from public.console_alerts where kind = 'login_codes' and closed_at is null) <> 'ceiling' then
    raise exception 'admins should be alerted at the ceiling';
  end if;
  -- The AI card: an attack-like hour gives a warning, not a raise
  update public.ai_features set mode = 'admins_only' where key = 'login_code_advice';
  insert into public.login_code_hours (hour, codes, refused, numbers, verified, new_customers)
  values (public.ist_hour(now()) - interval '2 hours', 40, 0, 40, 2, 0);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.admin_login_codes(2);
  if v_res->'suggestion'->'output'->>'kind' <> 'warning' or jsonb_array_length(v_res->'hours') <> 48 then
    raise exception 'an attack-like hour should give a warning: %', v_res->'suggestion';
  end if;
  perform public.ai_decide((v_res->'suggestion'->>'id')::uuid, 'accepted', 'checked');
  -- Real growth: busy hours with most codes verified and new customers: a higher ceiling
  delete from public.login_code_hours where hour < public.ist_hour(now());
  insert into public.login_code_hours (hour, codes, refused, numbers, verified, new_customers)
  select public.ist_hour(now()) - make_interval(hours => g), 9, 0, 9, 8, 2 from generate_series(1, 3) g;
  v_res := public.admin_login_codes(7);
  if v_res->'suggestion'->'output'->>'kind' <> 'raise' or (v_res->'suggestion'->'output'->>'suggested')::int <> 60 then
    raise exception 'growth should suggest 60: %', v_res->'suggestion';
  end if;
  if (select status from public.ai_recommendations where id = (v_res->'suggestion'->>'id')::uuid) <> 'pending' then raise exception 'the suggestion waits for a person'; end if;
  if (select per_hour from public.login_code_settings) <> 10 then raise exception 'nothing changes until a person accepts'; end if;
  -- Accepted (edited to 50) through the admin's own path
  perform public.admin_update_login_code_settings('{"per_hour": 50}');
  perform public.ai_decide((v_res->'suggestion'->>'id')::uuid, 'edited', null, '{"per_hour": 50}');
  if (select per_hour || '/' || updated_by from public.login_code_settings) <> '50/' || v_admin
     or (select decided_by from public.ai_recommendations where id = (v_res->'suggestion'->>'id')::uuid) <> v_admin then
    raise exception 'accepting should change the setting under the admin';
  end if;
  update public.ai_features set mode = 'off' where key = 'login_code_advice';
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_login_codes(7);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'F. login codes OK';

  -- ------------------------------------------------------------------ G. Missing items by agents
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 10, 'missing test');
  perform public.admin_update_missing_item_rules(3, 30);
  update public.support_settings set repeat_claims = 100;
  for v_i in 1..4 loop
    perform set_config('request.jwt.claim.sub', '', true);
    v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
    perform public.advance_order(v_o, 'delivered', null, null);
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    v_t := public.create_support_ticket(v_o, 'missing_item', 'One dal missing',
             jsonb_build_array(jsonb_build_object('order_item_id', (select id from public.order_items where order_id = v_o), 'quantity', 1)), array[v_user::text || '/m.jpg']);
    if v_i = 2 then
      update public.support_messages set attachments = '{}' where ticket_id = v_t;   -- a ticket without a photo
    end if;
    perform set_config('request.jwt.claim.sub', v_agent::text, true);
    v_res := public.support_request_missing_items(v_t, jsonb_build_array(jsonb_build_object('order_item_id', (select id from public.order_items where order_id = v_o), 'quantity', 1)), 'wallet', 'Photo shows one packet');
    if v_i = 1 then
      if v_res->>'status' <> 'done' or not (v_res->>'settled_by_agent')::boolean
         or (select decided_by from public.support_approvals where id = (v_res->>'approval_id')::uuid) <> v_agent
         or not exists (select 1 from public.support_refunds where ticket_id = v_t) then
        raise exception 'within the limit the agent settles it at once: %', v_res;
      end if;
    elsif v_i = 2 then
      if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'no_photo' then raise exception 'without a photo an admin decides: %', v_res; end if;
    elsif v_i = 3 then
      if v_res->>'status' <> 'approval_required' or not (v_res->'rules') ? 'frequent_missing' then raise exception 'the third claim in 30 days goes to an admin: %', v_res; end if;
    end if;
    exit when v_i = 3;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'G. missing items by agents OK';
end $$;
rollback;
