-- Runs after smoke.sql. Data groundwork: app events, stock-out periods, cost snapshots and the
-- unmet-demand report.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_q integer;
  v_r integer;
  v_order uuid;
  v_report jsonb;
begin
  -- Events: batched, odd ones dropped, tied to the signed-in shopper
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.log_events('sess-test-0001', 'app', jsonb_build_array(
       jsonb_build_object('event', 'search', 'query', '  Paneer Tikka ', 'results', 0, 'available', 0, 'section', 'ten_min', 'store_id', v_store),
       jsonb_build_object('event', 'product_view', 'product_id', v_dal, 'available', 0, 'store_id', v_store),
       jsonb_build_object('event', 'checkout_view', 'quantity', 2, 'store_id', v_store),
       jsonb_build_object('event', 'checkout_error', 'store_id', v_store, 'payload', jsonb_build_object('code', 'PRICE_CHANGED')),
       jsonb_build_object('event', 'drop_table', 'query', 'x'))) <> 4 then
    raise exception 'log_events should keep the 4 valid events';
  end if;
  if public.log_events('short', 'app', '[{"event": "search"}]'::jsonb) <> 0 then raise exception 'a bad session id should be ignored'; end if;
  if (select count(*) from public.analytics_events where user_id = v_user and session_id = 'sess-test-0001') <> 4
     or (select query from public.analytics_events where event = 'search' and session_id = 'sess-test-0001') <> 'paneer tikka' then
    raise exception 'events not stored as expected';
  end if;
  begin
    perform public.admin_unmet_demand(7);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- Stock-out periods open when an item runs out and close when it is back
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select quantity, reserved into v_q, v_r from public.inventory where store_id = v_store and product_id = v_dal;
  update public.stock_outages set ended_at = now() where store_id = v_store and product_id = v_dal and ended_at is null;
  update public.inventory set quantity = v_r where store_id = v_store and product_id = v_dal;
  if not exists (select 1 from public.stock_outages where store_id = v_store and product_id = v_dal and ended_at is null) then raise exception 'outage not opened'; end if;
  update public.inventory set quantity = v_q where store_id = v_store and product_id = v_dal;
  if exists (select 1 from public.stock_outages where store_id = v_store and product_id = v_dal and ended_at is null) then raise exception 'outage not closed'; end if;

  -- Costs: goods received with a cost set the location's last cost; new order lines keep it
  perform public.apply_stock_change(v_store, v_milk, 5, 'intake', 'BILL-1', 'test delivery', 2150);
  if (select last_unit_cost from public.inventory_costs where store_id = v_store and product_id = v_milk) <> 2150 then raise exception 'last cost not recorded'; end if;
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  if (select c.unit_cost from public.order_item_costs c join public.order_items i on i.id = c.order_item_id where i.order_id = v_order) <> 2150 then
    raise exception 'order line cost not kept';
  end if;

  -- The report
  v_report := public.admin_unmet_demand(7, v_store);
  if not exists (select 1 from jsonb_array_elements(v_report->'searches') s where s->>'query' = 'paneer tikka')
     or not exists (select 1 from jsonb_array_elements(v_report->'items') i where (i->>'product_id')::uuid = v_dal and (i->>'views_while_out')::int >= 1)
     or (v_report->'checkouts'->>'started')::int < 1
     or not exists (select 1 from jsonb_array_elements(v_report->'checkout_errors') e where e->>'code' = 'PRICE_CHANGED') then
    raise exception 'unmet demand report incomplete: %', v_report;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  if has_table_privilege('anon', 'public.analytics_events', 'select') and exists (select 1 from pg_policies where tablename = 'analytics_events' and 'anon' = any(roles)) then
    raise exception 'events must not be readable by the public';
  end if;
  raise notice 'data groundwork OK';
end $$;
