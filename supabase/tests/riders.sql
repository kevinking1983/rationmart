-- Runs after smoke.sql. The delivery app for RATION's riders (0085): "today" from midnight India
-- time; no going offline while holding orders; riders read an order only while it is theirs and
-- open; the pool by where the rider is (distance a setting) and taking an order only online and
-- near the store; the accept timer on orders given automatically; door steps on a faked position
-- flagged and their penalty held for an admin's check; reporting a problem after pickup; customers'
-- ratings (riders see their average only) and the full history; the re-trip for a heavy load.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_product uuid;
  v_light uuid;
  v_items jsonb;
  v_o uuid;
  v_o2 uuid;
  v_o3 uuid;
  v jsonb;
  v_n integer;
  v_before integer;
  v_pay bigint;
  v_total bigint;
begin
  if v_admin is null or v_staff is null or v_a is null or v_c is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  update public.addresses set lat = 17.4500, lng = 78.3900 where id = v_addr;
  update public.stores set lat = 17.4300, lng = 78.4100 where id = v_store;
  delete from public.rider_locations where rider_id in (v_a, v_b, v_c);
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and p.price > 0 and i.quantity - i.reserved > 20 order by p.name limit 1);
  v_light := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
               where p.orderable and p.is_active and p.price > 0 and i.quantity - i.reserved > 20 and p.id <> v_product order by p.name limit 1);
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1));

  -- ---------------------------------------------------------------------------------------------
  -- Settings: defaults; admins change them, nobody else.
  -- ---------------------------------------------------------------------------------------------
  v := public.admin_rider_rules();
  if (v->>'pool_radius_m')::int <> 2000 or (v->>'offer_accept_s')::int <> 60 or (v->>'retrip_margin_pct')::int <> 20 or (v->>'rating_days')::int <> 7 then
    raise exception 'rider rules defaults wrong: %', v;
  end if;
  begin
    perform public.admin_set_rider_rules('{"pool_radius_m": 50}');
    raise exception 'expected BAD_RULES';
  exception when others then if sqlerrm <> 'BAD_RULES' then raise; end if; end;
  v := public.admin_set_rider_rules('{"offer_accept_s": 90}');
  if (v->>'offer_accept_s')::int <> 90 or (v->>'pool_radius_m')::int <> 2000 then raise exception 'rules not saved: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  begin
    perform public.admin_set_rider_rules('{"pool_radius_m": 3000}');
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_rider_rules('{"offer_accept_s": 60}');

  -- ---------------------------------------------------------------------------------------------
  -- The pool by where the rider is (2 km), and taking an order only online and near the store.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  v_o := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.stores set auto_assign_riders = false where id = v_store;
  perform public.advance_order(v_o, 'ready', v_admin, null);
  if (select rider_id from public.orders where id = v_o) is not null then raise exception 'assigned with auto-assign off'; end if;

  perform set_config('request.jwt.claim.sub', v_c::text, true);
  -- About 3.3 km from the store: not in the pool, counted as farther away; cannot take it.
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_c, 17.4600, 78.4100, true);
  v := public.rider_pool();
  if jsonb_array_length(v->'orders') <> 0 or (v->>'farther')::int <> 1 or not (v->>'has_position')::boolean or (v->>'radius_m')::int <> 2000 then
    raise exception 'far rider pool wrong: %', v;
  end if;
  begin
    perform public.rider_claim_order(v_o);
    raise exception 'expected TOO_FAR_FROM_STORE';
  exception when others then if sqlerrm <> 'TOO_FAR_FROM_STORE' then raise; end if; end;
  -- The distance is a setting: 5 km takes it in.
  update public.rider_rules set pool_radius_m = 5000 where id;
  if jsonb_array_length(public.rider_pool()->'orders') <> 1 then raise exception 'pool ignores the distance setting'; end if;
  update public.rider_rules set pool_radius_m = 2000 where id;
  -- Near the store: listed, with the store and no customer details.
  update public.rider_locations set lat = 17.4310, lng = 78.4100 where rider_id = v_c;
  v := public.rider_pool();
  if jsonb_array_length(v->'orders') <> 1 or (v->>'farther')::int <> 0 or v->'orders'->0->>'id' <> v_o::text
     or (v->'orders'->0->>'store_m')::int not between 80 and 140 or v->'orders'->0->'store'->>'name' is null
     or (v->'orders'->0) ? 'address_snapshot' or (v->'orders'->0->>'cash_to_collect')::bigint <= 0 then
    raise exception 'near rider pool wrong: %', v;
  end if;
  -- A stale position: nothing near.
  update public.rider_locations set updated_at = now() - interval '11 minutes' where rider_id = v_c;
  v := public.rider_pool();
  if jsonb_array_length(v->'orders') <> 0 or (v->>'has_position')::boolean then raise exception 'stale position pool wrong: %', v; end if;
  begin
    perform public.rider_claim_order(v_o);
    raise exception 'expected LOCATION_REQUIRED';
  exception when others then if sqlerrm <> 'LOCATION_REQUIRED' then raise; end if; end;
  update public.rider_locations set updated_at = now(), is_online = false where rider_id = v_c;
  begin
    perform public.rider_claim_order(v_o);
    raise exception 'expected NOT_ONLINE';
  exception when others then if sqlerrm <> 'NOT_ONLINE' then raise; end if; end;
  update public.rider_locations set is_online = true where rider_id = v_c;
  -- The pool is no longer read from the table.
  execute 'set local role authenticated';
  if exists (select 1 from public.orders where id = v_o) or exists (select 1 from public.order_items where order_id = v_o) then
    raise exception 'pool order readable from the table';
  end if;
  execute 'reset role';
  perform public.rider_claim_order(v_o);
  if (select rider_id from public.orders where id = v_o) <> v_c then raise exception 'claim did not take the order'; end if;
  -- Taken from the pool: no offer to accept.
  if exists (select 1 from public.rider_offers where order_id = v_o) then raise exception 'a claimed order made an offer'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- Holding orders: no going offline. A 2-day order for a later slot does not count until picked up.
  -- ---------------------------------------------------------------------------------------------
  begin
    perform public.rider_set_online(false);
    raise exception 'expected HOLDING_ORDERS';
  exception when others then if sqlerrm <> 'HOLDING_ORDERS' then raise; end if; end;
  if (public.rider_summary()->>'holding')::int <> 1 then raise exception 'holding count wrong: %', public.rider_summary(); end if;
  if core.rider_holding(v_c) <> 1 then raise exception 'holding wrong'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- Riders read their order only while it is open: no address history after delivery.
  -- ---------------------------------------------------------------------------------------------
  execute 'set local role authenticated';
  if not exists (select 1 from public.orders where id = v_o) or not exists (select 1 from public.order_items where order_id = v_o) then
    raise exception 'rider cannot read their open order';
  end if;
  execute 'reset role';
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  execute 'set local role authenticated';
  if exists (select 1 from public.orders where id = v_o) or exists (select 1 from public.order_items where order_id = v_o) then
    raise exception 'rider still reads a delivered order';
  end if;
  execute 'reset role';
  perform public.rider_set_online(false);
  if (select is_online from public.rider_locations where rider_id = v_c) then raise exception 'could not go offline after delivering'; end if;
  -- The customer still reads it.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.orders where id = v_o) then raise exception 'customer lost their order'; end if;
  execute 'reset role';

  -- ---------------------------------------------------------------------------------------------
  -- "Today" from midnight India time.
  -- ---------------------------------------------------------------------------------------------
  if core.ist_day_start() <> ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata'
     or to_char(core.ist_day_start() at time zone 'Asia/Kolkata', 'HH24:MI:SS') <> '00:00:00' or core.ist_day_start() > now() then
    raise exception 'India day start wrong: %', core.ist_day_start();
  end if;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  v_before := (public.rider_summary()->>'delivered_today')::int;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  v_o3 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_c, status = 'delivered', delivered_at = core.ist_day_start() + interval '1 minute' where id = v_o2;
  update public.orders set rider_id = v_c, status = 'delivered', delivered_at = core.ist_day_start() - interval '1 minute' where id = v_o3;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  if (public.rider_summary()->>'delivered_today')::int <> v_before + 1 then
    raise exception 'delivered today does not start at midnight India time: % then %', v_before, public.rider_summary();
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.report_staff_dashboard_core(v_store, null, array[v_o2, v_o3])->>'delivered_today')::int <> 1 then
    raise exception 'dashboard today wrong: %', public.report_staff_dashboard_core(v_store, null, array[v_o2, v_o3]);
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- Ratings: the customer rates a delivered order; riders see their average only.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if not (public.delivery_rating(v_o)->>'can_rate')::boolean then raise exception 'cannot rate a delivered order'; end if;
  begin
    perform public.rate_delivery(v_o, 4, array['polite', 'rude']);
    raise exception 'expected BAD_REQUEST';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if; end;
  begin
    perform public.rate_delivery(v_o, 6, '{}');
    raise exception 'expected BAD_REQUEST (stars)';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if; end;
  v := public.rate_delivery(v_o, 3, array['on_time']);
  v := public.rate_delivery(v_o, 4, array['polite', 'on_time', 'polite']);
  if (v->'rating'->>'stars')::int <> 4 or v->'rating'->'tags' <> '["on_time", "polite"]'::jsonb then raise exception 'rating not saved: %', v; end if;
  if (select count(*) from public.delivery_ratings where order_id = v_o) <> 1 or (select rider_id from public.delivery_ratings where order_id = v_o) <> v_c then
    raise exception 'one rating per order, for its rider';
  end if;
  -- After the rating days: closed. Not delivered: no rating. Someone else's order: not found.
  update public.orders set delivered_at = now() - interval '8 days' where id = v_o3;
  begin
    perform public.rate_delivery(v_o3, 5, '{}');
    raise exception 'expected RATING_CLOSED';
  exception when others then if sqlerrm <> 'RATING_CLOSED' then raise; end if; end;
  update public.orders set delivered_at = core.ist_day_start() - interval '1 minute' where id = v_o3;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o3 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.rate_delivery(v_o3, 5, '{}');
    raise exception 'expected NOT_DELIVERED';
  exception when others then if sqlerrm <> 'NOT_DELIVERED' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.rate_delivery(v_o, 1, '{}');
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  v := public.rider_summary();
  if (v->>'rating_count')::int <> (select count(*) from public.delivery_ratings where rider_id = v_c)
     or (v->>'rating_avg')::numeric <> (select round(avg(stars), 2) from public.delivery_ratings where rider_id = v_c) then
    raise exception 'rider average wrong: %', v;
  end if;
  execute 'set local role authenticated';
  if exists (select 1 from public.delivery_ratings) then raise exception 'a rider read single ratings'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_rider_ratings(null, null);
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'rider_id' = v_c::text and (x->>'polite')::int >= 1) then
    raise exception 'admin ratings wrong: %', v;
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- The full history: rows, days and weeks; stars for admins only, no customer details.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  v := public.rider_history(core.ist_today() - 1, core.ist_today());
  if not exists (select 1 from jsonb_array_elements(v->'rows') r where r->>'order_id' = v_o::text and r->>'outcome' = 'delivered')
     or exists (select 1 from jsonb_array_elements(v->'rows') r where r ? 'rating' or r ? 'address_snapshot' or r ? 'area')
     or (v->'totals'->>'deliveries')::int <> jsonb_array_length(v->'rows')
     or (select sum((d->>'deliveries')::int) from jsonb_array_elements(v->'days') d) <> (v->'totals'->>'deliveries')::int
     or (select sum((w->>'deliveries')::int) from jsonb_array_elements(v->'weeks') w) <> (v->'totals'->>'deliveries')::int
     or v ? 'rating' and v->'rating' <> 'null'::jsonb then
    raise exception 'rider history wrong: %', v;
  end if;
  begin
    perform public.rider_history(core.ist_today() - 200, core.ist_today());
    raise exception 'expected BAD_PERIOD';
  exception when others then if sqlerrm <> 'BAD_PERIOD' then raise; end if; end;
  begin
    perform public.admin_rider_history(v_c, null, null);
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_rider_history(v_c, core.ist_today() - 1, core.ist_today());
  if not exists (select 1 from jsonb_array_elements(v->'rows') r where r->>'order_id' = v_o::text and (r->'rating'->>'stars')::int = 4) then
    raise exception 'admin history has no stars: %', v;
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- The accept timer: an order given automatically waits for the rider; not accepted in time, it
  -- goes to the next rider (as a decline).
  -- ---------------------------------------------------------------------------------------------
  update public.stores set auto_assign_riders = true where id = v_store;
  update public.delivery_rules set group_on = false where id;
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_a, 17.4301, 78.4100, true), (v_b, 17.4320, 78.4100, true);
  update public.rider_locations set is_online = false where rider_id = v_c;
  perform set_config('request.jwt.claim.sub', '', true);
  v_o2 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o2) <> v_a then raise exception 'not given to the nearest rider'; end if;
  if (select status from public.rider_offers where order_id = v_o2 and rider_id = v_a) <> 'offered'
     or (select expires_at - offered_at from public.rider_offers where order_id = v_o2 and rider_id = v_a) <> interval '60 seconds' then
    raise exception 'no offer with the timer';
  end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v := public.rider_my_offers();
  if jsonb_array_length(v) <> 1 or v->0->>'order_id' <> v_o2::text or (v->0->>'seconds_left')::int not between 1 and 60 then
    raise exception 'my offers wrong: %', v;
  end if;
  -- Still in time: the job leaves it.
  if public.run_rider_offer_jobs() <> 0 then raise exception 'an offer in time was released'; end if;
  update public.rider_offers set expires_at = now() - interval '1 second' where order_id = v_o2 and status = 'offered';
  v_n := public.run_rider_offer_jobs();
  if v_n <> 1 or (select rider_id from public.orders where id = v_o2) <> v_b
     or (select status from public.rider_offers where order_id = v_o2 and rider_id = v_a) <> 'missed'
     or not exists (select 1 from public.order_rider_declines where order_id = v_o2 and rider_id = v_a)
     or (select status from public.rider_offers where order_id = v_o2 and rider_id = v_b) <> 'offered' then
    raise exception 'missed offer not passed on (%): %', v_n, (select jsonb_agg(to_jsonb(f)) from public.rider_offers f where f.order_id = v_o2);
  end if;
  if jsonb_array_length(public.rider_my_offers()) <> 0 then raise exception 'missed offer still shown'; end if;
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform public.rider_accept_order(v_o2);
  if (select status from public.rider_offers where order_id = v_o2 and rider_id = v_b) <> 'accepted' then raise exception 'accept not recorded'; end if;
  update public.rider_offers set expires_at = now() - interval '1 second' where order_id = v_o2;
  if public.run_rider_offer_jobs() <> 0 or (select rider_id from public.orders where id = v_o2) <> v_b then raise exception 'an accepted order was taken away'; end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  begin
    perform public.rider_accept_order(v_o2);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  if has_function_privilege('authenticated', 'public.run_rider_offer_jobs()', 'execute') then raise exception 'the offer job is callable'; end if;
  -- An admin choosing the rider closes an open offer (another rider: cancelled).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set rider_id = null where id = v_o2;
  perform public.auto_assign_rider(v_o2);
  if (select count(*) from public.rider_offers where order_id = v_o2 and status = 'offered') <> 1 then raise exception 'no new offer after reassigning'; end if;
  update public.orders set rider_id = v_b where id = v_o2;
  if exists (select 1 from public.rider_offers where order_id = v_o2 and status = 'offered') then raise exception 'an admin''s choice left the offer open'; end if;

  -- ---------------------------------------------------------------------------------------------
  -- Report a problem after pickup (no AI): the urgent ticket for support.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  begin
    perform public.rider_report_problem(v_o2, 'vehicle', null);
    raise exception 'expected NOT_OUT_FOR_DELIVERY';
  exception when others then if sqlerrm <> 'NOT_OUT_FOR_DELIVERY' then raise; end if; end;
  update public.orders set status = 'picked_up' where id = v_o2;
  begin
    perform public.rider_report_problem(v_o2, 'flat', null);
    raise exception 'expected BAD_REQUEST';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if; end;
  begin
    perform public.rider_report_problem(v_o2, 'other', ' ');
    raise exception 'expected REASON_REQUIRED';
  exception when others then if sqlerrm <> 'REASON_REQUIRED' then raise; end if; end;
  v := public.rider_report_problem(v_o2, 'vehicle', 'Chain broke near the flyover');
  if v->>'ticket_number' is null
     or (select category || '/' || priority from public.support_tickets where id = (v->>'ticket_id')::uuid) <> 'delivery_not_reached/urgent'
     or not exists (select 1 from public.support_messages where ticket_id = (v->>'ticket_id')::uuid and internal and body like '%vehicle broke down%Chain broke%')
     or not exists (select 1 from public.order_door_events where order_id = v_o2 and kind = 'problem') then
    raise exception 'problem not reported: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  begin
    perform public.rider_report_problem(v_o2, 'vehicle', null);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;

  -- ---------------------------------------------------------------------------------------------
  -- Fake GPS at the door: the step is marked and flagged; its penalty waits for an admin's check.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'out_for_delivery' where id = v_o2;
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform public.rider_update_location(17.4505, 78.3900, null, true);
  if not (select mocked from public.rider_locations where rider_id = v_b) or (select mocked_at from public.rider_locations where rider_id = v_b) is null then
    raise exception 'mock flag not stored';
  end if;
  perform public.rider_arrived(v_o2);
  if not (select mocked from public.order_door_events where order_id = v_o2 and kind = 'arrived')
     or (select mock_at from public.order_door where order_id = v_o2) is null then
    raise exception 'arrival on a faked position not flagged';
  end if;
  -- A real fix clears the flag on the position (the order stays flagged); calls are never marked.
  perform public.rider_update_location(17.4505, 78.3900, null, false);
  perform public.rider_log_call(v_o2);
  if (select mocked from public.rider_locations where rider_id = v_b) or (select mocked from public.order_door_events where order_id = v_o2 and kind = 'call')
     or (select mock_at from public.order_door where order_id = v_o2) is null then
    raise exception 'mock flag handling wrong';
  end if;
  -- The rider gave up (record set by hand here; at-the-door.sql tests the wait): penalty held.
  update public.order_door set gave_up_at = now(), gave_up_kind = 'not_answering' where order_id = v_o2;
  v := core.door_penalty(v_o2, 'customer_not_responding');
  if (v->>'applies')::boolean or v->>'why' <> 'mock_location' or (v->>'held_total')::bigint <= 0 then raise exception 'penalty not held: %', v; end if;
  v_total := (v->>'held_total')::bigint;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_door_mock_flags(true, 100);
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'order_id' = v_o2::text and x->'steps' ? 'arrived' and not (x->>'checked')::boolean) then
    raise exception 'mock flag not listed: %', v;
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_order_door(v_o2)->'events') e where e->>'kind' = 'arrived' and (e->>'mocked')::boolean) then
    raise exception 'door record does not show the faked step';
  end if;
  -- The failed delivery approved meanwhile, without the held penalty.
  insert into public.failed_deliveries (order_id, store_id, rider_id, reason, goods, order_total, penalty)
  values (v_o2, v_store, v_b, 'customer_not_responding', 'back_in_stock', (select total from public.orders where id = v_o2), 0);
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  begin
    perform public.admin_check_door_mock(v_o2, true, 'Rider was there');
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_check_door_mock(v_o2, true, ' ');
    raise exception 'expected REASON_REQUIRED';
  exception when others then if sqlerrm <> 'REASON_REQUIRED' then raise; end if; end;
  -- Genuine: the penalty applies, owed now as dues.
  perform public.admin_check_door_mock(v_o2, true, 'Called the customer: the rider was at the gate');
  if not (core.door_penalty(v_o2, 'customer_not_responding')->>'applies')::boolean
     or (select owed || '/' || status from public.customer_dues where order_id = v_o2) <> v_total || '/open'
     or (select penalty from public.failed_deliveries where order_id = v_o2) <> v_total
     or not exists (select 1 from public.order_door_events where order_id = v_o2 and kind = 'mock_checked' and actor_id = v_admin) then
    raise exception 'genuine check did not apply the penalty: %', (select to_jsonb(d) from public.customer_dues d where d.order_id = v_o2);
  end if;
  begin
    perform public.admin_check_door_mock(v_o2, false, 'again');
    raise exception 'expected ALREADY_CHECKED';
  exception when others then if sqlerrm <> 'ALREADY_CHECKED' then raise; end if; end;
  -- Not genuine: no penalty.
  update public.order_door set mock_checked_at = null, mock_genuine = null where order_id = v_o2;
  delete from public.customer_dues where order_id = v_o2;
  update public.failed_deliveries set penalty = 0 where order_id = v_o2;
  perform public.admin_check_door_mock(v_o2, false, 'Customer says nobody came');
  v := core.door_penalty(v_o2, 'customer_not_responding');
  if (v->>'applies')::boolean or v->>'why' <> 'mock_not_genuine' or exists (select 1 from public.customer_dues where order_id = v_o2) then
    raise exception 'not genuine still penalises: %', v;
  end if;

  -- ---------------------------------------------------------------------------------------------
  -- Re-trip for a heavy load: only above the vehicle's limit plus the margin; an admin approves and
  -- the rider's tab gets the first trip's pay.
  -- ---------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  v_o3 := (public.place_order(v_user, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_light, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  update public.products set weight_g = 20000 where id = v_product;   -- 20 kg: over a bike's 15 kg + 20% (18 kg)
  update public.products set weight_g = 500 where id = v_light;       -- 2 x 0.5 kg
  update public.orders set rider_id = v_a, status = 'ready' where id in (v_o3, v_o);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.order_retrip_check(v_o3);
  if (v->>'low_kg')::numeric <> 20 or (v->>'limit_kg')::numeric <> 15 or (v->>'threshold_kg')::numeric <> 18 or not (v->>'heavy')::boolean
     or v->>'vehicle_type' <> 'bike' then
    raise exception 'retrip check wrong: %', v;
  end if;
  begin
    perform public.staff_request_retrip(v_o, 'Too heavy');
    raise exception 'expected LOAD_NOT_HEAVY';
  exception when others then if sqlerrm <> 'LOAD_NOT_HEAVY' then raise; end if; end;
  -- The margin is a setting: at 40% (21 kg) 20 kg is not enough.
  update public.rider_rules set retrip_margin_pct = 40 where id;
  begin
    perform public.staff_request_retrip(v_o3, null);
    raise exception 'expected LOAD_NOT_HEAVY (margin)';
  exception when others then if sqlerrm <> 'LOAD_NOT_HEAVY' then raise; end if; end;
  update public.rider_rules set retrip_margin_pct = 20 where id;
  v := public.staff_request_retrip(v_o3, 'Two bags of rice');
  if v->'retrip'->>'status' <> 'pending' then raise exception 'retrip not asked: %', v; end if;
  begin
    perform public.staff_request_retrip(v_o3, null);
    raise exception 'expected REQUEST_PENDING';
  exception when others then if sqlerrm <> 'REQUEST_PENDING' then raise; end if; end;
  begin
    perform public.admin_decide_retrip((v->'retrip'->>'id')::uuid, true, null);
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  begin
    perform public.order_retrip_check(v_o3);
    raise exception 'expected FORBIDDEN (rider)';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from jsonb_array_elements(public.admin_retrips('pending', 100)) x where x->>'order_id' = v_o3::text) then
    raise exception 'retrip not listed';
  end if;
  v_pay := (select pay from public.rider_tab_lines where order_id = v_o3 and rider_id = v_a and status <> 'void');
  if v_pay is null or v_pay <= 0 then raise exception 'no tab line for the first trip'; end if;
  v := public.admin_decide_retrip((v->'retrip'->>'id')::uuid, true, null);
  if v->'retrip'->>'status' <> 'approved' or (v->'retrip'->>'amount')::bigint <> v_pay
     or (select amount from public.rider_tab_entries where rider_id = v_a and kind = 'bonus' and note like 'Re-trip for a heavy load%'
          and created_by = v_admin order by created_at desc limit 1) <> v_pay then
    raise exception 'approved retrip did not pay the first trip again: %', v;
  end if;
  begin
    perform public.admin_decide_retrip((v->'retrip'->>'id')::uuid, false, 'no');
    raise exception 'expected ALREADY_DECIDED';
  exception when others then if sqlerrm <> 'ALREADY_DECIDED' then raise; end if; end;
end;
$$;
rollback;
