-- Runs after the other tests. The waitlist without a login (0139, waitlist build):
-- A. Only the service key (the waitlist-join function) joins; visitors and customers are refused.
-- B. Name, a real Indian mobile (10 digits from 6 to 9), an area and the tick are needed.
-- C. Each number once per area ("already"), however the area is typed.
-- D. The daily limits: different numbers per phone or computer, and per internet address, a setting;
--    a number already counted today is not counted twice; yesterday's tries do not count.
-- E. A place a store serves needs no list (but everywhere waits while Opening soon is on).
-- F. The Console: admins only; the limits saved and logged; each area with its counts (planned
--    areas at 0); "We're now open" queued once per number, logged under the admin; a number removed
--    on request with its tries; the purge deletes sent sign-ups and old tries.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_central public.stores%rowtype := (select s from public.stores s where s.code = 'RC01');
  v_sig text := 'public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text)';  -- b2border (0151): with the Business tag
  v_r jsonb;
  v_n integer;
  v_msg text;
  v_bad record;
begin
  if v_admin is null or v_customer is null or v_central.id is null then
    raise exception 'test people or the seed store missing (run after smoke.sql and the seeds)';
  end if;
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  delete from public.open_waitlist_log;
  update public.waitlist_settings set per_device_day = 4, per_network_day = 20;
  update public.opening_soon_settings set is_on = false, planned_areas = array['Kondapur', 'Gachibowli'];

  -- A. Grants
  if has_function_privilege('anon', v_sig, 'execute') or has_function_privilege('authenticated', v_sig, 'execute') then
    raise exception 'waitlist_join_open is open to visitors or customers';
  end if;
  if not has_function_privilege('service_role', v_sig, 'execute') then
    raise exception 'the waitlist-join function (service key) cannot join';
  end if;
  foreach v_msg in array array['public.admin_open_waitlist()', 'public.admin_set_waitlist_limits(integer, integer)',
                                'public.admin_open_waitlist_queue(text, boolean)', 'public.admin_open_waitlist_remove(text)',
                                'public.admin_open_waitlist_delete(uuid)'] loop
    if has_function_privilege('anon', v_msg, 'execute') then
      raise exception '% is open without a login', v_msg;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.purge_open_waitlist()', 'execute') or has_function_privilege('authenticated', 'public.purge_open_waitlist()', 'execute') then
    raise exception 'purge_open_waitlist is open';
  end if;
  if has_table_privilege('anon', 'public.open_waitlist', 'select') or has_table_privilege('authenticated', 'public.open_waitlist', 'select')
     or has_table_privilege('authenticated', 'public.open_waitlist_tries', 'select') or has_table_privilege('authenticated', 'public.waitlist_settings', 'update') then
    raise exception 'the waitlist tables are readable or writable from the apps';
  end if;

  -- B. What is needed
  for v_bad in select * from (values
      ('Ravi', '9876543210', 'Kondapur', 'web', 'device-aaaa', false, 'CONSENT_REQUIRED'),
      ('  ', '9876543210', 'Kondapur', 'web', 'device-aaaa', true, 'NAME_REQUIRED'),
      ('Ravi', '5876543210', 'Kondapur', 'web', 'device-aaaa', true, 'INVALID_PHONE'),
      ('Ravi', '987654321', 'Kondapur', 'web', 'device-aaaa', true, 'INVALID_PHONE'),
      ('Ravi', '98765432100', 'Kondapur', 'web', 'device-aaaa', true, 'INVALID_PHONE'),
      ('Ravi', 'abc', 'Kondapur', 'web', 'device-aaaa', true, 'INVALID_PHONE'),
      ('Ravi', '9876543210', '   ', 'web', 'device-aaaa', true, 'AREA_REQUIRED'),
      ('Ravi', '9876543210', repeat('a', 61), 'web', 'device-aaaa', true, 'AREA_REQUIRED'),
      ('Ravi', '9876543210', 'Kondapur', 'sms', 'device-aaaa', true, 'BAD_REQUEST'),
      ('Ravi', '9876543210', 'Kondapur', 'web', 'short', true, 'BAD_REQUEST'),
      ('Ravi', '9876543210', 'Kondapur', 'app', null, true, 'BAD_REQUEST')) b(name, phone, area, source, device, consent, code) loop
    begin
      perform public.waitlist_join_open(v_bad.name, v_bad.phone, v_bad.area, null, null, null, v_bad.source, v_bad.device, 'net-1111', v_bad.consent);
      raise exception 'accepted % / % / %', v_bad.name, v_bad.phone, v_bad.area;
    exception when others then
      if sqlerrm <> v_bad.code then raise exception '% / % / %: % (expected %)', v_bad.name, v_bad.phone, v_bad.area, sqlerrm, v_bad.code; end if;
    end;
  end loop;
  if exists (select 1 from public.open_waitlist) or exists (select 1 from public.open_waitlist_tries) then
    raise exception 'a refused join left something behind';
  end if;

  -- C. Joining, once per area; +91, 0 and spaces in front are fine; the number is kept as 91 and 10 digits.
  v_r := public.waitlist_join_open('  Ravi   Kumar ', '+91 98765 43210', ' Kondapur ', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'first join: %', v_r; end if;
  if (select name || '|' || phone || '|' || area || '|' || source from public.open_waitlist) <> 'Ravi Kumar|919876543210|Kondapur|web' then
    raise exception 'stored as %', (select to_jsonb(w) from public.open_waitlist w);
  end if;
  v_r := public.waitlist_join_open('Ravi', '09876543210', 'KONDAPUR  ', null, null, null, 'app', 'device-bbbb', 'net-2222', true);
  if v_r->>'status' <> 'already' then raise exception 'the same number and area again: %', v_r; end if;
  v_r := public.waitlist_join_open('Ravi', '9876543210', 'Gachibowli', null, null, '500032', 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'the same number in another area: %', v_r; end if;
  if (select count(*) from public.open_waitlist) <> 2 or (select pincode from public.open_waitlist where area = 'Gachibowli') <> '500032' then
    raise exception 'two areas expected for the number';
  end if;

  -- D. The limit per phone or computer: 4 different numbers today (Ravi's counts once, for both areas).
  delete from public.open_waitlist_tries where device = 'device-bbbb';
  perform public.waitlist_join_open('Asha', '9000000001', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  perform public.waitlist_join_open('Bala', '9000000002', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  v_r := public.waitlist_join_open('Chitra', '9000000003', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'the 4th number from one computer: %', v_r; end if;
  v_r := public.waitlist_join_open('Dev', '9000000004', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'limited' then raise exception 'the 5th number from one computer should be turned away: %', v_r; end if;
  if exists (select 1 from public.open_waitlist where phone = '919000000004') then raise exception 'the 5th number was saved'; end if;
  -- A number counted today may still be added to another area from the same computer.
  v_r := public.waitlist_join_open('Asha', '9000000001', 'Madhapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'a number counted today, another area: %', v_r; end if;
  -- The turned-away try is recorded but does not count as a number.
  if (select count(*) from public.open_waitlist_tries where outcome = 'limited') <> 1 then raise exception 'the turned-away try is not recorded'; end if;
  -- The limit is the owner's setting.
  update public.waitlist_settings set per_device_day = 5;
  v_r := public.waitlist_join_open('Dev', '9000000004', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'with 5 a day, the 5th number: %', v_r; end if;
  update public.waitlist_settings set per_device_day = 4;
  -- Yesterday's tries (India day) do not count.
  update public.open_waitlist_tries set at = (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') - interval '1 minute'
   where device = 'device-aaaa';
  v_r := public.waitlist_join_open('Esha', '9000000005', 'Kondapur', null, null, null, 'web', 'device-aaaa', 'net-1111', true);
  if v_r->>'status' <> 'joined' then raise exception 'a new day starts from zero: %', v_r; end if;

  -- The limit per internet address: other phones, one address.
  delete from public.open_waitlist_tries;
  update public.waitlist_settings set per_network_day = 3;
  perform public.waitlist_join_open('F1', '9100000001', 'Kondapur', null, null, null, 'app', 'install-0001', 'net-3333', true);
  perform public.waitlist_join_open('F2', '9100000002', 'Kondapur', null, null, null, 'app', 'install-0002', 'net-3333', true);
  v_r := public.waitlist_join_open('F3', '9100000003', 'Kondapur', null, null, null, 'app', 'install-0003', 'net-3333', true);
  if v_r->>'status' <> 'joined' then raise exception 'the 3rd number from one address: %', v_r; end if;
  v_r := public.waitlist_join_open('F4', '9100000004', 'Kondapur', null, null, null, 'app', 'install-0004', 'net-3333', true);
  if v_r->>'status' <> 'limited' then raise exception 'the 4th number from one address should be turned away: %', v_r; end if;
  -- Another address is not affected; no address (unknown) is limited by the phone alone.
  v_r := public.waitlist_join_open('F4', '9100000004', 'Kondapur', null, null, null, 'app', 'install-0004', 'net-4444', true);
  if v_r->>'status' <> 'joined' then raise exception 'another address: %', v_r; end if;
  v_r := public.waitlist_join_open('F5', '9100000005', 'Kondapur', null, null, null, 'app', 'install-0005', null, true);
  if v_r->>'status' <> 'joined' then raise exception 'no address: %', v_r; end if;
  -- The tries hold no phone number and no address, only hashes.
  if exists (select 1 from public.open_waitlist_tries where phone_hash like '%9100000001%' or phone_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'a try holds the number itself';
  end if;
  update public.waitlist_settings set per_network_day = 20;

  -- E. A place a store serves needs no list; while Opening soon is on, every place waits.
  begin
    perform public.waitlist_join_open('G', '9200000001', 'Central', v_central.lat, v_central.lng, null, 'web', 'device-cccc', 'net-5555', true);
    raise exception 'joined for a place RATION Central serves';
  exception when others then
    if sqlerrm <> 'ALREADY_SERVED' then raise; end if;
  end;
  update public.opening_soon_settings set is_on = true;
  v_r := public.waitlist_join_open('G', '9200000001', 'Central', v_central.lat, v_central.lng, null, 'web', 'device-cccc', 'net-5555', true);
  if v_r->>'status' <> 'joined' then raise exception 'while opening soon, a served place: %', v_r; end if;
  update public.opening_soon_settings set is_on = false;

  -- F. The Console: admins only.
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_open_waitlist();
    raise exception 'a customer read the waitlist';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_set_waitlist_limits(10, 10);
    raise exception 'a customer changed the limits';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_open_waitlist_queue('Kondapur');
    raise exception 'a customer queued messages';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_open_waitlist_remove('9876543210');
    raise exception 'a customer removed a number';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_open_waitlist_delete((select id from public.open_waitlist limit 1));
    raise exception 'a customer deleted a sign-up';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  delete from public.admin_settings_log where setting = 'waitlist_open';
  begin
    perform public.admin_set_waitlist_limits(0, 20);
    raise exception 'a limit of 0 was saved';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.admin_set_waitlist_limits(6, 30);
  if (v_r->>'per_device_day')::int <> 6 or (v_r->>'per_network_day')::int <> 30 then raise exception 'limits saved as %', v_r; end if;
  perform public.admin_set_waitlist_limits(6, 30);
  if (select count(*) from public.admin_settings_log where setting = 'waitlist_open' and admin_id = v_admin) <> 1 then
    raise exception 'the limit change should be logged once under the admin: %', (select jsonb_agg(l) from public.admin_settings_log l where setting = 'waitlist_open');
  end if;

  v_r := public.admin_open_waitlist();
  if (v_r->>'per_device_day')::int <> 6 or jsonb_array_length(v_r->'signups') <> (select count(*) from public.open_waitlist) then
    raise exception 'the Console view: %', v_r - 'signups' - 'areas';
  end if;
  if (select (a->>'total')::int from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Kondapur') <> (select count(*) from public.open_waitlist where area_key = 'kondapur')
     or (select (a->>'planned')::boolean from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Kondapur') is not true
     or (select (a->>'planned')::boolean from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Madhapur') is not false then
    raise exception 'the counts per area: %', v_r->'areas';
  end if;
  -- A planned area nobody joined yet shows at 0 (Gachibowli has Ravi; add one more planned area).
  update public.opening_soon_settings set planned_areas = array['Kondapur', 'Gachibowli', 'Kukatpally'];
  v_r := public.admin_open_waitlist();
  if (select (a->>'total')::int from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Kukatpally') is distinct from 0 then
    raise exception 'a planned area with nobody should show 0: %', v_r->'areas';
  end if;
  if (v_r->'today'->>'limited')::int < 1 then raise exception 'turned away today: %', v_r->'today'; end if;

  -- "We're now open" for Kondapur: queued once per waiting number, logged under the admin.
  select count(*) into v_n from public.open_waitlist where area_key = 'kondapur';
  if public.admin_open_waitlist_queue('  kondapur ') <> v_n then raise exception 'not every Kondapur number was queued'; end if;
  if public.admin_open_waitlist_queue('Kondapur') <> 0 then raise exception 'a number was queued twice'; end if;
  if exists (select 1 from public.open_waitlist where area_key <> 'kondapur' and open_message is not null)
     or exists (select 1 from public.open_waitlist where area_key = 'kondapur' and (open_message <> 'queued' or open_queued_by <> v_admin)) then
    raise exception 'queued the wrong numbers';
  end if;
  if (select count(*) from public.open_waitlist_log where action = 'queued' and admin_id = v_admin and count = v_n) <> 1 then
    raise exception 'the queueing is not logged under the admin';
  end if;
  v_r := public.admin_open_waitlist();
  if (select (a->>'queued')::int from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Kondapur') <> v_n
     or (select (a->>'waiting')::int from jsonb_array_elements(v_r->'areas') a where a->>'area' = 'Kondapur') <> 0 then
    raise exception 'queued counts: %', v_r->'areas';
  end if;
  begin
    perform public.admin_open_waitlist_queue('   ');
    raise exception 'queued an empty area';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- Removed on request: every area of the number, and its tries; the log keeps the last 4 digits only.
  begin
    perform public.admin_open_waitlist_remove('12345');
    raise exception 'removed a non-number';
  exception when others then
    if sqlerrm <> 'INVALID_PHONE' then raise; end if;
  end;
  perform public.waitlist_join_open('Ravi', '9876543210', 'Kukatpally', null, null, null, 'web', 'device-dddd', 'net-6666', true);
  if public.admin_open_waitlist_remove('+91 98765 43210') <> 3 then raise exception 'Ravi waits for 3 areas'; end if;
  if exists (select 1 from public.open_waitlist where phone = '919876543210')
     or exists (select 1 from public.open_waitlist_tries where phone_hash = core.phone_one_way('919876543210')) then
    raise exception 'the number or its tries were left';
  end if;
  if not exists (select 1 from public.open_waitlist_log where action = 'removed' and phone_end = '3210' and count = 3 and admin_id = v_admin)
     or exists (select 1 from public.open_waitlist_log where phone_end like '%9876%') then
    raise exception 'the removal log';
  end if;

  -- Joined today > Delete: one sign-up (not real), logged with the area and the last 4 digits only.
  perform public.waitlist_join_open('Spam', '9300000001', 'Kondapur', null, null, null, 'web', 'device-eeee', 'net-7777', true);
  perform public.waitlist_join_open('Spam', '9300000001', 'Madhapur', null, null, null, 'web', 'device-eeee', 'net-7777', true);
  if public.admin_open_waitlist_delete((select id from public.open_waitlist where phone = '919300000001' and area = 'Kondapur')) <> 1 then
    raise exception 'the sign-up was not deleted';
  end if;
  if not exists (select 1 from public.open_waitlist where phone = '919300000001' and area = 'Madhapur')
     or exists (select 1 from public.open_waitlist where phone = '919300000001' and area = 'Kondapur') then
    raise exception 'Delete should take that one sign-up only';
  end if;
  if not exists (select 1 from public.open_waitlist_log where action = 'deleted' and area = 'Kondapur' and phone_end = '0001' and admin_id = v_admin) then
    raise exception 'the delete is not logged';
  end if;
  if public.admin_open_waitlist_delete(gen_random_uuid()) <> 0 then raise exception 'deleting a missing sign-up'; end if;

  -- The purge: a sent message's sign-up goes; tries older than two days go; the rest stay.
  update public.open_waitlist set open_message = 'sent', open_sent_at = now() where phone = '919000000001' and area_key = 'kondapur';
  update public.open_waitlist_tries set at = now() - interval '3 days' where device = 'install-0001';
  select count(*) into v_n from public.open_waitlist;
  perform public.purge_open_waitlist();
  if (select count(*) from public.open_waitlist) <> v_n - 1 or exists (select 1 from public.open_waitlist where open_message = 'sent') then
    raise exception 'the purge should delete exactly the sent sign-up';
  end if;
  if exists (select 1 from public.open_waitlist_tries where device = 'install-0001') or not exists (select 1 from public.open_waitlist_tries) then
    raise exception 'the purge should delete only tries older than two days';
  end if;
  -- Sign-ups older than the area waitlist's months go too.
  update public.open_waitlist set created_at = now() - interval '13 months' where phone = '919000000002';
  perform public.purge_housekeeping();
  if exists (select 1 from public.open_waitlist where phone = '919000000002') then raise exception 'an old sign-up was kept'; end if;
  -- A sent message needs its queue time; an unknown status is refused.
  begin
    update public.open_waitlist set open_message = 'sent', open_queued_at = null where phone = '919000000003';
    raise exception 'a sent message without a queue time was saved';
  exception when check_violation then null;
  end;

  raise notice 'waitlist: ok';
end $$;
rollback;
