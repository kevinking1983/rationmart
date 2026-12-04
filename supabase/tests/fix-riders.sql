-- fix-riders (build "riders", 0163): the scheduled fixes for rider offers, rider cash, push tokens,
-- the Console's alerts and the admins' second step. Runs after smoke.sql.
-- 1. P1: the offer run and a staff assignment at the same moment never fail each other. Two real
--    sessions (dblink) are needed to show it, so this part commits its order and puts it back after.
-- 2. Everything else, rolled back.
\set ON_ERROR_STOP on
create extension if not exists dblink schema extensions;

create temp table fxr (order_id uuid, store_id uuid, auto_was boolean);
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_auto boolean;
  v_p uuid;
  v_o uuid;
begin
  if v_admin is null or v_store is null or v_addr is null or v_rider is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('ration.any_hours', 'on', true);
  select auto_assign_riders into v_auto from public.stores where id = v_store;
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and coalesce(i.price_override, p.price) >= 5000 order by p.name limit 1;
  update public.stores set auto_assign_riders = false where id = v_store;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5)), 'cod', null, 0, null)->>'order_id')::uuid;
  perform public.advance_order(v_o, 'accepted', null, null);
  perform public.advance_order(v_o, 'packing', null, null);
  -- Given to a rider by the fixed rule, whose offer has run out: the offer run's next job.
  update public.orders set rider_id = v_rider where id = v_o;
  insert into public.rider_offers (order_id, rider_id, offered_at, expires_at) values (v_o, v_rider, now() - interval '3 minutes', now() - interval '1 minute');
  insert into fxr values (v_o, v_store, v_auto);
end $$;

do $$
declare
  v_o uuid := (select order_id from fxr);
  v_b uuid := (select id from public.profiles where phone = '919999900013');
  c text := format('host=127.0.0.1 port=%s dbname=%s user=postgres password=postgres', current_setting('port'), current_database());
  e_staff text;
  e_run text;
begin
  perform extensions.dblink_connect('fxr_staff', c);
  perform extensions.dblink_connect('fxr_run', c);
  -- Staff starts giving the order another rider by hand (or the rider presses Decline): the order's row first.
  perform extensions.dblink_exec('fxr_staff', 'begin');
  perform x.id from extensions.dblink('fxr_staff', format('select id from public.orders where id = %L for update', v_o)) as x(id uuid);
  -- The offer run starts meanwhile (the job every minute).
  perform extensions.dblink_send_query('fxr_run', 'select public.run_rider_offer_jobs()::text');
  perform pg_sleep(0.5);
  -- The staff member's update goes on: the trigger orders_close_offers closes the open offer.
  perform extensions.dblink_send_query('fxr_staff', format('update public.orders set rider_id = %L where id = %L', v_b, v_o));
  perform pg_sleep(2);  -- past deadlock_timeout (1 s): a deadlock would have failed one of the two by now
  begin
    perform x.t from extensions.dblink_get_result('fxr_staff') as x(t text);
  exception when others then e_staff := sqlerrm; end;
  perform x.t from extensions.dblink_get_result('fxr_staff') as x(t text);
  begin
    perform x.t from extensions.dblink_get_result('fxr_run') as x(t text);
  exception when others then e_run := sqlerrm; end;
  perform x.t from extensions.dblink_get_result('fxr_run') as x(t text);
  if e_staff is null then
    perform extensions.dblink_exec('fxr_staff', 'commit');
  end if;
  perform extensions.dblink_disconnect('fxr_staff');
  perform extensions.dblink_disconnect('fxr_run');
  if e_staff is not null or e_run is not null then
    raise exception 'the offer run and the staff member''s change failed each other: staff %, run %', e_staff, e_run;
  end if;
  if (select rider_id from public.orders where id = v_o) is distinct from v_b then raise exception 'the hand-given rider was lost'; end if;
  if exists (select 1 from public.rider_offers where order_id = v_o and status = 'offered') then raise exception 'the old offer stayed open'; end if;
end $$;

update public.orders set status = 'cancelled' where id = (select order_id from fxr);
update public.stores s set auto_assign_riders = r.auto_was from fxr r where s.id = r.store_id;
drop extension dblink;

-- 2. The rest, rolled back.
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_rider2 uuid := (select id from public.profiles where phone = '919999900013');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_last_night timestamptz := ((v_today - 1)::timestamp + interval '23 hours 30 minutes') at time zone 'Asia/Kolkata';
  v_p uuid;
  v_o uuid;
  v_sos uuid;
  v_h uuid;
  v_batch uuid;
  v jsonb;
  r record;
  v_err text;
  v_n integer;
  v_low_before integer;
begin
  perform set_config('ration.any_hours', 'on', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and coalesce(i.price_override, p.price) >= 5000 order by p.name limit 1;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5)), 'cod', null, 0, null)->>'order_id')::uuid;

  -- ------------------------------------------------------------------ R54. Emergency rings
  insert into public.rider_sos_alerts (rider_id, order_id, lat, lng, location_at) values (v_rider, v_o, 12.97, 77.6, now()) returning id into v_sos;
  v := public.console_alerts_to_ring();
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'kind' = 'sos' and (x->>'id')::uuid = v_sos and x->'details'->>'order_id' = v_o::text) then
    raise exception 'R54: the Emergency is not in the Console ring: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) x where x->>'kind' = 'sos') then
    raise exception 'R54: store staff should not get the riders'' Emergency (admins handle it)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_handle_sos(v_sos, 'Called the rider');
  if exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) x where (x->>'id')::uuid = v_sos) then
    raise exception 'R54: a handled Emergency still rings';
  end if;

  -- ------------------------------------------------------------------ R11. Cash after midnight
  -- ₹3,000 cash collected at 23:30 last night (India time), nothing handed over yet.
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 300000, 'captured', 'cash', v_rider2, v_last_night);
  perform set_config('request.jwt.claim.sub', v_rider2::text, true);
  v := public.rider_cash_today();
  if (v->>'cash_in_hand')::bigint <> 300000 or (v->>'carried')::bigint <> 300000 then
    raise exception 'R11: last night''s cash is gone from the rider''s In hand after midnight: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select * into r from public.cash_reconciliation(v_today, v_store) c where c.rider_id = v_rider2;
  if r.rider_id is null or r.cash_carried <> 300000 or r.cash_due <> 300000 then
    raise exception 'R11: today''s cash sheet does not carry last night''s cash: %', to_jsonb(r);
  end if;

  -- ------------------------------------------------------------------ R12. Handovers checked and corrected
  begin
    perform public.staff_record_handover(v_store, v_rider2, 3000000, 'typo');
    raise exception 'R12: a handover above what the rider holds was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'MORE_THAN_HELD:300000' then raise; end if;
  end;
  v_h := public.staff_record_handover(v_store, v_rider2, 250000, 'Morning handover');
  select * into r from public.cash_reconciliation(v_today, v_store) c where c.rider_id = v_rider2;
  if r.cash_due <> 50000 then raise exception 'R12: still due after the handover: %', to_jsonb(r); end if;
  -- Corrected only by an admin, only with a reason, logged under the admin.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_correct_handover(v_h, 300000, 'Counted again');
    raise exception 'R12: store staff corrected a handover';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_correct_handover(v_h, 300000, '  ');
    raise exception 'R12: a correction without a reason was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'REASON_REQUIRED' then raise; end if;
  end;
  begin
    perform public.admin_correct_handover(v_h, 400000, 'Counted again');
    raise exception 'R12: a correction above what the rider holds was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err not like 'MORE_THAN_HELD:%' then raise; end if;
  end;
  perform public.admin_correct_handover(v_h, 300000, 'Counted again: it was 3,000');
  if (select amount from public.cash_handovers where id = v_h) <> 300000
     or not exists (select 1 from public.cash_handover_corrections c where c.handover_id = v_h and c.old_amount = 250000 and c.new_amount = 300000
                      and c.corrected_by = v_admin and c.reason like 'Counted again%') then
    raise exception 'R12: the correction was not made or not logged under the admin';
  end if;
  v := public.staff_cash_handovers(v_today, v_rider2, v_store);
  if jsonb_array_length(v) <> 1 or jsonb_array_length(v->0->'corrections') <> 1 then raise exception 'R12: handovers list wrong: %', v; end if;
  select * into r from public.cash_reconciliation(v_today, v_store) c where c.rider_id = v_rider2;
  if r.cash_due <> 0 then raise exception 'R12: still due after the correction: %', to_jsonb(r); end if;
  perform set_config('request.jwt.claim.sub', v_rider2::text, true);
  if (public.rider_cash_today()->>'cash_in_hand')::bigint <> 0 then raise exception 'R11: In hand after handing it all over: %', public.rider_cash_today(); end if;

  -- ------------------------------------------------------------------ R13. Throw-out below what orders hold
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_p, 'intake', 2, 'fix-riders', null, null, false, 'FXR-1', v_today + 30);
  select id into v_batch from public.stock_batches where store_id = v_store and product_id = v_p and batch_code = 'FXR-1';
  -- Placed orders hold one more than the shelf has once both units go.
  update public.inventory set reserved = quantity - 1 where store_id = v_store and product_id = v_p;
  v := public.staff_throw_out(v_batch, 2, 'damaged');
  if (v->>'short_for_orders')::int <> 1 then raise exception 'R13: a throw-out below what orders hold said nothing: %', v; end if;

  -- ------------------------------------------------------------------ R14. Low stock lines by level
  v_low_before := (public.report_staff_dashboard_core(v_store, null, null)->>'low_stock')::int;
  -- An unlisted zero row (a default list's) is not a low stock line.
  update public.inventory set listed = false, quantity = 0, reserved = 0
   where store_id = v_store and product_id = (select i.product_id from public.inventory i where i.store_id = v_store and i.listed and i.product_id <> v_p
                                                  and i.quantity - i.reserved > 20 order by i.product_id limit 1);
  if not found then raise exception 'R14: test setup: no listed item with stock to unlist'; end if;
  if (public.report_staff_dashboard_core(v_store, null, null)->>'low_stock')::int <> v_low_before then
    raise exception 'R14: an unlisted row counted as a low stock line';
  end if;
  if v_low_before > (select count(*) from public.inventory where store_id = v_store and listed) then
    raise exception 'R14: more low stock lines (%) than listed items', v_low_before;
  end if;
  -- A listed item with 50 free and its own level of 60 is low; with its level at 10 it is not.
  insert into public.stock_levels (store_id, product_id, level, basis, lead_days, cover_days)
  values (v_store, v_p, 10, 'default', 1, 3)
  on conflict (store_id, product_id) do update set level = 10, override = null;
  update public.inventory set quantity = 50, reserved = 0 where store_id = v_store and product_id = v_p;
  v_n := (public.report_staff_dashboard_core(v_store, null, null)->>'low_stock')::int;
  update public.stock_levels set override = 60 where store_id = v_store and product_id = v_p;
  if (public.report_staff_dashboard_core(v_store, null, null)->>'low_stock')::int <> v_n + 1 then
    raise exception 'R14: an item below its own level is not counted';
  end if;

  -- ------------------------------------------------------------------ R16. Acknowledge kept on the server
  if public.staff_order_acks(array[v_o]) <> '{}'::uuid[] then raise exception 'R16: acknowledged before anyone did'; end if;
  if public.staff_ack_orders(array[v_o]) <> 1 then raise exception 'R16: the acknowledgement was not kept'; end if;
  if public.staff_order_acks(array[v_o]) <> array[v_o] or (select acked_by from public.order_acks where order_id = v_o) <> v_admin then
    raise exception 'R16: the acknowledgement is not on the server under the person';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.staff_ack_orders(array[v_o]);
    raise exception 'R16: a customer acknowledged an order';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;

  -- ------------------------------------------------------------------ R3. A push token on one account only
  insert into public.push_tokens (user_id, token, platform) values (v_user, 'ExponentPushToken[fix-riders]', 'android');
  -- Another account logs in on the same phone (as the app saves it: an upsert as that person).
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  execute 'set local role authenticated';
  insert into public.push_tokens (user_id, token, platform) values (v_other, 'ExponentPushToken[fix-riders]', 'android')
  on conflict (user_id, token) do update set updated_at = now();
  execute 'reset role';
  if (select array_agg(user_id) from public.push_tokens where token = 'ExponentPushToken[fix-riders]') <> array[v_other] then
    raise exception 'R3: the token stayed on the first account';
  end if;

  -- ------------------------------------------------------------------ r2. staff_assign_rider checks
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_assign_rider(v_o, v_rider);  -- placed: fine
  if (select rider_id from public.orders where id = v_o) <> v_rider then raise exception 'r2: assignment lost'; end if;
  -- A rider who delivers only for another store is refused.
  insert into public.store_members (user_id, store_id, role) values (v_rider2, (select id from public.stores where id <> v_store and kind = 'dark_store' limit 1), 'delivery');
  begin
    perform public.staff_assign_rider(v_o, v_rider2);
    raise exception 'r2: a rider of another store was given the order';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'RIDER_NOT_FOR_STORE' then raise; end if;
  end;
  update public.orders set status = 'picked_up' where id = v_o;
  begin
    perform public.staff_assign_rider(v_o, null);
    raise exception 'r2: the rider was taken off an order already picked up';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'ORDER_PICKED_UP' then raise; end if;
  end;

  -- ------------------------------------------------------------------ R22. No admin power before the second step
  if to_regclass('auth.mfa_factors') is null then
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, friendly_name text,
                                   factor_type text not null default 'totp', status text not null, created_at timestamptz not null default now());
  end if;
  delete from auth.mfa_factors where user_id = v_admin;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.is_admin() or public.is_owner() then raise exception 'R22: a phone-code session without an authenticator is an admin'; end if;
  if public.current_role() <> 'rider' then raise exception 'R22: it should keep only delivery work, got %', public.current_role(); end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not public.is_admin() then raise exception 'R22: an aal2 session lost admin'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  if not public.is_admin() then raise exception 'R22: a database-internal call lost admin'; end if;
  perform set_config('request.jwt.claims', '', true);
end $$;
rollback;
\echo ok fix-riders
