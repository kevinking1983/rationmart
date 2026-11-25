-- Runs after the other tests. The packer and rider assistants (0058): both features start off; the
-- picking list gives each item's rack and the batch to take first in the stock register's own order;
-- substitutes offer similar items in stock only with the customer's agreement on the phone; the AI
-- role reads only and writes nothing but its recommendations; the rider's next stop, today's cash and
-- the "customer not answering" ticket (the start of the failed-delivery path) are the rider's own.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_rider2 uuid := (select id from public.profiles where phone = '919999900012');
  v_rc uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_similar uuid := (select id from public.products where slug = 'fortune-toor-dal-1kg');
  v_order uuid;
  v_line uuid;
  v_new_line uuid;
  v jsonb;
  v_n integer;
  v_text text;
  v_total bigint;
  v_cash_before bigint;
begin
  -- The register: two new features, both off.
  if (select count(*) from public.ai_features where key in ('packer_assistant', 'rider_assistant') and mode = 'off') <> 2 then
    raise exception 'packer and rider assistant features missing or not off';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('packer_assistant');
    raise exception 'expected AI_OFF';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';

  -- The AI role still runs read-only functions only, and no table; people cannot run its read function.
  select count(*), string_agg(p.oid::regprocedure::text, ', ') into v_n, v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('ai_service', p.oid, 'execute')
     and p.provolatile = 'v' and p.proname not in ('ai_begin', 'ai_record_recommendation');
  if v_n <> 0 then raise exception 'the AI role can run functions that may write: %', v_text; end if;
  if has_function_privilege('ai_service', 'public.staff_substitute_item(uuid, uuid, boolean)', 'execute')
     or has_function_privilege('ai_service', 'public.create_store_ticket(uuid, text, text, text[])', 'execute')
     or has_function_privilege('ai_service', 'public.rider_advance_order(uuid, public.order_status, text)', 'execute')
     or has_function_privilege('ai_service', 'public.rider_complete_delivery(uuid, text, text)', 'execute')
     or has_function_privilege('ai_service', 'public.rider_ask_failed_delivery(uuid, integer, text)', 'execute')
     or has_function_privilege('ai_service', 'public.packer_pick_list(uuid)', 'execute') then
    raise exception 'the AI role can run a person''s action';
  end if;
  if not has_function_privilege('ai_service', 'public.ai_ops_pick_line(uuid)', 'execute') or not has_function_privilege('ai_service', 'public.substitution_options(uuid)', 'execute') then
    raise exception 'the AI role cannot read the packing line or the substitutes';
  end if;
  if has_function_privilege('authenticated', 'public.ai_ops_pick_line(uuid)', 'execute') or has_function_privilege('anon', 'public.packer_pick_list(uuid)', 'execute') then
    raise exception 'ai_ops_pick_line is for the AI role only, packer_pick_list for signed-in people';
  end if;

  -- Two batches of toor dal at RC01: the one expiring first is picked first (admins record goods received).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_rc, v_dal, 'intake', 5, 'test', 'OPS-B1', null, false, 'LATE-1', current_date + 300);
  perform public.staff_record_stock(v_rc, v_dal, 'intake', 5, 'test', 'OPS-B2', null, false, 'EARLY-1', current_date + 200);
  perform public.set_item_bin(v_rc, v_dal, 'b2-3');
  update public.customer_preferences set substitution_mode = 'call_me' where user_id = v_user;
  v_order := (public.place_order(v_user, v_rc, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  v_line := (select id from public.order_items where order_id = v_order);
  v_total := (select total from public.orders where id = v_order);

  -- The picking list: store staff of the location only.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.packer_pick_list(v_order);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.packer_pick_list(v_order);
  if v->>'order_number' is null or jsonb_array_length(v->'lines') <> 1 or v->'lines'->0->>'bin' <> 'B2-3' or (v->'lines'->0->>'quantity')::int <> 2 then
    raise exception 'pick list wrong: %', v;
  end if;
  if v->'lines'->0->'batches'->0->>'batch_code' <> 'EARLY-1' or v->'lines'->0->'batches'->1->>'batch_code' <> 'LATE-1' then
    raise exception 'batches not first to expire first: %', v->'lines'->0->'batches';
  end if;
  if v::text ~ '919999900001|12 MG Road' then raise exception 'customer details in the pick list'; end if;

  -- The AI role reads the line (for a stock-check prompt) as the asking store staff member; nothing about the customer.
  execute 'set local role ai_service';
  v := public.ai_ops_pick_line(v_line);
  if v->>'product_id' <> v_dal::text or (v->>'in_stock')::int < 10 or v->>'store_kind' <> 'dark_store' or v ? 'user_id'
     or (v->>'expected_on_shelf')::int <> (v->>'in_stock')::int - (v->>'packed_elsewhere')::int then
    raise exception 'pick line wrong: %', v;
  end if;
  execute 'reset role';

  -- Substitutes: similar items in stock (not linked) are offered, never within the customer's choice.
  if not exists (select 1 from public.substitution_options(v_line) o where o.product_id = v_similar and o.kind = 'similar' and not o.allowed and o.why like 'Similar item%') then
    raise exception 'similar item not offered: %', (select jsonb_agg(o) from public.substitution_options(v_line) o);
  end if;
  if (select count(*) from public.substitution_options(v_line) o where o.kind = 'similar') > 5 then raise exception 'too many similar items'; end if;
  begin
    perform public.staff_substitute_item(v_line, v_similar);
    raise exception 'expected CUSTOMER_CHOICE';
  exception when others then
    if sqlerrm not like 'CUSTOMER_CHOICE:%' then raise; end if;
  end;
  -- With the customer's agreement on the phone, through the normal function, logged under the packer.
  v := public.staff_substitute_item(v_line, v_similar, true);
  v_new_line := (v->>'item_id')::uuid;
  if (select product_id from public.order_items where id = v_new_line) <> v_similar
     or not exists (select 1 from public.substitution_events where order_id = v_order and substitute_product_id = v_similar and agreed_by_call and actor = v_staff) then
    raise exception 'similar substitution not made or not logged: %', v;
  end if;
  v_total := (select total from public.orders where id = v_order);

  -- Packing done: the normal steps as the packer; a rider is assigned.
  perform public.staff_advance_order(v_order, 'accepted');
  perform public.staff_advance_order(v_order, 'packing');
  perform public.staff_advance_order(v_order, 'ready');
  perform public.staff_assign_rider(v_order, v_rider);

  -- The rider's next stop: area, items, payment, cash to collect; only their own.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.rider_next_stop(v_order);
  if v->>'order_id' <> v_order::text or (v->>'items')::int <> 1 or (v->>'units')::int <> 2 or v->>'payment_method' <> 'cod'
     or (v->>'cash_to_collect')::bigint <> v_total or v->>'area' <> 'Bengaluru' or v->'pickup'->>'name' is null then
    raise exception 'next stop wrong: %', v;
  end if;
  if v::text ~ '919999900001|12 MG Road' then raise exception 'phone number or street in the next stop'; end if;
  if public.rider_next_stop() is null then raise exception 'no next stop'; end if;
  -- Not out for delivery yet: no failed-delivery ticket.
  begin
    perform public.rider_ask_failed_delivery(v_order, 3, null);
    raise exception 'expected NOT_OUT_FOR_DELIVERY';
  exception when others then
    if sqlerrm <> 'NOT_OUT_FOR_DELIVERY' then raise; end if;
  end;
  -- The store checked every item (0088: the rider cannot pick up an unchecked order).
  insert into public.order_item_checks (order_item_id, order_id, checked, cold_bag)
  select id, order_id, quantity, true from public.order_items where order_id = v_order and quantity > 0;
  perform public.rider_advance_order(v_order, 'picked_up');
  perform public.rider_advance_order(v_order, 'out_for_delivery');
  perform set_config('request.jwt.claim.sub', v_rider2::text, true);
  if public.rider_next_stop(v_order) is not null then raise exception 'another rider sees this stop'; end if;
  begin
    perform public.rider_ask_failed_delivery(v_order, 3, null);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then
    if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if;
  end;

  -- Customer not answering: one urgent ticket for support, the rider's note for agents only; the order is unchanged.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  -- At the door (0073): arrived at the pin, the calls logged and the wait over.
  insert into public.rider_locations (rider_id, lat, lng)
  select v_rider, (address_snapshot->>'lat')::float8, (address_snapshot->>'lng')::float8 from public.orders where id = v_order
  on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now(), hold_until = null;
  perform public.rider_arrived(v_order);
  update public.order_door set arrived_at = now() - interval '20 minutes' where order_id = v_order;
  perform public.rider_log_call(v_order) from generate_series(1, 7);
  v := public.rider_ask_failed_delivery(v_order, 3, 'Gate locked');
  if (v->>'existing')::boolean or (select priority || '/' || category || '/' || created_by::text from public.support_tickets where id = (v->>'ticket_id')::uuid)
       <> 'urgent/delivery_not_reached/' || v_rider::text then
    raise exception 'ticket wrong: %', v;
  end if;
  if (select count(*) from public.support_messages where ticket_id = (v->>'ticket_id')::uuid and internal and body like '%7 calls since arriving%Gate locked%') <> 1 then
    raise exception 'rider note missing';
  end if;
  if (public.rider_ask_failed_delivery(v_order, 5, null)->>'existing')::boolean is not true then raise exception 'a second ticket was opened'; end if;
  if (select status from public.orders where id = v_order) <> 'out_for_delivery' then raise exception 'the ticket changed the order'; end if;

  -- Cash today: what was collected at the door (the normal delivery, cash).
  v_cash_before := (public.rider_cash_today()->>'collected_cash')::bigint;
  if (public.rider_cash_today()->>'to_collect')::bigint < v_total then raise exception 'cash to collect wrong: %', public.rider_cash_today(); end if;
  perform public.rider_complete_delivery(v_order, 'cash');
  v := public.rider_cash_today();
  if (v->>'collected_cash')::bigint <> v_cash_before + v_total or (v->>'cash_in_hand')::bigint > (v->>'collected_cash')::bigint then
    raise exception 'cash today wrong: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.rider_cash_today();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- Switched on for admins only: the AI role begins; store staff are still refused.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('packer_assistant', '{"mode": "admins_only"}');
  perform public.admin_update_ai_feature('rider_assistant', '{"mode": "admins_only"}');
  execute 'set local role ai_service';
  v := public.ai_begin('packer_assistant');
  if v->'route' <> '["local"]'::jsonb then raise exception 'ai_begin wrong (local only, 0097): %', v; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('packer_assistant');
    raise exception 'expected AI_OFF';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('packer_assistant', '{"mode": "off"}');
  perform public.admin_update_ai_feature('rider_assistant', '{"mode": "off"}');
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'packer and rider assistants OK';
end $$;
