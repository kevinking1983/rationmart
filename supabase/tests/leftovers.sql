-- Runs after smoke.sql. The leftovers build (0185): the approved points' unfinished parts.
--   1. Heavy items: the floor and the lift on "Ask them for their location"; the rider pool and the re-trip check
--      use the heavy rule.
--   2. B2B: the shops only for a business with a type; a prepaid standing order's online checkout queued to be closed
--      at the delivery-day switch.
--   3. Account > Notifications: Business messages (the business's own choice for its reminders).
--   4. A change marks a Home package even when it is marked already, and a build that finds the package held by a
--      change being saved leaves it; the late catalogue purge is a Console alert.
--   5. The first monthly list's spice lines are named.
-- Everything here is rolled back, except the one Home package row the second session commits (removed at the end).
\set ON_ERROR_STOP on
create extension if not exists dblink schema extensions;
begin;
select count(*) from (select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown')) x;

create function pg_temp.lo_err(p_sql text, p_code text, p_what text)
returns void language plpgsql as $$
declare
  v_err text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> p_code then raise exception '%: expected %, got %', p_what, p_code, v_err; end if;
    return;
  end;
  raise exception '%: expected %, nothing was refused', p_what, p_code;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_shop uuid := (select id from public.stores where kind = 'retailer' and gstin is not null order by code limit 1);
  v_slat double precision;
  v_slng double precision;
  v_addr uuid;
  v_receiver uuid;
  v_biz uuid;
  v_heavy uuid;
  v_light uuid;
  v_o uuid;
  v_pay uuid;
  v_j jsonb;
  v_token text;
begin
  if v_admin is null or v_user is null or v_a is null or v_store is null or v_shop is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  select lat, lng into v_slat, v_slng from public.stores where id = v_store;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng, floor, lift)
  values (v_user, 'Flat 501, Leftover Towers', 'Bengaluru', 'Karnataka', '560001', 12.975, 77.60, 5, true) returning id into v_addr;
  insert into auth.users (phone) values ('919999918501') returning id into v_receiver;
  insert into auth.users (phone) values ('919999918502') returning id into v_biz;

  -- ============================================================ 1a. Floor and lift on "Ask them for their location"
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_token := public.create_location_request('Ravi')->>'token';
  perform set_config('request.jwt.claim.sub', v_receiver::text, true);
  perform pg_temp.lo_err(format('select public.answer_location_request(%L, 12.97, 77.6, %L, null, false, null, null, null, null, 4, null)', v_token, 'Plot 9'),
                         'BAD_REQUEST', 'a 4th floor without the lift answer');
  perform pg_temp.lo_err(format('select public.answer_location_request(%L, 12.97, 77.6, %L, null, false, null, null, null, null, 31, true)', v_token, 'Plot 9'),
                         'BAD_REQUEST', 'a 31st floor');
  v_j := public.answer_location_request(v_token, 12.97, 77.6, 'Plot 9', null, false, null, null, null, null, 4, false);
  if (v_j->>'floor')::int <> 4 or (v_j->>'lift')::boolean then raise exception 'the receiver does not see their floor again: %', v_j; end if;
  -- The ground floor keeps no lift answer; an older app sends neither (still fine).
  v_j := public.answer_location_request(v_token, 12.97, 77.6, 'Plot 9', null, false, null, null, null, null, 0, true);
  if (v_j->>'floor')::int <> 0 or v_j->>'lift' is not null then raise exception 'ground floor kept a lift: %', v_j; end if;
  v_j := public.answer_location_request(v_token, 12.97, 77.6, 'Plot 9', null, false);
  if v_j->>'floor' is not null then raise exception 'an older app''s answer kept a floor: %', v_j; end if;
  perform public.answer_location_request(v_token, 12.97, 77.6, 'Plot 9', null, false, null, null, null, null, 2, true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_j := public.my_location_request(v_token);
  if (v_j->>'floor')::int <> 2 or not (v_j->>'lift')::boolean then raise exception 'the requester does not get the floor and lift: %', v_j; end if;
  if has_function_privilege('anon', 'public.answer_location_request(text, double precision, double precision, text, text, boolean, text, text, text, text, integer, boolean)', 'execute') then
    raise exception 'answer_location_request open without a login';
  end if;

  -- ============================================================ 1b. The rider pool uses the heavy rule
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select p.id into v_heavy from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 order by p.name limit 1;
  select p.id into v_light from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and p.id <> v_heavy order by p.name limit 1;
  update public.products set weight_g = 32000 where id = v_heavy;
  update public.products set weight_g = 500 where id = v_light;
  perform public.admin_set_delivery_rules('{"heavy_order_kg": 20}');
  perform public.admin_set_rider_work(v_a, 'bike', true, false);
  perform public.admin_set_rider_work(v_b, 'auto', true, false);
  update public.stores set auto_assign_riders = false where id = v_store;
  delete from public.rider_locations where rider_id in (v_a, v_b);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_a, v_slat + 0.0001, v_slng, true), (v_b, v_slat + 0.0004, v_slng, true);

  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_heavy, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  perform public.advance_order(v_o, 'ready', null, null);
  if (select rider_id from public.orders where id = v_o) is not null then raise exception 'the order got a rider with auto-assignment off'; end if;

  -- The bike rider sees the order as heavy, with its weight, and their vehicle.
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v_j := public.rider_pool();
  if v_j->>'vehicle_type' <> 'bike' or (v_j->>'heavy_kg')::numeric <> 20 then raise exception 'pool lacks the vehicle or the heavy weight: %', v_j - 'orders'; end if;
  v_j := (select x from jsonb_array_elements(v_j->'orders') x where x->>'id' = v_o::text);
  if v_j is null or (v_j->>'kg')::numeric <> 32 or not (v_j->>'heavy')::boolean or (v_j->>'about')::boolean then raise exception 'pool order without its weight: %', v_j; end if;
  -- An auto is free nearby: the bike cannot take it.
  perform pg_temp.lo_err(format('select public.rider_claim_order(%L)', v_o), 'HEAVY_ORDER_FOR_BIGGER', 'a bike took a heavy order with an auto free');
  -- The auto may.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform public.rider_claim_order(v_o);
  if (select rider_id from public.orders where id = v_o) is distinct from v_b then raise exception 'the auto could not take the heavy order'; end if;
  if exists (select 1 from public.order_notes where order_id = v_o and body like 'Heavy order%') then raise exception 'a note for an auto taking a heavy order'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where id = v_o;

  -- No auto free (offline): the bike takes it, and the Console gets the note.
  update public.rider_locations set is_online = false where rider_id = v_b;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_heavy, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  perform public.advance_order(v_o, 'ready', null, null);
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  perform public.rider_claim_order(v_o);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'the bike could not take it with no auto free'; end if;
  if not exists (select 1 from public.order_notes where order_id = v_o and author_id is null and not show_to_rider
                    and body = 'Heavy order (32 kg): taken from the pool by a rider on a bike, as no rider with an auto or a van was free nearby. Check the rider can carry it (Delivery rules: heavy above 20.0 kg).') then
    raise exception 'no Console note for a heavy order on a bike: %', (select array_agg(body) from public.order_notes where order_id = v_o);
  end if;

  -- ============================================================ 1c. The re-trip check uses the heavy rule
  -- The bike's limit is 15 kg; with the heavy weight at 20 it stays 15; at 10 the bike is judged against 10.
  v_j := core.retrip_check(v_o);
  if (v_j->>'limit_kg')::numeric <> least((select bike_max_kg from public.delivery_rules where id), 20) or not (v_j->>'heavy_order')::boolean
     or (v_j->>'heavy_kg')::numeric <> 20 then raise exception 'retrip check: %', v_j; end if;
  perform public.admin_set_delivery_rules('{"heavy_order_kg": 10}');
  v_j := core.retrip_check(v_o);
  if (v_j->>'limit_kg')::numeric <> 10 or (v_j->>'threshold_kg')::numeric <> round(10 * (100 + (v_j->>'margin_pct')::int) / 100.0, 2) then
    raise exception 'retrip limit not the heavy weight for a bike: %', v_j;
  end if;
  -- An auto keeps its own limit.
  update public.orders set rider_id = v_b where id = v_o;
  v_j := core.retrip_check(v_o);
  if (v_j->>'limit_kg')::numeric <> (select auto_max_kg from public.delivery_rules where id) then raise exception 'an auto''s limit changed: %', v_j; end if;
  update public.orders set status = 'cancelled' where id = v_o;
  perform public.admin_set_delivery_rules('{"heavy_order_kg": 15}');

  -- ============================================================ 2a. Shops only for a business with a type
  perform set_config('request.jwt.claim.sub', v_biz::text, true);
  insert into public.business_profiles (user_id, business_name, gstin) values (v_biz, 'Leftover Tiffins', '29ABCDE1234F1ZW');
  if public.b2b_access() then raise exception 'a business without a type sees the shops'; end if;
  if exists (select 1 from public.b2b_retailers(12.975, 77.60)) then raise exception 'shops listed to a business without a type'; end if;
  update public.business_profiles set business_type = 'tiffin' where user_id = v_biz;
  if not public.b2b_access() then raise exception 'a business with a type does not see the shops'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not public.b2b_access() then raise exception 'RATION''s people lost the shops'; end if;

  -- ============================================================ 2b. The online checkout closed at the switch
  perform set_config('ration.any_hours', 'on', true);
  insert into public.orders (user_id, store_id, address_snapshot, business_snapshot, status, payment_method, subtotal, discount, total, channel)
  values (v_biz, v_shop, '{"city": "Test"}', '{"business_type": "tiffin", "business_name": "Leftover Tiffins"}', 'pending_payment', 'upi', 100000, 0, 100000, 'b2b')
  returning id into v_o;
  perform set_config('ration.any_hours', '', true);
  insert into public.payments (order_id, provider, provider_order_id, method, amount, status) values (v_o, 'cashfree', 'cf_left_1', 'upi', 100000, 'created') returning id into v_pay;
  perform core.standing_to_door(v_o, 'Not paid online by the delivery day: pay at the door (cash or UPI)');
  if (select status from public.payments where id = v_pay) <> 'failed' then raise exception 'the online payment stayed open'; end if;
  if (select status::text || '/' || payment_method::text from public.orders where id = v_o) <> 'placed/cod' then raise exception 'the order did not move to the door'; end if;
  if not exists (select 1 from public.standing_checkouts_to_close where payment_id = v_pay and provider = 'cashfree' and provider_order_id = 'cf_left_1' and closed_at is null) then
    raise exception 'the gateway checkout was not queued to close';
  end if;
  v_j := public.standing_checkouts_to_close(20);
  if not exists (select 1 from jsonb_array_elements(v_j) x where x->>'payment_id' = v_pay::text) then raise exception 'the worker does not get the checkout: %', v_j; end if;
  -- A failed try keeps it for the next run; then closed.
  perform public.standing_checkout_closed(v_pay, null, 'timeout');
  if (select tries from public.standing_checkouts_to_close where payment_id = v_pay) <> 1
     or (select closed_at from public.standing_checkouts_to_close where payment_id = v_pay) is not null then raise exception 'a failed close was not kept'; end if;
  perform public.standing_checkout_closed(v_pay, 'closed');
  if exists (select 1 from jsonb_array_elements(public.standing_checkouts_to_close(20)) x where x->>'payment_id' = v_pay::text) then raise exception 'a closed checkout is listed again'; end if;
  perform pg_temp.lo_err(format('select public.standing_checkout_closed(%L, %L)', v_pay, 'maybe'), 'BAD_REQUEST', 'an unknown outcome');
  -- Run twice: nothing queued twice.
  perform core.standing_to_door(v_o, 'again');
  if (select count(*) from public.standing_checkouts_to_close where order_id = v_o) <> 1 then raise exception 'queued twice'; end if;
  if has_function_privilege('authenticated', 'public.standing_checkouts_to_close(integer)', 'execute')
     or has_function_privilege('anon', 'public.standing_checkout_closed(uuid, text, text)', 'execute') then
    raise exception 'the worker''s functions are open to logins';
  end if;

  -- ============================================================ 3. Business messages
  perform set_config('request.jwt.claim.sub', v_biz::text, true);
  update public.notify_settings set skip_offers_off = true where id;
  if (public.notification_prefs_get()->>'business_messages')::boolean then raise exception 'Offers off (the default) should read Business messages off'; end if;
  perform public.notification_prefs_set(null, 'weekly');
  if not (public.notification_prefs_get()->>'business_messages')::boolean then raise exception 'with Offers on, Business messages follow'; end if;
  insert into public.push_tokens (user_id, token, platform) values (v_biz, 'ExponentPushToken[leftovers-biz]', 'android');
  perform set_config('ration.any_hours', 'on', true);
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  perform set_config('ration.any_hours', '', true);
  if not exists (select 1 from core.notify_b2b_audience() a where a.user_id = v_biz) then raise exception 'a business with Offers on is not reached'; end if;
  -- Its own choice: off leaves it out even with Offers on; on reaches it even with Offers off.
  v_j := public.notification_business_set(false);
  if (v_j->>'business_messages')::boolean or v_j->>'offers' <> 'weekly' then raise exception 'Business messages off not saved: %', v_j; end if;
  if exists (select 1 from core.notify_b2b_audience() a where a.user_id = v_biz) then raise exception 'Business messages off still reached'; end if;
  perform public.notification_prefs_set(null, 'off');
  perform public.notification_business_set(true);
  if not exists (select 1 from core.notify_b2b_audience() a where a.user_id = v_biz) then raise exception 'Business messages on not reached with Offers off'; end if;
  if (public.notification_prefs_get()->>'offers') <> 'off' then raise exception 'Business messages changed Offers'; end if;
  perform pg_temp.lo_err('select public.notification_business_set(null)', 'BAD_REQUEST', 'no choice');
  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.lo_err('select public.notification_business_set(true)', 'UNAUTHENTICATED', 'no login');
  if has_function_privilege('anon', 'public.notification_business_set(boolean)', 'execute') then raise exception 'notification_business_set open without a login'; end if;

  -- ============================================================ 4a. A change always marks the Home package
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.home_store_packages (source, body, version, built_at, dirty_at)
  values ('00000000-0000-4000-8000-000000185001', '{}', 'v', now(), null), ('00000000-0000-4000-8000-000000185002', '{}', 'v', now(), now() - interval '3 minutes');
  perform core.home_mark_all();
  if (select dirty_at from public.home_store_packages where source = '00000000-0000-4000-8000-000000185001') is null then raise exception 'a clean package was not marked'; end if;
  if (select dirty_at from public.home_store_packages where source = '00000000-0000-4000-8000-000000185002') > now() - interval '2 minutes' then raise exception 'a marked package lost its first mark''s time'; end if;

  -- ============================================================ 4b. The late catalogue purge as a Console alert
  delete from public.console_alerts where kind = 'catalog_purge';
  update public.catalog_purge_state set token_seen_at = now() where id;
  insert into public.catalog_purges (path, reason, queued_at) values ('/product/leftovers-late', 'product', now() - interval '20 minutes');
  perform public.run_catalog_purge();
  v_j := (select a.details from public.console_alerts a where a.kind = 'catalog_purge' and a.closed_at is null);
  if v_j is null or (v_j->>'late')::int < 1 then raise exception 'no alert for a late purge: %', v_j; end if;
  perform public.run_catalog_purge();
  if (select count(*) from public.console_alerts where kind = 'catalog_purge') <> 1 then raise exception 'the alert opened twice'; end if;
  if not exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) x where x->>'kind' = 'catalog_purge') then raise exception 'admins do not see the purge alert'; end if;
  if exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) x where x->>'kind' = 'catalog_purge') then raise exception 'the purge alert rings'; end if;
  update public.catalog_purges set status = 'done', done_at = now() where status in ('waiting', 'settling');
  perform public.run_catalog_purge();
  if exists (select 1 from public.console_alerts where kind = 'catalog_purge' and closed_at is null)
     or not exists (select 1 from public.console_alerts where kind = 'catalog_purge' and close_reason = 'purge_caught_up') then
    raise exception 'the purge alert did not close once caught up';
  end if;
  -- Store staff never see it.
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900098')::text, true);
  update public.console_alerts set closed_at = null, close_reason = null where kind = 'catalog_purge';
  if exists (select 1 from jsonb_array_elements(public.console_alerts_open(null)) x where x->>'kind' = 'catalog_purge') then raise exception 'store staff see the purge alert'; end if;

  -- ============================================================ 5. The spice lines named
  if exists (select 1 from public.ration_staples where label = 'Spices')
     or (select count(*) from public.ration_staples where label in ('Tamarind', 'Chilli powder', 'Turmeric')) <> 3 then
    raise exception 'spice lines not named: %', (select array_agg(label) from public.ration_staples where category_slug like 'oil-ghee-masala%');
  end if;
end $$;
rollback;

-- 4a (a second session). A build that finds its package held by a change being saved leaves it for the next minute
-- (that change marks it) instead of clearing the mark.
do $$
declare
  c text := format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres', current_setting('port'), current_database());
  v_row public.home_store_packages;
begin
  perform extensions.dblink_connect('leftovers_mark', c);
  perform extensions.dblink_exec('leftovers_mark', $q$insert into public.home_store_packages (source, body, version, built_at, dirty_at)
                                                    values ('00000000-0000-4000-8000-000000185003', '{}', 'v', now() - interval '5 minutes', now() - interval '2 minutes')
                                                    on conflict (source) do update set dirty_at = excluded.dirty_at$q$);
  perform extensions.dblink_exec('leftovers_mark', 'begin');
  perform extensions.dblink_exec('leftovers_mark', $q$update public.home_store_packages set dirty_at = coalesce(dirty_at, now()) where source = '00000000-0000-4000-8000-000000185003'$q$);
  v_row := core.home_store_build('00000000-0000-4000-8000-000000185003');
  if v_row.source is not null then raise exception 'a build went ahead on a held package'; end if;
  if (select dirty_at from public.home_store_packages where source = '00000000-0000-4000-8000-000000185003') is null then raise exception 'the mark was cleared'; end if;
  perform extensions.dblink_exec('leftovers_mark', 'rollback');
  perform extensions.dblink_exec('leftovers_mark', $q$delete from public.home_store_packages where source = '00000000-0000-4000-8000-000000185003'$q$);
  perform extensions.dblink_disconnect('leftovers_mark');
exception when others then
  begin
    perform extensions.dblink_exec('leftovers_mark', 'rollback');
    perform extensions.dblink_exec('leftovers_mark', $q$delete from public.home_store_packages where source = '00000000-0000-4000-8000-000000185003'$q$);
    perform extensions.dblink_disconnect('leftovers_mark');
  exception when others then null; end;
  raise;
end $$;
