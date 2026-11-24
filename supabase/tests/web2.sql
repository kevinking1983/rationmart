-- Runs after the other tests (0095). The website build, everything rolled back:
-- A. "Get the app": the setting (off to start, on needs an https link, admins only, logged under the
--    admin), what visitors can read (on/off and the link only), download clicks counted for Reports.
-- B. A paused shop says when it is back: reopens_at from the pause, the hours and the holidays.
-- C. Cold-wait and road-map alerts to ring in the Console: who sees which, and seen ones stop.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_gd uuid := (select id from public.stores where code = 'GD01');
  v_store uuid;
  v jsonb;
  v_n integer;
  v_at timestamptz;
  v_until timestamptz;
  v_alert uuid;
  v_cold uuid;
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into v_store from public.stores where kind = 'dark_store' order by code limit 1;
  if v_admin is null or v_staff is null or v_partner is null or v_user is null or v_shop is null or v_gd is null or v_store is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;

  -- ------------------------------------------------------------------ A. Get the app
  -- Off to start: visitors see nothing.
  v := public.app_download_link();
  if (v->>'on')::boolean or v->>'link' is not null then raise exception 'app download should start off: %', v; end if;
  -- Customers cannot read or change it.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_update_app_download_settings(true, 'https://rationmart.in/download/ration.apk');
    raise exception 'a customer changed the app download setting';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_app_download_settings();
    raise exception 'a customer read the app download setting';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- Admins: https only, and on needs a link.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_update_app_download_settings(true, 'http://rationmart.in/app.apk');
    raise exception 'expected BAD_LINK for http';
  exception when others then
    if sqlerrm <> 'BAD_LINK' then raise; end if;
  end;
  begin
    perform public.admin_update_app_download_settings(true, 'https://rationmart.in/a b.apk');
    raise exception 'expected BAD_LINK for a space';
  exception when others then
    if sqlerrm <> 'BAD_LINK' then raise; end if;
  end;
  begin
    perform public.admin_update_app_download_settings(true, '  ');
    raise exception 'expected LINK_NEEDED';
  exception when others then
    if sqlerrm <> 'LINK_NEEDED' then raise; end if;
  end;
  -- A link kept while off is not shown to visitors.
  v := public.admin_update_app_download_settings(false, 'https://test.rationmart.in/download/ration.apk');
  if (v->>'is_on')::boolean or v->>'link' <> 'https://test.rationmart.in/download/ration.apk' then raise exception 'off with a link not saved: %', v; end if;
  v := public.app_download_link();
  if (v->>'on')::boolean or v->>'link' is not null then raise exception 'off: visitors should see no link: %', v; end if;
  v := public.admin_update_app_download_settings(true, ' https://test.rationmart.in/download/ration.apk ');
  if not (v->>'is_on')::boolean or v->>'link' <> 'https://test.rationmart.in/download/ration.apk' then raise exception 'on not saved: %', v; end if;
  -- Saving the same again logs nothing new; each change is logged under the admin.
  perform public.admin_update_app_download_settings(true, 'https://test.rationmart.in/download/ration.apk');
  select count(*) into v_n from public.admin_settings_log where setting = 'app_download' and admin_id = v_admin;
  if v_n <> 2 then raise exception 'expected 2 logged changes, got %', v_n; end if;
  if (select after->>'is_on' from public.admin_settings_log where setting = 'app_download' order by id desc limit 1) <> 'true'
     or (select before->>'is_on' from public.admin_settings_log where setting = 'app_download' order by id desc limit 1) <> 'false' then
    raise exception 'log before/after wrong';
  end if;
  if jsonb_array_length(public.admin_app_download_settings()->'log') <> 2 then raise exception 'settings page log missing'; end if;
  if (select updated_by from public.app_download_settings) is distinct from v_admin then raise exception 'updated_by not set'; end if;

  -- Visitors (no login): the link through the function only; the table and the admin functions are closed.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  execute 'set local role anon';
  v := public.app_download_link();
  if not (v->>'on')::boolean or v->>'link' <> 'https://test.rationmart.in/download/ration.apk' or (select count(*) from jsonb_object_keys(v)) <> 2 then
    raise exception 'visitors should see on and the link only: %', v;
  end if;
  begin
    perform 1 from public.app_download_settings;
    raise exception 'a visitor read the settings table';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.admin_settings_log;
    raise exception 'a visitor read the settings log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_update_app_download_settings(false, null);
    raise exception 'a visitor called the admin function';
  exception when insufficient_privilege then null;
  end;
  -- A download click is a usage event, from a visitor too.
  v_n := public.log_events('web2-test-session', 'web', '[{"event": "app_download", "payload": {"from": "popup", "device": "android"}}, {"event": "app_download", "payload": {"from": "top_bar"}}, {"event": "not_an_event"}]'::jsonb);
  if v_n <> 2 then raise exception 'expected 2 download events kept, got %', v_n; end if;
  -- Shop pause times are open to visitors (the website before login).
  perform 1 from public.store_open_states(array[v_shop]);
  execute 'reset role';
  perform set_config('request.jwt.claim.role', '', true);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_app_downloads(v_today - 1, v_today);
  if (v->>'clicks')::int < 2 or (v->>'visits')::int < 1 or (v->>'from_popup')::int < 1 or (v->>'from_top_bar')::int < 1 or jsonb_array_length(v->'days') < 1 then
    raise exception 'downloads not counted: %', v;
  end if;
  begin
    perform public.admin_app_downloads(v_today, v_today - 1);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_app_downloads(v_today, v_today);
    raise exception 'a customer read the downloads';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- ------------------------------------------------------------------ B. When a paused shop is back
  -- Hours 09:00 to 21:00, paused for the rest of the day: back tomorrow at 9:00 (India time).
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  update public.stores set is_open = true where id = v_shop and not is_open;
  delete from public.store_holidays where store_id = v_shop;
  perform public.partner_update_shop(v_shop, '{"opens_at": "09:00", "closes_at": "21:00"}');
  v_until := public.partner_pause_shop(v_shop, null);
  select reopens_at into v_at from public.store_open_states(array[v_shop]) where state = 'closed_now';
  if v_at is distinct from (((v_day + 1) + time '09:00') at time zone 'Asia/Kolkata') then
    raise exception 'rest-of-day pause: expected tomorrow 9:00, got % (until %)', v_at, v_until;
  end if;
  -- Tomorrow a holiday: the day after.
  perform public.partner_set_holiday(v_shop, v_day + 1, true, 'Festival');
  select reopens_at into v_at from public.store_open_states(array[v_shop]);
  if v_at is distinct from (((v_day + 2) + time '09:00') at time zone 'Asia/Kolkata') then
    raise exception 'holiday tomorrow: expected the day after at 9:00, got %', v_at;
  end if;
  perform public.partner_set_holiday(v_shop, v_day + 1, false);
  -- Open all day, paused 30 minutes: back when the pause ends.
  perform public.partner_resume_shop(v_shop);
  perform public.partner_update_shop(v_shop, '{"opens_at": "00:00", "closes_at": "00:00"}');
  v_until := public.partner_pause_shop(v_shop, 30);
  select reopens_at into v_at from public.store_open_states(array[v_shop]);
  if v_at is distinct from v_until then raise exception '30 minute pause: expected %, got %', v_until, v_at; end if;
  -- A pause that has run out counts as open (the timed job reopens it within a minute).
  update public.stores set paused_until = now() - interval '1 minute' where id = v_shop;
  if (select state from public.store_open_states(array[v_shop])) <> 'open' then raise exception 'a pause that ran out should count as open'; end if;
  perform public.partner_resume_shop(v_shop);
  -- Closed by hand (no pause) or by RATION: no time is known.
  update public.stores set is_open = false where id = v_store;
  if (select (state, reopens_at) from public.store_open_states(array[v_store])) is distinct from ('closed_now'::text, null::timestamptz) then
    raise exception 'closed by RATION should have no reopening time';
  end if;
  update public.stores set is_open = true where id = v_store;
  -- The helper: before opening it is later today; overnight hours; a holiday today.
  v_at := core.store_reopens_at(v_shop, now() + interval '2 days', '09:00', '21:00');
  if (v_at at time zone 'Asia/Kolkata')::time < '09:00' or (v_at at time zone 'Asia/Kolkata')::time >= '21:00' then raise exception 'outside the hours: %', v_at; end if;
  v_at := core.store_reopens_at(v_shop, (((v_day + 3) + time '05:00') at time zone 'Asia/Kolkata'), '09:00', '21:00');
  if v_at <> (((v_day + 3) + time '09:00') at time zone 'Asia/Kolkata') then raise exception 'before opening: expected 9:00 the same day, got %', v_at; end if;
  v_at := core.store_reopens_at(v_shop, (((v_day + 3) + time '23:30') at time zone 'Asia/Kolkata'), '09:00', '21:00');
  if v_at <> (((v_day + 4) + time '09:00') at time zone 'Asia/Kolkata') then raise exception 'after closing: expected 9:00 the next day, got %', v_at; end if;
  v_at := core.store_reopens_at(v_shop, (((v_day + 3) + time '03:00') at time zone 'Asia/Kolkata'), '18:00', '02:00');
  if v_at <> (((v_day + 3) + time '18:00') at time zone 'Asia/Kolkata') then raise exception 'overnight hours: expected 18:00, got %', v_at; end if;
  v_at := core.store_reopens_at(v_shop, (((v_day + 3) + time '01:00') at time zone 'Asia/Kolkata'), '18:00', '02:00');
  if v_at <> (((v_day + 3) + time '01:00') at time zone 'Asia/Kolkata') then raise exception 'overnight hours, still open: got %', v_at; end if;
  insert into public.store_holidays (store_id, day) values (v_shop, v_day + 3);
  v_at := core.store_reopens_at(v_shop, (((v_day + 3) + time '05:00') at time zone 'Asia/Kolkata'), '09:00', '21:00');
  if v_at <> (((v_day + 4) + time '09:00') at time zone 'Asia/Kolkata') then raise exception 'holiday: expected 9:00 the next day, got %', v_at; end if;

  -- ------------------------------------------------------------------ C. Alerts that ring
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff') on conflict do nothing;
  perform core.road_map_down(v_gd, now() + interval '1 day', 'off');
  v_alert := (select id from public.console_alerts where kind = 'road_map' and store_id = v_gd and closed_at is null);
  insert into public.console_alerts (kind, store_id, details)
  values ('cold_wait', v_store, jsonb_build_object('order_id', gen_random_uuid(), 'order_number', 'TEST', 'since', now(), 'cold', 'frozen'))
  returning id into v_cold;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.console_alerts_to_ring();
  if not exists (select 1 from jsonb_array_elements(v) e where (e->>'id')::uuid = v_alert and e->>'kind' = 'road_map')
     or not exists (select 1 from jsonb_array_elements(v) e where (e->>'id')::uuid = v_cold and e->>'store_code' is not null) then
    raise exception 'admins should ring both: %', v;
  end if;
  if exists (select 1 from jsonb_array_elements(v) e where e->>'kind' not in ('cold_wait', 'road_map')) then raise exception 'only the two kinds ring: %', v; end if;
  -- The road map rings again only after it went away and came back (same alert while it lasts).
  perform core.road_map_down(v_gd, now() + interval '1 day', 'down');
  if (select count(*) from jsonb_array_elements(public.console_alerts_to_ring()) e where e->>'kind' = 'road_map' and (e->>'store_id')::uuid = v_gd) <> 1 then
    raise exception 'one road-map alert per godown while it lasts';
  end if;
  -- Store staff: their location's cold waits, not the road map.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.console_alerts_to_ring();
  if not exists (select 1 from jsonb_array_elements(v) e where (e->>'id')::uuid = v_cold) or exists (select 1 from jsonb_array_elements(v) e where e->>'kind' = 'road_map') then
    raise exception 'staff should ring their cold waits only: %', v;
  end if;
  -- Seen: it stops ringing.
  perform public.console_alert_seen(v_cold);
  if exists (select 1 from jsonb_array_elements(public.console_alerts_to_ring()) e where (e->>'id')::uuid = v_cold) then raise exception 'a seen alert still rings'; end if;
  -- Customers: refused.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.console_alerts_to_ring();
    raise exception 'a customer read the Console alerts';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'web2: app download setting and clicks, shop reopening times, ringing alerts ok';
end $$;
rollback;
