-- Runs after the other tests. Margin per location, stock health and the control room.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_order uuid;
  v_rep jsonb;
  v_store_row jsonb;
  v_room jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- A delivered order with a known cost
  perform public.staff_record_stock(v_store, v_dal, 'intake', 10, null, 'BILL-R', 10000);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_admin, null);

  v_rep := public.admin_margin_report((now() at time zone 'Asia/Kolkata')::date - 1, (now() at time zone 'Asia/Kolkata')::date, v_store);
  v_store_row := v_rep->'stores'->0;
  if (v_store_row->>'orders')::int < 1 or (v_store_row->>'cogs')::bigint < 20000 or (v_store_row->>'gross_margin')::bigint is null
     or (v_store_row->>'cost_coverage_pct') is null then
    raise exception 'margin report wrong: %', v_rep;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_rep->'top_items') i where (i->>'product_id')::uuid = v_dal) then raise exception 'dal missing from item margins'; end if;
  -- every delivered order in the period counts
  if (select count(*) from public.orders o where o.store_id = v_store and o.status = 'delivered' and o.delivered_at >= ((((now() at time zone 'Asia/Kolkata')::date - 1)::timestamp) at time zone 'Asia/Kolkata'))
     <> (v_store_row->>'orders')::int then
    raise exception 'margin report did not count every delivered order';
  end if;

  v_rep := public.admin_stock_health(30, v_store);
  if jsonb_array_length(v_rep->'availability') <> 1 or (v_rep->'availability'->0->>'listed')::int < 1 then raise exception 'stock health wrong: %', v_rep; end if;

  -- The control room shows a late 10-minute order
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set promised_at = now() - interval '5 minutes' where id = v_order;
  v_room := public.admin_control_room();
  if not exists (select 1 from jsonb_array_elements(v_room->'items') i where i->>'kind' = 'late_orders' and (i->>'count')::int >= 1
                   and exists (select 1 from jsonb_array_elements(i->'examples') e where e->>'href' = '/orders/' || v_order)) then
    raise exception 'late order not in the control room: %', v_room;
  end if;
  if (select count(*) from public.metric_definitions) < 8 then raise exception 'metric definitions missing'; end if;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_control_room();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'reports OK';
end $$;
