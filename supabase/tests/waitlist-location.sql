-- Runs after the other tests. The waitlist build (0175, review point 132): "We're now open" sent by location
-- when a store opens.
-- A. Every app sign-up needs its spot on the map (SPOT_REQUIRED); the website's stays optional; the app's
--    notification token is kept with a household sign-up.
-- B. A store switched open tells every household app sign-up inside its area, once: not the website's, not
--    the ones outside, not the business list; switching it again tells nobody twice. Logged.
-- C. Without the SMS's DLT template ID the SMS part is skipped and logged; the app notification goes once
--    (claimed before it is sent) and its result is logged.
-- D. With the SMS text ready: a store added open tells its area at once; the SMS goes (0166/0170) and is logged.
-- E. While Opening soon is on, or customer ordering is closed, nobody is told; switching it off (or open) tells.
-- F. The household list is not queued by area name any more; the business list is. The Console shows the
--    sends; who may call what; the purge.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'accepted';
exception when others then
  return sqlerrm;
end;
$f$;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_a uuid;  -- inside, app, with a token
  v_b uuid;  -- inside, app, no token
  v_c uuid;  -- inside, website
  v_d uuid;  -- outside, app
  v_e uuid;  -- inside, app, business list
  v_f uuid;
  v_g uuid;
  v_h uuid;
  v_store uuid;
  v_store2 uuid;
  v_store3 uuid;
  v_batch jsonb;
  v_r jsonb;
  v_fn text;
begin
  if v_admin is null then
    raise exception 'test people missing (run after smoke.sql and the seeds)';
  end if;
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  delete from public.open_waitlist_log;
  delete from public.open_waitlist_sends;
  update public.opening_soon_settings set is_on = false, planned_areas = '{}';
  update public.ordering_settings set customer_ordering_open = true;
  update public.sms_messages set dlt_template_id = null where kind = 'waitlist_open';
  update public.waitlist_settings set per_device_day = 50, per_network_day = 1000;

  -- A. The spot -----------------------------------------------------------------------------------
  if pg_temp.refusal($q$select public.waitlist_join_open('Asha', '9876511001', 'Hilltop', null, null, null, 'app', 'install-loc-0001', null, true)$q$) <> 'SPOT_REQUIRED' then
    raise exception 'an app sign-up without its spot was taken';
  end if;
  if pg_temp.refusal($q$select public.waitlist_join_open('Asha', '9876511001', 'Hilltop', null, null, null, 'app', 'install-loc-0001', null, true, true, null, null)$q$) <> 'SPOT_REQUIRED' then
    raise exception 'an app business sign-up without its spot was taken';
  end if;
  -- Inside the store-to-be (50.0, 10.0; 3 km): Asha with notifications, Babu without, Chitra on the website,
  -- Esha on the business list; Dev 11 km away.
  perform public.waitlist_join_open('Asha', '9876511001', 'Hilltop', 50.001, 10.001, null, 'app', 'install-loc-0001', null, true, false, null, null, 'ExponentPushToken[asha-0001]');
  perform public.waitlist_join_open('Babu', '9876511002', 'Hill top', 50.002, 9.999, null, 'app', 'install-loc-0002', null, true);
  perform public.waitlist_join_open('Chitra', '9876511003', 'Hilltop', 50.0, 10.0, null, 'web', 'browser-loc-0003', null, true);
  perform public.waitlist_join_open('Chitra', '9876511003', 'Hilltop town', null, null, null, 'web', 'browser-loc-0003', null, true);
  perform public.waitlist_join_open('Dev', '9876511004', 'Hilltop', 50.1, 10.1, null, 'app', 'install-loc-0004', null, true, false, null, null, 'ExponentPushToken[dev-0004]');
  perform public.waitlist_join_open('Esha', '9876511005', 'Hilltop', 50.0, 10.0, null, 'app', 'install-loc-0005', null, true, true, 'Esha Tiffins', 'tiffin', 'ExponentPushToken[esha-0005]');
  select id into v_a from public.open_waitlist where phone = '919876511001';
  select id into v_b from public.open_waitlist where phone = '919876511002';
  select id into v_c from public.open_waitlist where phone = '919876511003' and lat is not null;
  select id into v_d from public.open_waitlist where phone = '919876511004';
  select id into v_e from public.open_waitlist where phone = '919876511005';
  if (select push_token from public.open_waitlist where id = v_a) <> 'ExponentPushToken[asha-0001]'
     or (select push_token from public.open_waitlist where id = v_b) is not null
     or (select push_token from public.open_waitlist where id = v_e) is not null then
    raise exception 'the notification token: kept for the household app sign-up only';
  end if;
  -- Joining again with notifications now allowed keeps the newer token.
  if public.waitlist_join_open('Babu', '9876511002', 'Hill top', 50.002, 9.999, null, 'app', 'install-loc-0002', null, true, false, null, null, 'ExponentPushToken[babu-new]')->>'status' <> 'already'
     or (select push_token from public.open_waitlist where id = v_b) <> 'ExponentPushToken[babu-new]' then
    raise exception 'a later token was not kept';
  end if;
  update public.open_waitlist set push_token = null where id = v_b;

  -- B. A store switched open tells its area, once ------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, is_open) values ('Hilltop store', 'WLLOC1', 'H', 50.0, 10.0, 3000, false) returning id into v_store;
  if exists (select 1 from public.open_waitlist where open_message is not null) then raise exception 'a closed store told its area'; end if;
  perform public.admin_open_store(v_store);
  if (select array_agg(id order by phone) from public.open_waitlist where open_store_id = v_store) <> array[v_a, v_b] then
    raise exception 'told: % (only the app sign-ups inside, household list)', (select jsonb_agg(jsonb_build_object('name', name, 'source', source, 'business', for_business)) from public.open_waitlist where open_store_id is not null);
  end if;
  if exists (select 1 from public.open_waitlist where id in (v_c, v_d, v_e) and (open_message is not null or open_store_id is not null)) then
    raise exception 'the website, an outside spot or the business list was told';
  end if;
  if (select count(*) from public.open_waitlist_log where action = 'told' and area = 'Hilltop store' and count = 2 and admin_id = v_admin) <> 1 then
    raise exception 'the telling is not logged: %', (select jsonb_agg(l) from public.open_waitlist_log l);
  end if;
  perform public.admin_close_store(v_store, 'rain');
  perform public.admin_open_store(v_store);
  update public.stores set service_radius_m = 20000 where id = v_store;
  if (select count(*) from public.open_waitlist_log where action = 'told') <> 2 then raise exception 'the wider radius should tell Dev, and nobody twice'; end if;
  if (select open_store_id from public.open_waitlist where id = v_d) <> v_store
     or (select count(*) from public.open_waitlist where open_store_id is not null) <> 3 then
    raise exception 'told twice, or Dev not told';
  end if;
  update public.stores set service_radius_m = 3000 where id = v_store;
  if (select count(*) from public.open_waitlist_log where action = 'told') <> 2 then raise exception 'told again'; end if;

  -- C. The SMS text not ready: skipped and logged; the app notification once, logged -----------------
  if exists (select 1 from public.open_waitlist where open_store_id is not null and not sms_skipped) then raise exception 'the SMS was not skipped'; end if;
  if (select count(*) from public.open_waitlist_sends where channel = 'sms' and list = 'household' and result like 'skipped:%' and store_id = v_store) <> 3 then
    raise exception 'the skipped SMS are not logged: %', (select jsonb_agg(s) from public.open_waitlist_sends s);
  end if;
  if (select push_state from public.open_waitlist where id = v_b) <> 'no_app' or (select open_message from public.open_waitlist where id = v_b) <> 'sent'
     or not exists (select 1 from public.open_waitlist_sends where signup_ids = array[v_b] and channel = 'app' and result like 'not sent:%' and phone_end = '1002') then
    raise exception 'Babu (no token, no SMS) should be done and logged';
  end if;
  if (select open_message from public.open_waitlist where id = v_a) <> 'queued' or (select push_state from public.open_waitlist where id = v_a) is not null then
    raise exception 'Asha''s notification should wait for the timed job';
  end if;
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'an SMS went without its text ready'; end if;
  update public.sms_messages set dlt_template_id = '1107170000000000175' where kind = 'waitlist_open';
  update public.sms_settings set sender_id = 'RATNMT';
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'a skipped SMS went later'; end if;
  v_batch := core.open_waitlist_push_due(50);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 2 or not v_batch @> jsonb_build_array(jsonb_build_object('id', v_a, 'token', 'ExponentPushToken[asha-0001]')) then
    raise exception 'push batch: %', v_batch;
  end if;
  if core.open_waitlist_push_due(50) is not null then raise exception 'a notification claimed twice'; end if;
  if public.open_waitlist_push_sent(jsonb_build_array(jsonb_build_object('id', v_a, 'result', 'sent'), jsonb_build_object('id', v_d, 'result', 'not reached: DeviceNotRegistered'))) <> 1 then
    raise exception 'the notification results';
  end if;
  if (select push_state || '/' || open_message from public.open_waitlist where id = v_a) <> 'sent/sent'
     or (select push_state from public.open_waitlist where id = v_d) <> 'not_reached'
     or (select count(*) from public.open_waitlist_sends where channel = 'app' and signup_ids && array[v_a, v_d]) <> 2 then
    raise exception 'the notification results not recorded or not logged';
  end if;
  if public.open_waitlist_push_sent(jsonb_build_array(jsonb_build_object('id', v_a, 'result', 'sent'))) <> 0 then raise exception 'reported twice'; end if;

  -- D. A store added open, with the SMS text ready ---------------------------------------------------
  perform public.waitlist_join_open('Farah', '9876511006', 'Riverside', 51.0, 11.0, null, 'app', 'install-loc-0006', null, true, false, null, null, 'ExponentPushToken[farah-0006]');
  select id into v_f from public.open_waitlist where phone = '919876511006';
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Riverside store', 'WLLOC2', 'R', 51.0, 11.0, 3000) returning id into v_store2;
  if (select open_store_id from public.open_waitlist where id = v_f) is distinct from v_store2 or (select sms_skipped from public.open_waitlist where id = v_f) then
    raise exception 'a store added open did not tell Farah, or skipped her SMS';
  end if;
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 1 or v_batch->0->>'phone' <> '919876511006' then raise exception 'SMS batch: %', v_batch; end if;
  perform public.open_waitlist_sms_sent(jsonb_build_array(jsonb_build_object('ids', v_batch->0->'ids', 'result', 'sent')));
  if (select open_message from public.open_waitlist where id = v_f) <> 'sent'
     or not exists (select 1 from public.open_waitlist_sends where channel = 'sms' and result = 'sent' and signup_ids = array[v_f] and store_id = v_store2 and phone_end = '1006') then
    raise exception 'Farah''s SMS not recorded or not logged';
  end if;

  -- E. Opening soon and the ordering switch ------------------------------------------------------------
  update public.opening_soon_settings set is_on = true;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Lakeside store', 'WLLOC3', 'L', 52.0, 12.0, 3000) returning id into v_store3;
  -- (Joined as the waitlist-join function does, with no login: the test admin is the company owner, who sees stores early.)
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.waitlist_join_open('Gita', '9876511007', 'Lakeside', 52.0, 12.0, null, 'app', 'install-loc-0007', null, true);
  select id into v_g from public.open_waitlist where phone = '919876511007';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_close_store(v_store3, 'rain');
  perform public.admin_open_store(v_store3);
  if (select open_message from public.open_waitlist where id = v_g) is not null then raise exception 'told while Opening soon is on'; end if;
  update public.opening_soon_settings set is_on = false;
  if (select open_store_id from public.open_waitlist where id = v_g) is distinct from v_store3 then raise exception 'Opening soon switched off did not tell Gita'; end if;
  update public.ordering_settings set customer_ordering_open = false;
  insert into public.open_waitlist (name, phone, area, lat, lng, source) values ('Hari', '919876511008', 'Lakeside', 52.001, 12.001, 'app') returning id into v_h;
  perform public.admin_close_store(v_store3, 'rain');
  perform public.admin_open_store(v_store3);
  if (select open_message from public.open_waitlist where id = v_h) is not null then raise exception 'told while customer ordering is closed'; end if;
  update public.ordering_settings set customer_ordering_open = true;
  if (select open_store_id from public.open_waitlist where id = v_h) is distinct from v_store3 then raise exception 'ordering opened did not tell Hari'; end if;

  -- F. By location only; the Console; who may call what; the purge -------------------------------------
  if pg_temp.refusal($q$select public.admin_open_waitlist_queue('Hilltop')$q$) <> 'BY_LOCATION' then raise exception 'queued the household list by its area name'; end if;
  if public.admin_open_waitlist_queue('Hilltop', true) <> 1 or (select open_message from public.open_waitlist where id = v_e) <> 'queued' then
    raise exception 'the business list is still queued by hand';
  end if;
  v_r := public.admin_open_waitlist();
  if jsonb_array_length(v_r->'sends') < 7 or not (v_r->>'sms_ready')::boolean
     or (select s->>'store_name' from jsonb_array_elements(v_r->'signups') s where s->>'id' = v_d::text) <> 'Hilltop store'
     or (select (s->>'app_token')::boolean from jsonb_array_elements(v_r->'signups') s where s->>'id' = v_a::text) is not true
     or v_r::text like '%ExponentPushToken%' then
    raise exception 'the Console view: %', v_r - 'signups' - 'areas';
  end if;
  foreach v_fn in array array['core.waitlist_tell_open(uuid)', 'core.waitlist_store_open(public.stores)', 'core.open_waitlist_push_due(integer)',
                               'public.open_waitlist_push_sent(jsonb)', 'public.run_open_waitlist_sms()'] loop
    if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception '% is open to the apps', v_fn;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.open_waitlist_push_sent(jsonb)', 'execute') then raise exception 'notify-order cannot report back'; end if;
  if has_table_privilege('authenticated', 'public.open_waitlist_sends', 'select') or has_table_privilege('anon', 'public.open_waitlist_sends', 'select') then
    raise exception 'the send log is readable from the apps';
  end if;
  update public.open_waitlist_sends set at = now() - interval '13 months' where signup_ids = array[v_b];
  perform public.purge_open_waitlist();
  if exists (select 1 from public.open_waitlist_sends where signup_ids = array[v_b]) or not exists (select 1 from public.open_waitlist_sends) then
    raise exception 'the purge should delete only sends older than the months';
  end if;
  if exists (select 1 from public.open_waitlist where id in (v_a, v_b, v_f)) or not exists (select 1 from public.open_waitlist where id = v_c) then
    raise exception 'the purge: told sign-ups go, waiting ones stay';
  end if;
  raise notice 'waitlist-location: ok';
end $$;
rollback;
