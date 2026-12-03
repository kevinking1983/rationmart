-- Runs after the other tests. Orders for family or someone else (0120, forothers build):
-- A. Settings > Order for someone else: only admins change it, logged.
-- B. Addresses: who they are for; someone else's needs a name and a phone; one-time only for someone
--    else; address_is_new by the distance setting from the customer's own saved addresses only.
-- C. Orders take for_whom from the address; a one-time address leaves the address book once the
--    order is saved (the order keeps it).
-- D. Sharing an order: needs a login, only the customer shares, a new link each time (0127), nothing
--    priced or personal in what the receiver sees, stops when turned off and a set time after delivery.
-- E. Asking for a location: the receiver answers (logged in, not the requester, one receiver), the
--    phone only when they share it, the requester reads it back, expiry, an address from it.
-- F. The rider: the person who ordered only for family or someone-else orders, no numbers once
--    delivered, only the rider's own order; the call to the orderer is logged.
-- G. Nothing here runs without a login.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
insert into auth.users (phone) values ('919999900121'), ('919999900122'), ('919999900123');

-- Runs one statement and expects it to fail with the named error.
create function pg_temp.expect_error(p_sql text, p_code text, p_what text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_code or sqlerrm like p_code || ':%' then return; end if;
    raise exception '%: expected %, got %', p_what, p_code, sqlerrm;
  end;
  raise exception '%: expected %, but it worked', p_what, p_code;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_orderer uuid := (select id from public.profiles where phone = '919999900001');
  v_receiver uuid := (select id from public.profiles where phone = '919999900121');
  v_third uuid := (select id from public.profiles where phone = '919999900122');
  v_fresh uuid := (select id from public.profiles where phone = '919999900123');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_other_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_store uuid;
  v_home public.addresses%rowtype;
  v_product uuid;
  v_items jsonb;
  v_addr uuid;
  v_family uuid;
  v_order uuid;
  v_order_me uuid;
  v_order_family uuid;
  v_token text;
  v_token2 text;
  v_req jsonb;
  v_r jsonb;
  v_n integer;
begin
  if v_admin is null or v_orderer is null or v_receiver is null or v_rider is null then
    raise exception 'test people or the store missing (run after smoke.sql and the seeds)';
  end if;
  select * into v_home from public.addresses where user_id = v_orderer and kind = 'mine' order by created_at limit 1;
  if v_home.id is null then raise exception 'the test customer has no address'; end if;
  update public.profiles set full_name = 'Lakshmi Devi' where id = v_orderer;
  update public.profiles set full_name = 'Ravi Kumar' where id = v_receiver;
  update public.profiles set full_name = 'Suresh Babu' where id = v_rider;
  -- The store that serves the customer now (earlier tests may have added nearer ones), with stock.
  v_store := (select f.id from core.find_serving_location_for('dark_store', v_home.lat, v_home.lng, v_orderer) f);
  if v_store is null then raise exception 'no store serves the test customer'; end if;
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.quantity - i.reserved > 5 order by p.name limit 1);
  if v_product is null then
    v_product := (select p.id from public.products p where p.orderable and p.is_active order by p.name limit 1);
    insert into public.inventory (store_id, product_id, quantity) values (v_store, v_product, 50)
    on conflict (store_id, product_id) do update set quantity = public.inventory.quantity + 50;
  end if;
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1));

  -- -------------------------------------------------------------------------------------------
  -- A. Settings
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  perform pg_temp.expect_error('select public.admin_set_for_others_settings(500, 24, 24)', 'FORBIDDEN', 'a customer changed the settings');
  perform pg_temp.expect_error('select public.admin_for_others_settings()', 'FORBIDDEN', 'a customer read the settings');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r := public.admin_for_others_settings();
  if (v_r->>'new_address_m')::int <> 300 or (v_r->>'share_hours')::int <> 24 or (v_r->>'location_request_hours')::int <> 24 then
    raise exception 'settings should start at 300 m, 24 h, 24 h: %', v_r;
  end if;
  perform pg_temp.expect_error('select public.admin_set_for_others_settings(10, 24, 24)', 'BAD_REQUEST', '10 m accepted');
  delete from public.admin_settings_log where setting = 'for_others';
  perform public.admin_set_for_others_settings(2000, 24, 24);
  perform public.admin_set_for_others_settings(2000, 24, 24);
  if (select count(*) from public.admin_settings_log where setting = 'for_others' and admin_id = v_admin) <> 1 then
    raise exception 'a settings change should be logged once under the admin';
  end if;

  -- -------------------------------------------------------------------------------------------
  -- B. Addresses and address_is_new
  -- -------------------------------------------------------------------------------------------
  begin
    insert into public.addresses (user_id, kind, recipient_name, line1, city, state, pincode, lat, lng)
    values (v_fresh, 'someone_else', 'Ravi', 'Plot 14', 'Hyderabad', 'Telangana', '500084', 17.46, 78.36);
    raise exception 'someone else''s address saved without a phone';
  exception when check_violation then null;
  end;
  begin
    insert into public.addresses (user_id, kind, saved, line1, city, state, pincode, lat, lng)
    values (v_fresh, 'mine', false, 'Flat 1', 'Hyderabad', 'Telangana', '500084', 17.46, 78.36);
    raise exception 'a one-time address of the customer''s own was saved';
  exception when check_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.expect_error('select public.address_is_new(17.46, 78.36)', 'NOT_AUTHENTICATED', 'address_is_new without a login');
  perform set_config('request.jwt.claim.sub', v_fresh::text, true);
  -- No address of their own yet: never asked.
  if public.address_is_new(17.46, 78.36) then raise exception 'a customer with no saved address was asked'; end if;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_fresh, 'Flat 1', 'Hyderabad', 'Telangana', '500084', 17.46, 78.36);
  -- A family address far away does not count as the customer's own.
  insert into public.addresses (user_id, kind, for_name, recipient_name, line1, city, state, pincode, lat, lng)
  values (v_fresh, 'family', 'Amma & Nanna', 'Amma', 'House 9', 'Hyderabad', 'Telangana', '500072', 17.49, 78.40);
  -- 2000 m now: 0.01 degree of latitude (about 1.1 km) is near, 0.03 (about 3.3 km) is new.
  if public.address_is_new(17.47, 78.36) then raise exception 'about 1.1 km away should be near with 2000 m'; end if;
  if not public.address_is_new(17.49, 78.40) then raise exception 'the family address''s point should still be new (it is not the customer''s own)'; end if;
  if not public.address_is_new(17.49, 78.36) then raise exception 'about 3.3 km away should be new'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_for_others_settings(300, 24, 24);
  perform set_config('request.jwt.claim.sub', v_fresh::text, true);
  if not public.address_is_new(17.47, 78.36) then raise exception 'about 1.1 km away should be new with 300 m'; end if;
  if public.address_is_new(17.4615, 78.36) then raise exception 'about 170 m away should be near with 300 m'; end if;
  v_r := public.my_family_addresses();
  if jsonb_array_length(v_r) <> 1 or v_r->0->>'for_name' <> 'Amma & Nanna' then raise exception 'family addresses wrong: %', v_r; end if;
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  if jsonb_array_length(public.my_family_addresses()) <> 0 then raise exception 'another customer''s family addresses were shown'; end if;

  -- -------------------------------------------------------------------------------------------
  -- C. Orders carry who they are for
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_order_me := (public.place_order(v_orderer, v_store, v_home.id, v_items, 'cod')->>'order_id')::uuid;
  if (select for_whom from public.orders where id = v_order_me) <> 'me' then raise exception 'an order to the customer''s own address should be for me'; end if;

  insert into public.addresses (user_id, kind, for_name, recipient_name, recipient_phone, line1, city, state, pincode, lat, lng)
  values (v_orderer, 'family', 'Amma & Nanna', 'Amma', '919800000001', 'House 9', v_home.city, v_home.state, v_home.pincode, v_home.lat + 0.0005, v_home.lng)
  returning id into v_family;
  v_order_family := (public.place_order(v_orderer, v_store, v_family, v_items, 'cod')->>'order_id')::uuid;
  if (select for_whom from public.orders where id = v_order_family) <> 'family'
     or (select address_snapshot->>'for_name' from public.orders where id = v_order_family) <> 'Amma & Nanna' then
    raise exception 'a family order should say family with the name';
  end if;
  if not exists (select 1 from public.addresses where id = v_family) then raise exception 'a saved family address was removed'; end if;

  -- One-time for Ravi ("Save Ravi for next time" off).
  insert into public.addresses (user_id, kind, saved, recipient_name, recipient_phone, line1, landmark, city, state, pincode, lat, lng)
  values (v_orderer, 'someone_else', false, 'Ravi Kumar', '919848012345', 'Plot 14', 'Near Botanical Garden', v_home.city, v_home.state, v_home.pincode,
          v_home.lat + 0.0008, v_home.lng)
  returning id into v_addr;
  v_order := (public.place_order(v_orderer, v_store, v_addr, v_items, 'cod', p_customer_note => 'Ring the bell, ask for Ravi')->>'order_id')::uuid;
  if (select for_whom from public.orders where id = v_order) <> 'someone_else' then raise exception 'the order for Ravi should be for someone else'; end if;
  if exists (select 1 from public.addresses where id = v_addr) then raise exception 'the one-time address should leave the address book'; end if;
  if (select address_snapshot->>'recipient_phone' from public.orders where id = v_order) <> '919848012345' then
    raise exception 'the order should keep the one-time address';
  end if;

  -- -------------------------------------------------------------------------------------------
  -- D. Sharing an order
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_third::text, true);
  perform pg_temp.expect_error(format('select public.create_order_share(%L)', v_order), 'ORDER_NOT_FOUND', 'someone else shared the order');
  perform pg_temp.expect_error(format('select public.my_order_share(%L)', v_order), 'ORDER_NOT_FOUND', 'someone else read the share');
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  if public.my_order_share(v_order) is not null then raise exception 'no share yet'; end if;
  v_token := public.create_order_share(v_order);
  if v_token !~ '^[0-9a-f]{32}$' then raise exception 'share token looks wrong: %', v_token; end if;
  -- Only a hash is kept (0127), so sharing again makes a new link and the first one keeps working.
  if exists (select 1 from public.order_shares where token_hash = v_token) then raise exception 'the share token was stored as it is'; end if;
  v_token2 := public.create_order_share(v_order);
  if v_token2 = v_token or v_token2 !~ '^[0-9a-f]{32}$' then raise exception 'sharing again should make a new link'; end if;
  v_r := public.my_order_share(v_order);
  if not (v_r->>'working')::boolean or (v_r->>'links')::int <> 2 or v_r ? 'token' then raise exception 'my_order_share wrong: %', v_r; end if;

  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.expect_error(format('select public.order_by_share_token(%L)', v_token), 'NOT_AUTHENTICATED', 'the share opened without a login');
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform pg_temp.expect_error('select public.order_by_share_token(''nope'')', 'SHARE_NOT_FOUND', 'a made-up token');
  update public.orders set rider_id = v_rider, status = 'out_for_delivery' where id = v_order;
  perform public.append_order_event(v_order, 'out_for_delivery', 'On the way', v_rider);
  v_r := public.order_by_share_token(v_token);
  if v_r->>'status' <> 'out_for_delivery' or v_r->>'rider_first_name' <> 'Suresh' or v_r->>'from_first_name' <> 'Lakshmi'
     or v_r->>'receiver_first_name' <> 'Ravi' or (v_r->>'items')::int <> 1 or v_r->>'store_name' is null or v_r->>'promised_at' is null
     or (v_r->>'is_mine')::boolean or v_r ? 'order_id' and v_r->>'order_id' is not null
     or jsonb_array_length(v_r->'timeline') < 2 or v_r->'timeline'->0->>'status' <> 'placed' then
    raise exception 'shared view wrong: %', v_r;
  end if;
  -- Only these keys, and no price, phone or street anywhere in it.
  if exists (select 1 from jsonb_object_keys(v_r) k where k not in ('status', 'channel', 'for_whom', 'placed_at', 'promised_at', 'slot_start', 'slot_end',
             'delivered_at', 'timeline', 'store_name', 'rider_first_name', 'items', 'units', 'area', 'receiver_first_name', 'from_first_name',
             'closes_at', 'is_mine', 'order_id')) then
    raise exception 'the shared view has keys nobody reviewed: %', v_r;
  end if;
  if v_r::text ~ '(919848012345|98480|9999900001|9999900011|Plot 14|Botanical|Ring the bell|total|price|mrp)' then
    raise exception 'the shared view shows a phone, the street, the note or the price: %', v_r;
  end if;

  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  if not (public.order_by_share_token(v_token)->>'is_mine')::boolean then raise exception 'the customer''s own link should say mine'; end if;
  perform public.stop_order_share(v_order);
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform pg_temp.expect_error(format('select public.order_by_share_token(%L)', v_token), 'SHARE_OFF', 'the link worked after sharing was turned off');
  perform pg_temp.expect_error(format('select public.order_by_share_token(%L)', v_token2), 'SHARE_OFF', 'the second link worked after sharing was turned off');
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  if public.my_order_share(v_order) is not null then raise exception 'sharing should read as off'; end if;
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  v_token := v_token2;
  v_token2 := public.create_order_share(v_order);
  if v_token2 = v_token then raise exception 'sharing again after stopping should make a new link'; end if;

  -- Delivered: works for 24 hours after, then stops.
  update public.orders set status = 'delivered', delivered_at = now() - interval '23 hours' where id = v_order;
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  if public.order_by_share_token(v_token2)->>'status' <> 'delivered' then raise exception 'the link should still work 23 hours after delivery'; end if;
  update public.orders set delivered_at = now() - interval '25 hours' where id = v_order;
  perform pg_temp.expect_error(format('select public.order_by_share_token(%L)', v_token2), 'SHARE_EXPIRED', 'the link worked 25 hours after delivery');
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  perform pg_temp.expect_error(format('select public.create_order_share(%L)', v_order), 'ORDER_CLOSED', 'a long-delivered order was shared');
  update public.orders set status = 'cancelled', cancelled_at = now() where id = v_order_family;
  perform pg_temp.expect_error(format('select public.create_order_share(%L)', v_order_family), 'ORDER_CLOSED', 'a cancelled order was shared');

  -- -------------------------------------------------------------------------------------------
  -- E. Asking for a location
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.expect_error('select public.create_location_request(''Ravi'')', 'NOT_AUTHENTICATED', 'a request without a login');
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  perform pg_temp.expect_error('select public.create_location_request(''  '')', 'BAD_REQUEST', 'a request with no name');
  v_req := public.create_location_request('  Ravi   Kumar ');
  if (v_req->>'token') !~ '^[0-9a-f]{32}$' or (v_req->>'expires_at')::timestamptz not between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute' then
    raise exception 'location request wrong: %', v_req;
  end if;
  v_token := v_req->>'token';
  v_r := public.my_location_request(v_token);
  if v_r->>'status' <> 'waiting' or v_r->>'receiver_name' <> 'Ravi Kumar' or v_r ? 'lat' then raise exception 'a new request should be waiting: %', v_r; end if;
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 17.46, 78.36, ''Plot 14'', null, false)', v_token), 'OWN_REQUEST', 'the requester answered their own request');
  -- An address cannot take an unanswered request's point.
  begin
    insert into public.addresses (user_id, kind, recipient_name, recipient_phone, line1, city, state, pincode, lat, lng, location_request_id)
    values (v_orderer, 'someone_else', 'Ravi', '919848012345', 'Plot 14', v_home.city, v_home.state, v_home.pincode, v_home.lat, v_home.lng, (v_req->>'id')::uuid);
    raise exception 'an address took an unanswered request';
  exception when others then
    if sqlerrm <> 'LOCATION_REQUEST_NOT_ANSWERED' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  v_r := public.location_request_by_token(v_token);
  if v_r->>'from_first_name' <> 'Lakshmi' or v_r->>'status' <> 'waiting' or (v_r->>'is_mine')::boolean or v_r ? 'lat' then
    raise exception 'the receiver''s view wrong: %', v_r;
  end if;
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 95, 78.36, ''Plot 14'', null, false)', v_token), 'BAD_REQUEST', 'a point off the map');
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 17.46, 78.36, '' '', null, false)', v_token), 'BAD_REQUEST', 'an answer with no house');
  v_r := public.answer_location_request(v_token, 17.46, 78.36, ' Plot 14 ', 'Near Botanical Garden', false, 'Kondapur', 'Hyderabad', 'Telangana', '500084');
  if not (v_r->>'answered_by_me')::boolean or v_r->>'line1' <> 'Plot 14' then raise exception 'the receiver''s answer wrong: %', v_r; end if;
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  v_r := public.my_location_request(v_token);
  if v_r->>'status' <> 'answered' or (v_r->>'lat')::float <> 17.46 or v_r->>'pincode' <> '500084' or v_r->>'phone' is not null then
    raise exception 'the requester should read the point back, with no phone: %', v_r;
  end if;
  -- The receiver changes their answer and shares their phone this time.
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform public.answer_location_request(v_token, 17.4605, 78.3605, 'Plot 14', 'Near Botanical Garden', true);
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  if public.my_location_request(v_token)->>'phone' <> '919999900121' then raise exception 'the shared phone should reach the requester'; end if;
  insert into public.addresses (user_id, kind, recipient_name, recipient_phone, line1, city, state, pincode, lat, lng, location_request_id)
  values (v_orderer, 'someone_else', 'Ravi Kumar', '919999900121', 'Plot 14', v_home.city, v_home.state, v_home.pincode, v_home.lat + 0.0008, v_home.lng, (v_req->>'id')::uuid)
  returning id into v_addr;
  -- Others: cannot answer it again, cannot read the requester's side.
  perform set_config('request.jwt.claim.sub', v_third::text, true);
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 17.46, 78.36, ''Plot 1'', null, true)', v_token), 'ALREADY_ANSWERED', 'a second person answered');
  perform pg_temp.expect_error(format('select public.my_location_request(%L)', v_token), 'REQUEST_NOT_FOUND', 'someone else read the answer');
  if public.location_request_by_token(v_token) ? 'lat' then raise exception 'a third person saw the answer'; end if;
  -- Expired: no point or phone any more, no answering.
  if exists (select 1 from public.location_requests where token_hash = v_token) then raise exception 'the location token was stored as it is'; end if;
  update public.location_requests set expires_at = now() - interval '1 minute' where token_hash = core.token_hash(v_token);
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  v_r := public.my_location_request(v_token);
  if v_r->>'status' <> 'expired' or v_r ? 'lat' or v_r ? 'phone' then raise exception 'an expired request still shows the answer: %', v_r; end if;
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 17.46, 78.36, ''Plot 14'', null, false)', v_token), 'REQUEST_EXPIRED', 'an expired request was answered');
  -- Cancelled by the requester.
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  v_token2 := public.create_location_request('Anil')->>'token';
  perform public.cancel_location_request(v_token2);
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform pg_temp.expect_error(format('select public.answer_location_request(%L, 17.46, 78.36, ''Plot 14'', null, false)', v_token2), 'REQUEST_CANCELLED', 'a cancelled request was answered');
  -- Old answers are deleted by the nightly housekeeping (0127).
  update public.location_requests set expires_at = now() - interval '3 days' where token_hash = core.token_hash(v_token);
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  perform core.purge_location_requests();
  if exists (select 1 from public.location_requests where token_hash = core.token_hash(v_token)) then raise exception 'an answer three days past its expiry was kept'; end if;
  if (select location_request_id from public.addresses where id = v_addr) is not null then raise exception 'the address should lose the deleted request'; end if;

  -- -------------------------------------------------------------------------------------------
  -- F. The rider
  -- -------------------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.addresses set location_request_id = null where id = v_addr;
  v_order := (public.place_order(v_orderer, v_store, v_addr, v_items, 'cod')->>'order_id')::uuid;
  update public.orders set rider_id = v_rider, status = 'out_for_delivery' where id in (v_order, v_order_me);
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v_r := public.rider_order_contacts(v_order);
  if v_r->>'for_whom' <> 'someone_else' or v_r->>'receiver_name' <> 'Ravi Kumar' or v_r->>'receiver_phone' <> '919999900121'
     or v_r->>'orderer_first_name' <> 'Lakshmi' or v_r->>'orderer_phone' <> '919999900001' then
    raise exception 'the rider should see the receiver and the person who ordered: %', v_r;
  end if;
  v_r := public.rider_order_contacts(v_order_me);
  if v_r->>'for_whom' <> 'me' or v_r->>'orderer_first_name' is not null or v_r->>'orderer_phone' is not null then
    raise exception 'an order for the customer should not name the orderer separately: %', v_r;
  end if;
  v_r := public.rider_log_call_orderer(v_order);
  if not exists (select 1 from public.order_door_events where order_id = v_order and kind = 'call' and note = 'Called the person who ordered' and rider_id = v_rider) then
    raise exception 'the call to the person who ordered was not logged';
  end if;
  perform pg_temp.expect_error(format('select public.rider_log_call_orderer(%L)', v_order_me), 'NOT_FOR_SOMEONE_ELSE', 'a call to the orderer on their own order');
  perform set_config('request.jwt.claim.sub', v_other_rider::text, true);
  perform pg_temp.expect_error(format('select public.rider_order_contacts(%L)', v_order), 'ORDER_NOT_FOUND', 'another rider saw the contacts');
  perform set_config('request.jwt.claim.sub', v_orderer::text, true);
  perform pg_temp.expect_error(format('select public.rider_order_contacts(%L)', v_order), 'FORBIDDEN', 'a customer called the rider''s function');
  -- Delivered: no numbers any more.
  update public.orders set status = 'delivered', delivered_at = now() where id = v_order;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v_r := public.rider_order_contacts(v_order);
  if v_r->>'receiver_phone' is not null or v_r->>'orderer_phone' is not null then raise exception 'numbers shown after delivery: %', v_r; end if;
  -- And the order itself leaves the rider's app (the row rules, 0085).
  execute 'set local role authenticated';
  select count(*) into v_n from public.orders where id = v_order;
  execute 'reset role';
  if v_n <> 0 then raise exception 'the rider still reads a delivered order'; end if;

  -- -------------------------------------------------------------------------------------------
  -- G. Nothing without a login
  -- -------------------------------------------------------------------------------------------
  if has_function_privilege('anon', 'public.order_by_share_token(text)', 'execute')
     or has_function_privilege('anon', 'public.location_request_by_token(text)', 'execute')
     or has_function_privilege('anon', 'public.address_is_new(double precision, double precision)', 'execute')
     or has_function_privilege('anon', 'public.rider_order_contacts(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.order_by_share_token(text)', 'execute') then
    raise exception 'the share and request functions are for signed-in people only';
  end if;
  if has_table_privilege('authenticated', 'public.order_shares', 'select') or has_table_privilege('authenticated', 'public.location_requests', 'select')
     or has_table_privilege('anon', 'public.location_requests', 'select') then
    raise exception 'shares and location requests are read only through their functions';
  end if;
  raise notice 'for others OK';
end $$;
rollback;
