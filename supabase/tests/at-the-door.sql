-- Runs after the other tests. At the door (0073, owner's point 29) and rider help (point 77):
-- arrival only within the radius of the pin; "customer not answering" only after the wait and the
-- calls; refused at the door; the penalty (delivery + handling + the rider's trip + packing + the
-- gateway fee for online payments), kept from a prepaid refund or owed as dues; dues turn cash on
-- delivery off until paid (wallet, online) or waived; the delivery code, wrong codes, the lock and
-- the admin's override; delivered away from the pin needs a reason and the code and is flagged;
-- SOS alerts. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_product uuid;
  v_items jsonb;
  v_o uuid;
  v_o2 uuid;
  v_o3 uuid;
  v_total bigint;
  v jsonb;
  v_t uuid;
  v_ap uuid;
  v_pay bigint;
  v_expect bigint;
  v_fee bigint;
  v_dues uuid;
  v_wallet bigint;
  v_code text;
  v_order public.orders%rowtype;
  w record;
  i integer;
begin
  if v_admin is null or v_agent is null or v_rider is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  update public.addresses set lat = 17.4500, lng = 78.3900 where id = v_addr;
  update public.stores set lat = 17.4300, lng = 78.4100 where id = v_store;
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and p.price > 0 and i.quantity - i.reserved > 20 order by p.name limit 1);
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1));

  -- ---------------------------------------------------------------------------------------------
  -- Settings: the owner's numbers; admins change them, nobody else.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_door_rules();
  if (v->>'radius_m')::int <> 200 or (v->>'wait_min')::int <> 15 or (v->>'wait_calls')::int <> 7 or (v->>'b2b_wait_min')::int <> 30
     or (v->>'b2b_wait_calls')::int <> 10 or (v->>'code_cash_above')::bigint <> 100000 or (v->>'code_any_above')::bigint <> 200000
     or not (v->>'code_b2b')::boolean or (v->>'cod_off_years')::int <> 5 or v->>'emergency_phone' <> '112' then
    raise exception 'door rules defaults wrong: %', v;
  end if;
  v := public.admin_set_door_rules('{"packing_cost": 1500, "gateway_fee_pct": 2, "support_phone": "+91 98765 43210"}');
  if (v->>'packing_cost')::bigint <> 1500 or v->>'support_phone' <> '919876543210' then raise exception 'rules not saved: %', v; end if;
  begin
    perform public.admin_set_door_rules('{"radius_m": 5}');
    raise exception 'expected BAD_RULES';
  exception when others then
    if sqlerrm <> 'BAD_RULES' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.admin_set_door_rules('{"radius_m": 300}');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- The wait: 15 minutes and 7 calls, 30 and 10 for B2B.
  select * into v_order from public.orders limit 1;
  v_order.channel := 'ten_min';
  select * into w from core.door_wait(v_order);
  if w.wait_min <> 15 or w.calls <> 7 then raise exception '10-minute wait wrong'; end if;
  v_order.channel := 'two_day';
  select * into w from core.door_wait(v_order);
  if w.wait_min <> 15 or w.calls <> 7 then raise exception '2-day wait wrong'; end if;
  v_order.channel := 'b2b';
  select * into w from core.door_wait(v_order);
  if w.wait_min <> 30 or w.calls <> 10 then raise exception 'B2B wait wrong'; end if;

  -- Delivery code rules: cash over ₹1,000, any order over ₹2,000, every B2B order.
  v_order.channel := 'ten_min'; v_order.payment_method := 'cod'; v_order.total := 100000;
  if core.door_code_required(v_order) then raise exception 'cash ₹1,000 needs no code'; end if;
  v_order.total := 100001;
  if not core.door_code_required(v_order) then raise exception 'cash over ₹1,000 needs the code'; end if;
  v_order.payment_method := 'upi'; v_order.total := 150000;
  if core.door_code_required(v_order) then raise exception 'prepaid ₹1,500 needs no code'; end if;
  v_order.total := 200001;
  if not core.door_code_required(v_order) then raise exception 'over ₹2,000 needs the code'; end if;
  v_order.channel := 'b2b'; v_order.total := 100;
  if not core.door_code_required(v_order) then raise exception 'B2B needs the code'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- A prepaid (UPI) order the customer does not answer for.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  v := public.place_order(v_user, v_store, v_addr, v_items, 'upi');
  v_o := (v->>'order_id')::uuid;
  v_total := (v->>'total')::bigint;
  perform public.confirm_payment(v_o, 'order_door1', 'pay_door1', 'upi', null, v_total);
  update public.orders set rider_id = v_rider where id = v_o;
  perform public.advance_order(v_o, 'out_for_delivery', v_admin, null);
  if (select code from public.order_delivery_codes where order_id = v_o) !~ '^[0-9]{4}$' then raise exception 'no delivery code made'; end if;

  -- The customer sees their code; the rider cannot read it.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.order_delivery_code(v_o);
  if v->>'code' <> (select code from public.order_delivery_codes where order_id = v_o) or (v->>'required')::boolean then
    raise exception 'customer code wrong: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.order_delivery_code(v_o);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then
    if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if;
  end;
  execute 'set local role authenticated';
  begin
    perform code from public.order_delivery_codes;
    raise exception 'codes readable';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Arrived: no fresh location, then too far, then within 200 m.
  delete from public.rider_locations where rider_id = v_rider;
  begin
    perform public.rider_arrived(v_o);
    raise exception 'expected LOCATION_REQUIRED';
  exception when others then
    if sqlerrm <> 'LOCATION_REQUIRED' then raise; end if;
  end;
  insert into public.rider_locations (rider_id, lat, lng, updated_at) values (v_rider, 17.4505, 78.3900, now() - interval '10 minutes');
  begin
    perform public.rider_arrived(v_o);
    raise exception 'expected LOCATION_REQUIRED (stale)';
  exception when others then
    if sqlerrm <> 'LOCATION_REQUIRED' then raise; end if;
  end;
  perform public.rider_update_location(17.4600, 78.3900);
  begin
    perform public.rider_arrived(v_o);
    raise exception 'expected TOO_FAR';
  exception when others then
    if sqlerrm not like 'TOO_FAR:1%' then raise; end if;
  end;
  if exists (select 1 from public.order_door where order_id = v_o and arrived_at is not null) then raise exception 'arrival recorded while far'; end if;
  perform public.rider_update_location(17.4505, 78.3900);
  v := public.rider_arrived(v_o);
  if v->>'arrived_at' is null or (v->>'arrived_m')::int not between 40 and 70 or (v->>'can_give_up')::boolean then
    raise exception 'arrival wrong: %', v;
  end if;

  -- Not answering: refused before the wait, and with too few calls.
  for i in 1..6 loop perform public.rider_log_call(v_o); end loop;
  begin
    perform public.rider_ask_failed_delivery(v_o, null, null);
    raise exception 'expected WAIT_NOT_OVER';
  exception when others then
    if sqlerrm <> 'WAIT_NOT_OVER' then raise; end if;
  end;
  update public.order_door set arrived_at = now() - interval '16 minutes' where order_id = v_o;
  if (public.rider_door_state(v_o)->>'can_give_up')::boolean then raise exception '6 calls should not unlock'; end if;
  begin
    perform public.rider_ask_failed_delivery(v_o, null, null);
    raise exception 'expected WAIT_NOT_OVER (6 calls)';
  exception when others then
    if sqlerrm <> 'WAIT_NOT_OVER' then raise; end if;
  end;
  update public.order_door set arrived_at = now() - interval '14 minutes' where order_id = v_o;
  perform public.rider_log_call(v_o);
  if (public.rider_door_state(v_o)->>'can_give_up')::boolean then raise exception '14 minutes should not unlock'; end if;
  update public.order_door set arrived_at = now() - interval '16 minutes' where order_id = v_o;
  v := public.rider_door_state(v_o);
  if not (v->>'can_give_up')::boolean or (v->>'calls')::int <> 7 then raise exception 'wait and calls should unlock: %', v; end if;
  -- Walked away from the door: refused.
  perform public.rider_update_location(17.4600, 78.3900);
  begin
    perform public.rider_ask_failed_delivery(v_o, null, null);
    raise exception 'expected TOO_FAR';
  exception when others then
    if sqlerrm not like 'TOO_FAR:%' then raise; end if;
  end;
  perform public.rider_update_location(17.4505, 78.3900);
  v := public.rider_ask_failed_delivery(v_o, null, 'Gate locked');
  v_t := (v->>'ticket_id')::uuid;
  if (select gave_up_kind || '/' || calls_made || '/' || calls_needed || '/' || wait_min from public.order_door where order_id = v_o) <> 'not_answering/7/7/15'
     or (select count(*) from public.support_messages where ticket_id = v_t and internal and body like '%arrived%7 calls since arriving%gave up at%Gate locked%') <> 1 then
    raise exception 'proof not kept: %', (select to_jsonb(d) from public.order_door d where d.order_id = v_o);
  end if;
  if (select status from public.orders where id = v_o) <> 'out_for_delivery' then raise exception 'giving up changed the order'; end if;

  -- Support files, an admin approves. The penalty: delivery + handling + the trip + packing + 2% of the UPI payment.
  v_pay := (select pay from public.rider_tab_lines where order_id = v_o and rider_id = v_rider and status <> 'void');
  if v_pay is null or v_pay <= 0 then raise exception 'no rider tab line for the trip'; end if;
  v_fee := round(v_total * 2 / 100.0);
  select delivery_fee + handling_fee + v_pay + 1500 + v_fee into v_expect from public.orders where id = v_o;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v := public.support_request_failed_delivery(v_t, 'customer_not_responding', 'back_in_stock', 'Rider waited 16 minutes, 7 calls');
  v_ap := (v->>'approval_id')::uuid;
  if v->>'status' <> 'approval_required' or ((select details from public.support_approvals where id = v_ap)->'penalty'->>'total')::bigint <> v_expect then
    raise exception 'request wrong: % (expected penalty %)', (select details from public.support_approvals where id = v_ap), v_expect;
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.support_decide_approval(v_ap, true);
  if (select status from public.orders where id = v_o) <> 'cancelled' then raise exception 'not cancelled'; end if;
  if (select penalty || '/' || penalty_from_refund || '/' || refund_online from public.failed_deliveries where order_id = v_o)
     <> v_expect || '/' || least(v_expect, v_total) || '/' || (v_total - least(v_expect, v_total)) then
    raise exception 'failed delivery money wrong: %', (select to_jsonb(f) from public.failed_deliveries f where f.order_id = v_o);
  end if;
  -- The refund queued is the payment minus the penalty.
  if coalesce((select sum(f.amount) from public.refunds f join public.payments p on p.id = f.payment_id where p.order_id = v_o), 0)
     <> v_total - least(v_expect, v_total) then
    raise exception 'refund not reduced by the penalty';
  end if;
  if (select status || '/' || owed || '/' || from_refund || '/' || coalesce(paid_via, '-') from public.customer_dues where order_id = v_o)
     <> (case when v_expect <= v_total then 'paid/0/' || v_expect || '/refund' else 'open/' || (v_expect - v_total) || '/' || v_total || '/-' end) then
    raise exception 'dues wrong: %', (select to_jsonb(d) from public.customer_dues d where d.order_id = v_o);
  end if;
  if (select count(*) from public.stock_movements where reference = (select order_number from public.orders where id = v_o) and kind = 'failed_return') > 0
     and (select goods from public.failed_deliveries where order_id = v_o) <> 'back_in_stock' then
    raise exception 'goods not back';
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- A cash order refused at the door: the whole penalty is owed, and cash on delivery goes off.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.customer_dues where user_id = v_user and order_id <> v_o;
  update public.customer_dues set status = 'paid', paid_via = 'refund', settled_at = coalesce(settled_at, now()) where order_id = v_o;
  v_o2 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider where id = v_o2;
  perform public.advance_order(v_o2, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  begin
    perform public.rider_customer_refused(v_o2, null);
    raise exception 'expected NOT_ARRIVED';
  exception when others then
    if sqlerrm <> 'NOT_ARRIVED' then raise; end if;
  end;
  perform public.rider_arrived(v_o2);
  -- Refused needs no wait: the customer is there.
  v := public.rider_customer_refused(v_o2, 'Says they did not order it');
  v_t := (v->>'ticket_id')::uuid;
  if (select gave_up_kind from public.order_door where order_id = v_o2) <> 'refused'
     or (select count(*) from public.support_messages where ticket_id = v_t and not internal and body like '%refused at the door%') <> 1 then
    raise exception 'refusal not recorded';
  end if;
  v_pay := (select pay from public.rider_tab_lines where order_id = v_o2 and rider_id = v_rider and status <> 'void');
  select delivery_fee + handling_fee + v_pay + 1500 into v_expect from public.orders where id = v_o2;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.support_request_failed_delivery(v_t, 'refused', 'back_in_stock', null);
  if v->>'status' <> 'done' or (v->>'penalty')::bigint <> v_expect or (v->>'owed')::bigint <> v_expect then
    raise exception 'refused penalty wrong: % (expected %)', v, v_expect;
  end if;
  v_dues := (v->>'dues_id')::uuid;
  if (select reason || '/' || status || '/' || gateway from (select reason, status, (breakdown->>'gateway_fee') as gateway from public.customer_dues where id = v_dues) x)
     <> 'refused/open/0' then
    raise exception 'cash dues wrong: %', (select to_jsonb(d) from public.customer_dues d where d.id = v_dues);
  end if;

  -- Cash on delivery is off for this customer (every way of ordering), online still works.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v := public.my_dues();
  if not (v->>'cod_blocked')::boolean or (v->>'open_total')::bigint <> v_expect then raise exception 'my dues wrong: %', v; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.place_order(v_user, v_store, v_addr, v_items, 'cod');
    raise exception 'expected COD_BLOCKED_DUES';
  exception when others then
    if sqlerrm <> 'COD_BLOCKED_DUES' then raise; end if;
  end;
  v_o3 := (public.place_order(v_user, v_store, v_addr, v_items, 'upi')->>'order_id')::uuid;
  begin
    update public.orders set payment_method = 'cod' where id = v_o3;
    raise exception 'expected COD_BLOCKED_DUES on a switch to cash';
  exception when others then
    if sqlerrm <> 'COD_BLOCKED_DUES' then raise; end if;
  end;
  -- Older than the years in the rule: it no longer counts.
  update public.customer_dues set created_at = now() - interval '6 years' where id = v_dues;
  if core.cod_blocked(v_user) then raise exception 'dues older than 5 years still block'; end if;
  update public.customer_dues set created_at = now() where id = v_dues;

  -- Paid from the wallet: cash on delivery comes back.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  update public.profiles set wallet_balance = v_expect - 1 where id = v_user;
  begin
    perform public.pay_dues_from_wallet(v_dues);
    raise exception 'expected INSUFFICIENT_WALLET';
  exception when others then
    if sqlerrm <> 'INSUFFICIENT_WALLET' then raise; end if;
  end;
  update public.profiles set wallet_balance = v_expect + 500 where id = v_user;
  v := public.pay_dues_from_wallet(v_dues);
  if (v->>'cod_blocked')::boolean or (select wallet_balance from public.profiles where id = v_user) <> 500
     or (select status || '/' || paid_via from public.customer_dues where id = v_dues) <> 'paid/wallet' then
    raise exception 'wallet payment wrong: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.place_order(v_user, v_store, v_addr, v_items, 'cod');

  -- Open again: paid online (pay-dues and the webhook, recorded once).
  update public.customer_dues set status = 'open', paid_via = null, settled_at = null, settled_by = null where id = v_dues;
  v := public.dues_checkout(v_dues, v_user);
  if (v->>'owed')::bigint <> v_expect or v->>'status' <> 'open' then raise exception 'checkout wrong: %', v; end if;
  begin
    perform public.dues_checkout(v_dues, v_admin);
    raise exception 'expected NOT_FOUND';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  perform public.attach_dues_payment(v_dues, 'DUES-test-1', v_expect);
  if public.confirm_dues_payment('DUES-test-1', 'cf_pay_1', v_expect, '{}') <> 'paid' then raise exception 'online dues not paid'; end if;
  if public.confirm_dues_payment('DUES-test-1', 'cf_pay_1', v_expect, '{}') <> 'paid' then raise exception 'second confirmation differs'; end if;
  if (select count(*) from public.customer_dues_payments where dues_id = v_dues and status = 'captured') <> 1 or core.cod_blocked(v_user) then
    raise exception 'online payment record wrong';
  end if;

  -- Open again: an admin waives it (logged under the admin); others cannot.
  update public.customer_dues set status = 'open', paid_via = null, settled_at = null, settled_by = null where id = v_dues;
  if not core.cod_blocked(v_user) then raise exception 'open dues should block'; end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  if jsonb_array_length(public.admin_dues('open')) < 1 then raise exception 'support should list open dues'; end if;
  begin
    perform public.admin_settle_dues(v_dues, 'waive', 'Goodwill');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_settle_dues(v_dues, 'waive', ' ');
    raise exception 'expected REASON_REQUIRED';
  exception when others then
    if sqlerrm <> 'REASON_REQUIRED' then raise; end if;
  end;
  perform public.admin_settle_dues(v_dues, 'waive', 'Customer was in hospital');
  if (select status || '/' || settled_by::text || '/' || settle_note from public.customer_dues where id = v_dues) <> 'waived/' || v_admin::text || '/Customer was in hospital'
     or core.cod_blocked(v_user) then
    raise exception 'waiver wrong';
  end if;

  -- No record at the door: support may still file it, but no penalty.
  perform set_config('request.jwt.claim.sub', '', true);
  v_o3 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o3, 'out_for_delivery', v_admin, null);
  if (core.door_penalty(v_o3, 'customer_not_responding')->>'applies')::boolean or (core.door_penalty(v_o3, 'refused')->>'applies')::boolean
     or (core.door_penalty(v_o3, 'problem_on_the_way')->>'applies')::boolean then
    raise exception 'a penalty without the rider''s record';
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- Delivery code, wrong codes, the lock, the admin override; delivered away from the pin.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_door_rules('{"code_cash_above": 0}');   -- every cash order needs the code from here
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider where id = v_o;
  perform public.advance_order(v_o, 'out_for_delivery', v_admin, null);
  v_code := (select code from public.order_delivery_codes where order_id = v_o);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_update_location(17.4505, 78.3900);
  if not (public.rider_door_state(v_o)->>'code_required')::boolean then raise exception 'code should be required'; end if;
  begin
    perform public.rider_deliver(v_o, 'cash', null, null, null);
    raise exception 'expected CODE_REQUIRED';
  exception when others then
    if sqlerrm <> 'CODE_REQUIRED' then raise; end if;
  end;
  begin
    perform public.rider_advance_order(v_o, 'delivered', null);
    raise exception 'expected COLLECTION_REQUIRED';
  exception when others then
    if sqlerrm <> 'COLLECTION_REQUIRED' then raise; end if;
  end;
  v := public.rider_deliver(v_o, 'cash', null, case when v_code = '0000' then '0001' else '0000' end, null);
  if (v->>'delivered')::boolean or v->>'error' <> 'WRONG_CODE' or (v->>'tries_left')::int <> 4 then raise exception 'wrong code not refused: %', v; end if;
  if (select status from public.orders where id = v_o) <> 'out_for_delivery' or (select count(*) from public.order_door_events where order_id = v_o and kind = 'wrong_code') <> 1 then
    raise exception 'wrong code changed the order or was not logged';
  end if;
  for i in 1..4 loop
    v := public.rider_deliver(v_o, 'cash', null, case when v_code = '0000' then '0001' else '0000' end, null);
  end loop;
  if v->>'error' <> 'CODE_LOCKED' then raise exception 'code should lock after 5: %', v; end if;
  begin
    perform public.rider_deliver(v_o, 'cash', null, v_code, null);
    raise exception 'expected CODE_LOCKED';
  exception when others then
    if sqlerrm <> 'CODE_LOCKED' then raise; end if;
  end;
  -- Only an admin overrides, with a reason, logged under them.
  begin
    perform public.admin_door_code_override(v_o, 'Customer lost the code');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_door_code_override(v_o, 'Customer lost the code, checked ID on a call');
  if (select code_override_by from public.order_door where order_id = v_o) <> v_admin
     or (select actor_id from public.order_door_events where order_id = v_o and kind = 'code_override') <> v_admin then
    raise exception 'override not logged under the admin';
  end if;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.rider_deliver(v_o, 'cash', null, null, null);
  if not (v->>'delivered')::boolean or (v->>'away')::boolean or (select status from public.orders where id = v_o) <> 'delivered' then
    raise exception 'delivery after override failed: %', v;
  end if;

  -- The right code delivers.
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider where id = v_o;
  perform public.advance_order(v_o, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.rider_deliver(v_o, 'upi', null, (select code from public.order_delivery_codes where order_id = v_o), null);
  if not (v->>'delivered')::boolean or (select delivered_m from public.order_door where order_id = v_o) not between 40 and 70 then
    raise exception 'delivery with the code failed: %', v;
  end if;

  -- Away from the pin: a reason and the code (even where the order needs none), then flagged.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_door_rules('{"code_cash_above": 100000}');
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider where id = v_o;
  perform public.advance_order(v_o, 'out_for_delivery', v_admin, null);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_update_location(17.4600, 78.3900);
  if (public.rider_door_state(v_o)->>'code_required')::boolean then raise exception 'a small cash order needs no code at the door'; end if;
  begin
    perform public.rider_deliver(v_o, 'cash', null, null, null);
    raise exception 'expected AWAY_REASON_REQUIRED';
  exception when others then
    if sqlerrm not like 'AWAY_REASON_REQUIRED:1%' then raise; end if;
  end;
  begin
    perform public.rider_deliver(v_o, 'cash', null, null, 'Customer met me at the main gate');
    raise exception 'expected CODE_REQUIRED away';
  exception when others then
    if sqlerrm <> 'CODE_REQUIRED' then raise; end if;
  end;
  v := public.rider_deliver(v_o, 'cash', null, (select code from public.order_delivery_codes where order_id = v_o), 'Customer met me at the main gate');
  if not (v->>'delivered')::boolean or not (v->>'away')::boolean
     or (select flagged_at is not null and away_reason = 'Customer met me at the main gate' from public.order_door where order_id = v_o) is not true then
    raise exception 'away delivery not flagged: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  if not exists (select 1 from jsonb_array_elements(public.admin_door_flags()) f where (f->>'order_id')::uuid = v_o) then raise exception 'flag not listed'; end if;
  v := public.admin_order_door(v_o);
  if jsonb_array_length(v->'events') < 1 or v->'record'->>'away_reason' is null then raise exception 'order record wrong: %', v; end if;
  perform public.admin_clear_door_flag(v_o, 'Called the customer: got it');
  if exists (select 1 from jsonb_array_elements(public.admin_door_flags()) f where (f->>'order_id')::uuid = v_o) then raise exception 'cleared flag still open'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- Rider help: numbers and the emergency alert.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  update public.stores set contact_phone = '919000000001' where id = v_store;
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'upi')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider, status = 'picked_up' where id = v_o;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.rider_help(v_o);
  if v->>'store_phone' <> '919000000001' or v->>'support_phone' <> '919876543210' or v->>'emergency_phone' <> '112' then raise exception 'help numbers wrong: %', v; end if;
  v := public.rider_sos(null, 17.4401, 78.4001);
  if (select order_id from public.rider_sos_alerts where id = (v->>'id')::uuid) <> v_o or v->>'emergency_phone' <> '112'
     or (select lat from public.rider_locations where rider_id = v_rider) <> 17.4401 then
    raise exception 'SOS not recorded with the current order and location';
  end if;
  if (public.rider_sos(v_o, 17.4402, 78.4002)->>'id') <> v->>'id' then raise exception 'a second press should update the open alert'; end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.admin_sos_alerts();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from jsonb_array_elements(public.admin_sos_alerts()) a where a->>'id' = v->>'id' and (a->>'live_lat')::float8 = 17.4402) then
    raise exception 'SOS not listed for admins';
  end if;
  perform public.admin_handle_sos((v->>'id')::uuid, 'Called the rider: tyre puncture, safe');
  if exists (select 1 from jsonb_array_elements(public.admin_sos_alerts()) a where a->>'id' = v->>'id') then raise exception 'handled alert still open'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rider_sos(null, null, null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- The AI role reaches none of it.
  if has_function_privilege('ai_service', 'public.rider_deliver(uuid, text, text, text, text)', 'execute')
     or has_function_privilege('ai_service', 'public.admin_settle_dues(uuid, text, text)', 'execute')
     or has_function_privilege('ai_service', 'public.rider_sos(uuid, double precision, double precision)', 'execute') then
    raise exception 'the AI role can call door functions';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
