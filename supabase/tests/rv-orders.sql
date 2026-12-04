-- Runs after the other tests (reviewer rv-orders, 0158). The rider run (run_rider_assign, 0156):
-- 1. It never deadlocks with a change to a waiting order. Staff giving the order a rider by hand (or a
--    rider claiming it, a cancel) updates the order first and then takes it off the waiting list; the
--    run took the list first and then the order, so each waited for the other and Postgres failed one
--    of them. Two real sessions (dblink) are needed to show it, so this part commits its order and
--    puts everything back at the end.
-- 2. An open no-rider alert whose order is gone closes at the next run (rolled back).
\set ON_ERROR_STOP on
create extension if not exists dblink schema extensions;

create temp table rvo (order_id uuid, store_id uuid, auto_was boolean);
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_auto boolean;
  v_p uuid;
  v_o uuid;
begin
  if v_admin is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  -- Five of an item of at least Rs 50: over the minimum order whatever the earlier tests left.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('ration.any_hours', 'on', true);
  select auto_assign_riders into v_auto from public.stores where id = v_store;
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and coalesce(i.price_override, p.price) >= 5000 order by p.name limit 1;
  -- An order packing with no rider, on the waiting list (packed while riders were given by hand, so
  -- no rider is picked inline in this database without pg_net).
  update public.stores set auto_assign_riders = false where id = v_store;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  update public.stores set auto_assign_riders = true where id = v_store;
  perform core.rider_wait_queue(v_o);
  insert into rvo values (v_o, v_store, v_auto);
end $$;

do $$
declare
  v_o uuid := (select order_id from rvo);
  v_a uuid := (select id from public.profiles where phone = '919999900011');
  c text := format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres', current_setting('port'), current_database());
  e_staff text;
  e_run text;
  v_run text;
begin
  perform extensions.dblink_connect('rvo_staff', c);
  perform extensions.dblink_connect('rvo_run', c);
  -- Staff starts giving the order a rider by hand: the order's row is theirs first.
  perform extensions.dblink_exec('rvo_staff', 'begin');
  perform x.id from extensions.dblink('rvo_staff', format('select id from public.orders where id = %L for update', v_o)) as x(id uuid);
  -- The run starts meanwhile (the job, or assign-riders).
  perform extensions.dblink_send_query('rvo_run', 'select public.run_rider_assign()::text');
  perform pg_sleep(0.5);
  -- The staff member's update goes on: the trigger takes the order off the list.
  perform extensions.dblink_send_query('rvo_staff', format('update public.orders set rider_id = %L where id = %L', v_a, v_o));
  perform pg_sleep(2);  -- past deadlock_timeout (1 s): a deadlock would have failed one of the two by now
  begin
    perform x.t from extensions.dblink_get_result('rvo_staff') as x(t text);
  exception when others then e_staff := sqlerrm; end;
  perform x.t from extensions.dblink_get_result('rvo_staff') as x(t text);
  begin
    select x.t into v_run from extensions.dblink_get_result('rvo_run') as x(t text);
  exception when others then e_run := sqlerrm; end;
  perform x.t from extensions.dblink_get_result('rvo_run') as x(t text);
  if e_staff is null then
    perform extensions.dblink_exec('rvo_staff', 'commit');
  end if;
  perform extensions.dblink_disconnect('rvo_staff');
  perform extensions.dblink_disconnect('rvo_run');
  if e_staff is not null or e_run is not null then
    raise exception 'the run and the staff member''s change failed each other: staff %, run %', e_staff, e_run;
  end if;
  if (select rider_id from public.orders where id = v_o) is distinct from v_a then raise exception 'the hand-given rider was lost'; end if;
  if exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'the order stayed on the waiting list'; end if;
end $$;

-- Put things back (the order cancelled, the store's setting as it was).
update public.orders set status = 'cancelled' where id = (select order_id from rvo);
update public.stores s set auto_assign_riders = r.auto_was from rvo r where s.id = r.store_id;
drop extension dblink;

-- 2. An alert whose order is gone (a void deletes the order, cascading its place on the list) closes.
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_p uuid;
  v_o uuid;
  v_alert uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('ration.any_hours', 'on', true);
  update public.stores set auto_assign_riders = true where id = v_store;
  update public.busy_rules set is_on = false where id;
  update public.rider_locations set is_online = false;
  update public.delivery_rules set group_on = false where id;  -- no trip to join either
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and coalesce(i.price_override, p.price) >= 5000 order by p.name limit 1;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  update public.rider_waits set waiting_since = now() - interval '6 minutes' where order_id = v_o;
  perform public.run_rider_assign();
  select id into v_alert from public.console_alerts where kind = 'no_rider' and details->>'order_id' = v_o::text and closed_at is null;
  if v_alert is null then raise exception 'no alert after 5 minutes'; end if;
  delete from public.orders where id = v_o;
  if exists (select 1 from public.rider_waits where order_id = v_o) then raise exception 'the list kept a deleted order'; end if;
  perform public.run_rider_assign();
  if (select close_reason from public.console_alerts where id = v_alert) is distinct from 'order_moved' then
    raise exception 'the alert of a deleted order stayed open';
  end if;
end $$;
rollback;
