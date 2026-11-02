-- Runs after the other tests. Rider tabs (0060): a line on allotment (pending), earned on delivery
-- or a failed delivery, moved with the rider, void when cancelled or removed; per drop + per km
-- (straight line x road factor), at least the minimum, plus the tip; rates and bike kept per line;
-- a B2B shop's own riders have no tab; payments, bonuses and deductions under the admin; only
-- admins read tabs, a rider reads their own. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_rider2 uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_product uuid;
  v_order uuid;
  v_order2 uuid;
  v_order3 uuid;
  v_line public.rider_tab_lines%rowtype;
  v_km numeric;
  v_saved jsonb;
  v_entry uuid;
  v jsonb;
  v_n integer;
begin
  if v_admin is null or v_rider is null or v_rider2 is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.addresses set lat = 17.4500, lng = 78.3900 where id = v_addr;
  update public.stores set lat = 17.4300, lng = 78.4100 where id = v_store;
  v_km := round((extensions.st_distance(extensions.st_point(78.4100, 17.4300)::extensions.geography,
                                        extensions.st_point(78.3900, 17.4500)::extensions.geography) / 1000.0 * 1.4)::numeric, 1);
  if v_km < 3 or v_km > 5 then raise exception 'test distance unexpected: %', v_km; end if;

  -- Starting rates.
  v := public.admin_rider_pay_rates();
  if (v->>'own_per_drop')::int <> 2500 or (v->>'own_per_km')::int <> 900 or (v->>'own_minimum')::int <> 3500
     or (v->>'company_per_drop')::int <> 2500 or (v->>'company_per_km')::int <> 300 or (v->>'company_minimum')::int <> 3000
     or (v->>'road_factor')::numeric <> 1.4 then
    raise exception 'starting rates wrong: %', v;
  end if;

  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.quantity - i.reserved > 5 order by p.name limit 1);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  if exists (select 1 from public.rider_tab_lines where order_id = v_order) then raise exception 'line before a rider'; end if;

  -- Allotted: pending, own bike, per drop + per km.
  update public.orders set rider_id = v_rider, status = 'packing' where id = v_order;
  select * into v_line from public.rider_tab_lines where order_id = v_order and status <> 'void';
  if v_line.rider_id <> v_rider or v_line.status <> 'pending' or v_line.vehicle <> 'own' or v_line.km <> v_km
     or v_line.drop_pay <> 2500 or v_line.km_pay <> round(900 * v_km) or v_line.pay <> greatest(3500, 2500 + round(900 * v_km))
     or v_line.amount <> v_line.pay + v_line.tip then
    raise exception 'pending line wrong: % (km %)', to_jsonb(v_line), v_km;
  end if;

  -- The tip follows the order.
  update public.orders set tip = 2000 where id = v_order;
  select * into v_line from public.rider_tab_lines where order_id = v_order and status <> 'void';
  if v_line.tip <> 2000 or v_line.amount <> v_line.pay + 2000 then raise exception 'tip not on the line: %', to_jsonb(v_line); end if;

  -- Moved to another rider: the first line goes, the second is pending.
  update public.orders set rider_id = v_rider2 where id = v_order;
  if (select status || '/' || void_reason from public.rider_tab_lines where order_id = v_order and rider_id = v_rider) <> 'void/reassigned' then
    raise exception 'old rider line not void';
  end if;
  if (select count(*) from public.rider_tab_lines where order_id = v_order and status = 'pending' and rider_id = v_rider2) <> 1 then
    raise exception 'new rider line missing';
  end if;
  update public.orders set rider_id = v_rider where id = v_order;
  if (select count(*) from public.rider_tab_lines where order_id = v_order and status <> 'void') <> 1
     or (select rider_id from public.rider_tab_lines where order_id = v_order and status <> 'void') <> v_rider then
    raise exception 'moving back did not reuse the first line';
  end if;

  -- New rates reach only new deliveries.
  v := public.admin_set_rider_pay_rates(jsonb_build_object('own_per_drop', 3000, 'own_per_km', 1000, 'own_minimum', 4000,
                                                           'company_per_drop', 2500, 'company_per_km', 300, 'company_minimum', 3000, 'road_factor', 1.4));
  if (v->>'own_per_drop')::int <> 3000 then raise exception 'rates not saved: %', v; end if;
  begin
    perform public.admin_set_rider_pay_rates(jsonb_build_object('own_per_drop', -1, 'own_per_km', 1000, 'own_minimum', 4000,
                                                                'company_per_drop', 2500, 'company_per_km', 300, 'company_minimum', 3000, 'road_factor', 1.4));
    raise exception 'expected BAD_RATES';
  exception when others then if sqlerrm <> 'BAD_RATES' then raise; end if;
  end;
  if (select drop_pay from public.rider_tab_lines where order_id = v_order and status <> 'void') <> 2500 then
    raise exception 'a rate change reached an existing line';
  end if;
  v_order2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider, status = 'ready' where id = v_order2;
  if (select drop_pay from public.rider_tab_lines where order_id = v_order2 and status <> 'void') <> 3000 then
    raise exception 'new delivery not at the new rate';
  end if;

  -- Delivered: earned.
  update public.orders set status = 'delivered', delivered_at = now() where id = v_order;
  select * into v_line from public.rider_tab_lines where order_id = v_order and status <> 'void';
  if v_line.status <> 'earned' or v_line.earned_at is null then raise exception 'not earned on delivery: %', to_jsonb(v_line); end if;

  -- RATION's bike: pending lines take the new kind and its rates; earned lines keep theirs.
  v := public.admin_set_rider_vehicle(v_rider, 'company');
  if (select vehicle from public.rider_tab_lines where order_id = v_order2 and status <> 'void') <> 'company'
     or (select km_pay from public.rider_tab_lines where order_id = v_order2 and status <> 'void') <> round(300 * v_km)
     or (select pay from public.rider_tab_lines where order_id = v_order2 and status <> 'void') <> greatest(3000, 2500 + round(300 * v_km)) then
    raise exception 'pending line not re-rated for the bike: %', (select to_jsonb(l) from public.rider_tab_lines l where order_id = v_order2 and status <> 'void');
  end if;
  if (select vehicle from public.rider_tab_lines where order_id = v_order and status <> 'void') <> 'own' then
    raise exception 'earned line changed bike';
  end if;

  -- A failed delivery: cancelled, then recorded as failed: earned (the rider rode there).
  update public.orders set status = 'cancelled', cancelled_at = now() where id = v_order2;
  if (select status || '/' || void_reason from public.rider_tab_lines where order_id = v_order2) <> 'void/cancelled' then
    raise exception 'cancelled order line not void';
  end if;
  insert into public.failed_deliveries (order_id, store_id, rider_id, reason, goods, order_total)
  values (v_order2, v_store, v_rider, 'customer_not_responding', 'back_in_stock', (select total from public.orders where id = v_order2));
  if (select status from public.rider_tab_lines where order_id = v_order2) <> 'earned' then
    raise exception 'failed delivery not earned';
  end if;

  -- Removed (a void in the test system) and put back: the line goes and comes back as it was.
  v_order3 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider2, status = 'delivered', delivered_at = now() - interval '2 days' where id = v_order3;
  select * into v_line from public.rider_tab_lines where order_id = v_order3;
  if v_line.status <> 'earned' or v_line.earned_at > now() - interval '1 day' then raise exception 'back-dated delivery line wrong: %', to_jsonb(v_line); end if;
  v_saved := (select to_jsonb(o) from public.orders o where o.id = v_order3);
  delete from public.orders where id = v_order3;
  if (select status || '/' || void_reason from public.rider_tab_lines where order_id = v_order3) <> 'void/order_removed' then
    raise exception 'removed order line not void';
  end if;
  insert into public.orders select * from jsonb_populate_record(null::public.orders, v_saved);
  if (select status from public.rider_tab_lines where order_id = v_order3) <> 'earned'
     or (select id from public.rider_tab_lines where order_id = v_order3) <> v_line.id then
    raise exception 'restored order line not back';
  end if;

  -- A B2B shop's own delivery partner: no tab.
  insert into public.store_members (store_id, user_id, role)
  select s.id, v_rider2, 'delivery' from public.stores s where s.id <> v_store order by s.code limit 1;
  update public.orders set status = 'out_for_delivery', delivered_at = null where id = v_order3;
  if (select status || '/' || void_reason from public.rider_tab_lines where order_id = v_order3) <> 'void/no_tab' then
    raise exception 'shop rider kept a tab line';
  end if;
  begin
    perform public.admin_set_rider_vehicle(v_rider2, 'own');
    raise exception 'expected NO_TAB';
  exception when others then if sqlerrm <> 'NO_TAB' then raise; end if;
  end;
  delete from public.store_members where user_id = v_rider2 and role = 'delivery';

  -- Payments, bonuses and deductions under the admin; cancelled, never deleted.
  v := public.admin_rider_tab(v_rider);
  if (v->'summary'->>'earned')::bigint <> (select sum(amount) from public.rider_tab_lines where rider_id = v_rider and status = 'earned')
     or (v->'summary'->>'balance')::bigint <> (v->'summary'->>'earned')::bigint or jsonb_array_length(v->'lines') < 2
     or v->'rider'->>'vehicle' <> 'company' then
    raise exception 'tab wrong: %', v;
  end if;
  v := public.admin_rider_tab_record(v_rider, 'payment', 5000, 'cash', null, 'Paid at the store');
  v_entry := (v->>'id')::uuid;
  if (select created_by from public.rider_tab_entries where id = v_entry) <> v_admin then raise exception 'payment not under the admin'; end if;
  begin
    perform public.admin_rider_tab_record(v_rider, 'bonus', 1000, null, null, '  ');
    raise exception 'expected NOTE_NEEDED';
  exception when others then if sqlerrm <> 'NOTE_NEEDED' then raise; end if;
  end;
  begin
    perform public.admin_rider_tab_record(v_rider, 'payment', 1000, null, null, null);
    raise exception 'expected BAD_REQUEST';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_rider_tab_record(v_rider, 'bonus', 1000, null, null, 'Rain day');
  perform public.admin_rider_tab_record(v_rider, 'deduction', 300, null, null, 'Damaged bag');
  v := public.admin_rider_tab(v_rider);
  if (v->'summary'->>'balance')::bigint <> (v->'summary'->>'earned')::bigint - 5000 + 1000 - 300 or (v->'summary'->>'paid')::bigint <> 5000 then
    raise exception 'balance wrong: %', v->'summary';
  end if;
  perform public.admin_rider_tab_cancel_entry(v_entry, 'Recorded twice');
  v := public.admin_rider_tab(v_rider);
  if (v->'summary'->>'paid')::bigint <> 0 or not exists (select 1 from public.rider_tab_entries where id = v_entry and cancelled_by = v_admin) then
    raise exception 'cancel wrong: %', v->'summary';
  end if;
  select count(*) into v_n from public.admin_rider_tabs() t where t.rider_id in (v_rider, v_rider2);
  if v_n <> 2 then raise exception 'riders list wrong'; end if;
  if (select balance from public.admin_rider_tabs() t where t.rider_id = v_rider) <> (v->'summary'->>'balance')::bigint then
    raise exception 'list balance differs from the tab';
  end if;

  -- A rider reads their own tab; nobody else reads tabs.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.rider_my_tab();
  if not (v->>'has_tab')::boolean or v->>'vehicle' <> 'company' or (v->'summary'->>'earned')::bigint = 0 or v ? 'rider' then
    raise exception 'rider tab wrong: %', v;
  end if;
  begin
    perform public.admin_rider_tabs();
    raise exception 'a rider read every tab';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rider_my_tab();
    raise exception 'a customer read a tab';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.admin_rider_tab(v_rider);
    raise exception 'no login read a tab';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_rider_tabs()', 'execute')
     or has_function_privilege('anon', 'public.rider_my_tab(date, date)', 'execute')
     or has_table_privilege('authenticated', 'public.rider_tab_lines', 'select')
     or has_table_privilege('anon', 'public.rider_tab_entries', 'select') then
    raise exception 'tabs reachable without the functions';
  end if;

  -- A push brings orders: their lines are made there; lines whose order is gone go.
  delete from public.rider_tab_lines where order_id = v_order;
  v_n := core.rider_tab_sync_orders(array[v_order]);
  if v_n <> 1 or (select status from public.rider_tab_lines where order_id = v_order) <> 'earned' then raise exception 'sync did not rebuild the line'; end if;
end;
$$;
rollback;
