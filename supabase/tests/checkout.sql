-- Runs after smoke.sql. Rider assignment after the order (0156, checkout build; next-level review point
-- 26 A): the order (and the store's "Start packing") is answered before the rider is picked; the pick
-- runs just after (assign-riders, started by the database after the commit) and again every minute
-- (run_rider_assign); after the setting's minutes without a rider the Console is alerted (console_alerts
-- 'no_rider', the control room's admin_riderless_orders) and the alert closes once a rider has the order.
-- The busy rule (0081) still refuses inside place_order. Where the database cannot start the function
-- (no pg_net: this test database) the rider is picked inline as before. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for.
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_b uuid := (select id from public.profiles where phone = '919999900012');
  v_c uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_slat double precision;
  v_slng double precision;
  v_p uuid;
  v_o uuid;
  v_j jsonb;
begin
  if v_admin is null or v_a is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  select lat, lng into v_slat, v_slng from public.stores where id = v_store;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.orders set status = 'cancelled' where status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery');
  update public.addresses set lat = 12.975, lng = 77.60 where id = v_addr;
  update public.stores set auto_assign_riders = true where id = v_store;
  update public.delivery_rules set group_on = false where id;
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 order by p.name limit 1;
  update public.products set weight_g = 500 where id = v_p;
  perform public.admin_set_rider_work(v_a, 'bike', true, false);
  delete from public.rider_locations where rider_id in (v_a, v_b, v_c);
  insert into public.rider_locations (rider_id, lat, lng, is_online) values (v_a, v_slat + 0.0001, v_slng, true);

  -- 1. The busy rule stays the final gate inside place_order: no rider online, refused.
  update public.busy_rules set is_on = true where id;
  update public.rider_locations set is_online = false where rider_id = v_a;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null);
    raise exception 'an order was taken with no rider online';
  exception when others then if sqlerrm not like 'NO_RIDERS:%' then raise; end if; end;
  -- A rider online and few orders: taken.
  update public.rider_locations set is_online = true, updated_at = now() where rider_id = v_a;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.busy_rules set is_on = false where id;
  if (select rider_id from public.orders where id = v_o) is not null then raise exception 'place_order picked a rider'; end if;

  -- 2. Without pg_net (this database): picked inline at packing, as before.
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'inline pick lost where assign-riders cannot be started'; end if;
  if exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'an order with a rider stayed on the waiting list'; end if;
  update public.orders set status = 'cancelled' where id = v_o;
end $$;

-- 3. With pg_net and the vault (production): a stand-in that records what would be sent.
create schema net;
create table net.sent (id bigint generated always as identity, url text, body jsonb);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
                              headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint language sql as $$ insert into net.sent (url, body) values (url, body) returning id $$;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('ration_functions_url', 'https://fn.example/functions/v1'), ('ration_service_role_key', 'test-key');

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_p uuid;
  v_o uuid;
  v_o2 uuid;
  v_j jsonb;
  v_r record;
  v_alert uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 order by p.name limit 1;
  if not core.rider_assign_kickable() then raise exception 'the stand-in pg_net was not seen'; end if;

  -- The order is answered with no rider; Start packing is answered with no rider too.
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  if (select rider_id from public.orders where id = v_o) is not null then raise exception 'the rider was picked inside Start packing'; end if;
  if not exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'order not on the waiting list'; end if;
  if (select count(*) from net.sent where url = 'https://fn.example/functions/v1/assign-riders') <> 1 then
    raise exception 'assign-riders not started once: %', (select array_agg(url) from net.sent);
  end if;
  -- Just after (what assign-riders runs): the nearest free rider, as before.
  v_j := public.run_rider_assign();
  if (v_j->>'assigned')::int <> 1 then raise exception 'run did not assign: %', v_j; end if;
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'not given to the nearest rider'; end if;
  if exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'assigned order still waiting'; end if;
  if not exists (select 1 from public.order_events where order_id = v_o and note = 'Rider assigned automatically') then raise exception 'assignment not logged'; end if;
  if not exists (select 1 from public.rider_offers where order_id = v_o and rider_id = v_a and status = 'offered') then raise exception 'no offer for the rider to accept'; end if;
  update public.orders set status = 'cancelled' where id = v_o;

  -- Nobody free: it waits, and every run tries again.
  update public.rider_locations set is_online = false where rider_id = v_a;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  v_j := public.run_rider_assign();
  if (v_j->>'waiting')::int <> 1 or (v_j->>'alerted')::int <> 0 then raise exception 'first try wrong: %', v_j; end if;
  perform public.run_rider_assign();
  if (select tries from public.rider_waits where order_id = v_o) <> 2 then raise exception 'not tried again'; end if;
  if exists (select 1 from public.admin_riderless_orders()) then raise exception 'control room shows it before 5 minutes'; end if;

  -- Past 5 minutes: one alert, the control room's card, and the Console rings it.
  update public.rider_waits set waiting_since = now() - interval '6 minutes' where order_id = v_o;
  v_j := public.run_rider_assign();
  if (v_j->>'alerted')::int <> 1 then raise exception 'no alert after 5 minutes: %', v_j; end if;
  perform public.run_rider_assign();
  if (select count(*) from public.console_alerts where kind = 'no_rider' and details->>'order_id' = v_o::text) <> 1 then raise exception 'alerted more than once'; end if;
  select id into v_alert from public.console_alerts where kind = 'no_rider' and details->>'order_id' = v_o::text and closed_at is null;
  select * into v_r from public.admin_riderless_orders() x where x.id = v_o;
  if v_r.id is null or v_r.minutes < 6 or v_r.alert_after <> 5 or v_r.tries < 3 then raise exception 'control room card wrong: %', row_to_json(v_r); end if;
  if not public.console_alerts_to_ring() @> jsonb_build_array(jsonb_build_object('id', v_alert, 'kind', 'no_rider')) then raise exception 'the alert does not ring'; end if;
  if not public.console_alerts_open(null) @> jsonb_build_array(jsonb_build_object('id', v_alert, 'kind', 'no_rider')) then raise exception 'the alert is not on Dashboard > Alerts'; end if;
  -- Seen keeps it open (it closes when a rider has the order) and stops the ringing.
  perform public.console_alert_seen(v_alert);
  if (select closed_at from public.console_alerts where id = v_alert) is not null then raise exception 'seen closed the alert'; end if;
  if public.console_alerts_to_ring() @> jsonb_build_array(jsonb_build_object('id', v_alert)) then raise exception 'a seen alert still rings'; end if;
  -- A rider comes online (rider_set_online offers waiting orders at once): the alert closes with it.
  update public.rider_locations set is_online = true, updated_at = now() where rider_id = v_a;
  perform public.assign_waiting_orders();
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'waiting order not given when a rider came'; end if;
  if (select close_reason from public.console_alerts where id = v_alert) is distinct from 'rider_assigned' then raise exception 'alert not closed by the rider'; end if;
  if exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'still on the waiting list'; end if;

  -- The rider taken away while packing: back on the list (assign-riders started) and given again by the run.
  delete from net.sent;
  perform set_config('ration.rider_kicked', '', true);
  update public.orders set rider_id = null where id = v_o;
  if not exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'order without its rider not on the list'; end if;
  if (select count(*) from net.sent where url like '%/assign-riders') <> 1 then raise exception 'assign-riders not started for a removed rider'; end if;
  perform public.run_rider_assign();
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'not given again'; end if;

  -- A finished delivery starts assign-riders when orders wait (not when none does).
  update public.rider_locations set is_online = false where rider_id = v_a;
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'accepted', null, null);
  perform public.advance_order(v_o2, 'packing', null, null);
  delete from net.sent;
  perform set_config('ration.rider_kicked', '', true);
  update public.orders set status = 'cancelled' where id = v_o;
  if (select count(*) from net.sent where url like '%/assign-riders') <> 1 then raise exception 'a freed rider did not start assign-riders'; end if;

  -- An order that moves on while waiting leaves the list; its alert closes as moved on.
  update public.rider_waits set waiting_since = now() - interval '6 minutes' where order_id = v_o2;
  perform public.run_rider_assign();
  select id into v_alert from public.console_alerts where kind = 'no_rider' and details->>'order_id' = v_o2::text and closed_at is null;
  if v_alert is null then raise exception 'second alert missing'; end if;
  update public.orders set status = 'cancelled' where id = v_o2;
  if exists (select 1 from public.rider_waits where order_id = v_o2) then raise exception 'cancelled order still waiting'; end if;
  if (select close_reason from public.console_alerts where id = v_alert) is distinct from 'order_moved' then raise exception 'alert not closed as moved on'; end if;

  -- Orders that lost their rider another way (or waited from before) are taken in by the run.
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'accepted', null, null);
  perform public.advance_order(v_o2, 'packing', null, null);
  delete from public.rider_waits where order_id = v_o2;
  perform public.run_rider_assign();
  if not exists (select 1 from public.rider_waits where order_id = v_o2) then raise exception 'waiting order not taken in'; end if;
  update public.orders set status = 'cancelled' where id = v_o2;

  -- Morning rounds and stores whose riders are given by hand never wait on the list.
  update public.stores set auto_assign_riders = false where id = v_store;
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'accepted', null, null);
  perform public.advance_order(v_o2, 'packing', null, null);
  if exists (select 1 from public.rider_waits where order_id = v_o2) then raise exception 'a by-hand store''s order waits on the list'; end if;
  update public.orders set status = 'cancelled' where id = v_o2;
  update public.stores set auto_assign_riders = true where id = v_store;

  -- 4. The setting (Console > Riders > Delivery rules > Riders), logged with the others.
  v_j := public.admin_set_rider_rules('{"no_rider_alert_min": 8}');
  if (v_j->>'no_rider_alert_min')::int <> 8 then raise exception 'alert minutes not saved: %', v_j; end if;
  if (v_j->>'offer_accept_s')::int is null then raise exception 'other rules lost'; end if;
  begin
    perform public.admin_set_rider_rules('{"no_rider_alert_min": 0}');
    raise exception '0 minutes accepted';
  exception when others then if sqlerrm <> 'BAD_RULES' then raise; end if; end;
  if not exists (select 1 from public.admin_settings_log where setting = 'rider_rules' and after ? 'no_rider_alert_min') then raise exception 'change not in the settings log'; end if;

  -- 5. Who may call what: the run only with the service key (assign-riders) or the database's job.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_riderless_orders();
    raise exception 'a customer read the control room card';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  if has_function_privilege('anon', 'public.run_rider_assign()', 'execute') or has_function_privilege('authenticated', 'public.run_rider_assign()', 'execute') then
    raise exception 'run_rider_assign open to logins';
  end if;
  if not has_function_privilege('service_role', 'public.run_rider_assign()', 'execute') then raise exception 'assign-riders cannot run it'; end if;
  if has_function_privilege('anon', 'public.admin_riderless_orders()', 'execute') then raise exception 'control room card open without a login'; end if;
  if has_function_privilege('authenticated', 'public.schedule_rider_assign_job()', 'execute') then raise exception 'the job scheduler is open'; end if;
  if has_table_privilege('authenticated', 'public.rider_waits', 'select') then raise exception 'waiting list readable'; end if;
end $$;
rollback;
