-- hunt-server (0137): the bug hunt's server fixes. Runs after smoke.sql. Everything rolled back.
-- A. The stock registers come whole: with more than 1,000 lines (the API's row limit for a list),
--    stock_register_rows holds every line, the same lines in the same order as the registers, with
--    the registers' own checks (a customer is refused, anon cannot call it, an unknown view is refused).
-- B. (0138) support_fill_agent, support_requeue_stale, support_auto_assign, support_open_count and
--    support_agent_online are the server's only; the ticket trigger and the agents' heartbeat still use them.
-- C. (0138) rider_alert_kind: an offer, the rider's own claim, or given by hand.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where kind = 'dark_store' order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_rows jsonb;
  v_n integer;
  v_seen boolean;
begin
  if v_admin is null or v_user is null or v_store is null or v_dal is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  for i in 1..1105 loop
    perform public.staff_record_stock(v_store, v_dal, 'intake', 1, 'hunt-server ' || i, 'HS-' || i, 5000);
  end loop;

  v_n := (select count(*) from public.stock_inward_register(v_day, v_day, v_store, v_dal));
  if v_n < 1105 then
    raise exception 'the inward register itself has % lines, expected at least 1105', v_n;
  end if;
  v_rows := public.stock_register_rows('inward', v_day, v_day, v_store, v_dal);
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) <> v_n then
    raise exception 'A. every inward line in one value: % of %', jsonb_array_length(v_rows), v_n;
  end if;
  -- The same lines in the same order (newest first), with the cost the admin may see.
  if (select array_agg(r.movement_id order by r.ordinality) from public.stock_inward_register(v_day, v_day, v_store, v_dal) with ordinality r)
     is distinct from (select array_agg((x->>'movement_id')::uuid order by o) from jsonb_array_elements(v_rows) with ordinality j(x, o)) then
    raise exception 'A. not the same lines in the same order as the inward register';
  end if;
  if (v_rows->0->>'unit_cost') is null or v_rows->0->>'note' is null or v_rows->0 ? 'ordinality' then
    raise exception 'A. a line as the register answers it (cost for an admin, no extra keys): %', v_rows->0;
  end if;
  if jsonb_array_length(public.stock_register_rows('outward', v_day, v_day, v_store, v_dal))
     <> (select count(*) from public.stock_outward_register(v_day, v_day, v_store, v_dal)) then
    raise exception 'A. outward: not every line';
  end if;
  v_rows := public.stock_register_rows('net', v_day, v_day, null, null);
  if jsonb_array_length(v_rows) <> (select count(*) from public.stock_net_register(v_day, v_day, null, null))
     or not exists (select 1 from jsonb_array_elements(v_rows) x where (x->>'product_id')::uuid = v_dal and (x->>'store_id')::uuid = v_store and (x->>'inward')::int >= 1105) then
    raise exception 'A. net: not every item, or the item''s 1105 in missing';
  end if;
  if jsonb_array_length(public.stock_register_rows('inward', v_day - 400, v_day - 400, v_store, v_dal)) <> 0 then
    raise exception 'A. an empty register is an empty list';
  end if;

  begin
    perform public.stock_register_rows('everything', v_day, v_day, v_store, null);
    raise exception 'A. an unknown view was answered';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- A customer: the registers' own check refuses.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_seen := false;
  begin
    perform public.stock_register_rows('inward', v_day, v_day, v_store, null);
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
    v_seen := true;
  end;
  if not v_seen then
    raise exception 'A. a customer read the stock register';
  end if;

  if has_function_privilege('anon', 'public.stock_register_rows(text, date, date, uuid, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.stock_register_rows(text, date, date, uuid, uuid)', 'execute') then
    raise exception 'A. grants: only logged-in people (the registers check who)';
  end if;
  raise notice 'A. stock registers whole OK';
end $$;

-- B (0138). The support queue's inner functions are the server's only: nobody logged in (or not)
-- calls them; the queue itself still works through them (heartbeat as an agent, a new ticket).
do $$
declare
  f text;
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_ticket uuid;
  v_beat jsonb;
begin
  foreach f in array array['public.support_fill_agent(uuid)', 'public.support_requeue_stale()', 'public.support_auto_assign(uuid)',
                           'public.support_open_count(uuid, text)', 'public.support_agent_online(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or not has_function_privilege('service_role', f, 'execute') then
      raise exception 'B. % must be callable by the server only', f;
    end if;
  end loop;

  -- A customer asking directly is refused by the database.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;
  begin
    perform public.support_requeue_stale();
    raise exception 'B. a customer requeued tickets';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.support_open_count(v_admin, 'customer');
    raise exception 'B. a customer read an agent''s open tickets';
  exception when insufficient_privilege then null;
  end;
  -- The paths people do use still reach them: a customer's ticket is auto-assigned (trigger) and an
  -- admin working as an agent sends a heartbeat (requeue, fill, counts).
  v_ticket := public.create_support_ticket(null, (select category from public.support_playbooks where kind = 'customer' and not photo_required and not item_issue order by sort_order limit 1), 'hunt-server: help please', '[]'::jsonb, '{}'::text[]);
  reset role;
  if v_ticket is null then
    raise exception 'B. the customer''s ticket was not made';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;
  v_beat := public.support_heartbeat();
  reset role;
  if v_beat->>'customer_open' is null then
    raise exception 'B. the heartbeat still counts the agent''s open tickets: %', v_beat;
  end if;
  raise notice 'B. support queue functions server-only OK';
end $$;

-- C (0138). How a rider came to have an order, for the rider's push: an offer to accept, the
-- rider's own claim, or given by the store or an admin. The server only.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_order uuid;
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  if v_rider is null or v_store is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, 'hunt-server C', 'HS-C', 5000);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.profiles set role = 'rider' where id = v_rider and role <> 'rider';

  -- Given by hand (the store's staff or an admin): 'assigned'.
  perform public.staff_assign_rider(v_order, v_rider);
  if public.rider_alert_kind(v_order, v_rider) <> 'assigned' then
    raise exception 'C. given by an admin: %', public.rider_alert_kind(v_order, v_rider);
  end if;
  -- An automatic assignment's offer with the accept timer: 'offer'.
  perform core.rider_offer(v_order, v_rider);
  if public.rider_alert_kind(v_order, v_rider) <> 'offer' then
    raise exception 'C. an open offer: %', public.rider_alert_kind(v_order, v_rider);
  end if;
  update public.rider_offers set status = 'cancelled', closed_at = now() where order_id = v_order and status = 'offered';
  -- The rider's own claim (its event is by the rider): 'own'.
  perform public.append_order_event(v_order, (select status from public.orders where id = v_order), 'Rider accepted', v_rider);
  if public.rider_alert_kind(v_order, v_rider) <> 'own' then
    raise exception 'C. the rider''s own claim: %', public.rider_alert_kind(v_order, v_rider);
  end if;
  if has_function_privilege('authenticated', 'public.rider_alert_kind(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.rider_alert_kind(uuid, uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.rider_alert_kind(uuid, uuid)', 'execute') then
    raise exception 'C. rider_alert_kind is the server''s only';
  end if;
  raise notice 'C. rider alert kinds OK';
end $$;
rollback;
