-- Runs after the other tests (smoke.sql's people, stores and addresses). The launch event (0051):
-- sign-up with the event code, a phone number added later, the ordering switch only the owner
-- passes, and the app versions. It all runs in one transaction, rolled back at the end.
\set ON_ERROR_STOP on
begin;

-- 1. Who may read and change what
do $$
declare
  v_role text;
  v_table text;
begin
  foreach v_table in array array['public.event_codes', 'public.event_signups', 'public.ordering_settings'] loop
    if not (select relrowsecurity from pg_class where oid = v_table::regclass) then
      raise exception '%: row rules must be on', v_table;
    end if;
    foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
      if has_table_privilege(v_role, v_table, 'select,insert,update,delete,truncate') then
        raise exception '% must not reach %', v_role, v_table;
      end if;
    end loop;
  end loop;
  foreach v_role in array array['anon', 'authenticated'] loop
    if not has_table_privilege(v_role, 'public.app_status', 'select') or has_table_privilege(v_role, 'public.app_status', 'insert,update,delete,truncate') then
      raise exception '% reads app_status and changes it only through app_status_set', v_role;
    end if;
    if not has_function_privilege(v_role, 'public.event_sign_up_state()', 'execute')
       or not has_function_privilege(v_role, 'public.ordering_settings_get()', 'execute')
       or not has_function_privilege(v_role, 'public.ordering_open()', 'execute') then
      raise exception '% reads the event state and the switch', v_role;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.ordering_settings_set(boolean)', 'execute')
     or has_function_privilege('anon', 'public.app_status_set(text, text, text, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.ordering_settings_set(boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_status_set(text, text, text, text, text)', 'execute') then
    raise exception 'the setters are for signed-in people (the owner, checked inside)';
  end if;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'public.ordering_check(uuid)', 'execute')
       or has_function_privilege(v_role, 'public.ordering_open_for(uuid)', 'execute')
       or has_function_privilege(v_role, 'public.event_sign_up()', 'execute')
       or has_function_privilege(v_role, 'public.profile_phone_confirmed()', 'execute') then
      raise exception '% must not run the internal event and switch functions', v_role;
    end if;
  end loop;
  raise notice 'grants OK';
end $$;

-- 2. Signing up with the event code
do $$
declare
  v_salt text := 'c0ffee';
  v_id uuid;
  v_guest uuid;
  v_second uuid;
  v_code uuid;
  v_profile public.profiles%rowtype;
  v_err text;
begin
  -- Phone sign-ups are untouched (no code, none active).
  insert into auth.users (phone) values ('919999900151') returning id into v_id;
  if (select phone from public.profiles where id = v_id) <> '919999900151' then raise exception 'phone sign-up changed'; end if;
  if public.event_sign_up_state() <> 'closed' then raise exception 'no active code: closed'; end if;

  -- No active code: no guest.
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "LAUNCH2026", "full_name": "Asha"}');
    raise exception 'expected EVENT_CODE_INVALID';
  exception when others then
    if sqlerrm <> 'EVENT_CODE_INVALID' then raise; end if;
  end;

  -- The code as the runner keeps it: a salted hash of the code in capitals, two seats.
  insert into public.event_codes (code_salt, code_hash, seats)
  values (v_salt, encode(sha256(convert_to(v_salt || 'LAUNCH2026', 'UTF8')), 'hex'), 2) returning id into v_code;
  if public.event_sign_up_state() <> 'open' then raise exception 'open expected'; end if;
  foreach v_err in array array['LAUNCH2025', ''] loop
    begin
      insert into auth.users (is_anonymous, raw_user_meta_data) values (true, jsonb_build_object('event_code', v_err, 'full_name', 'Asha'));
      raise exception 'expected EVENT_CODE_INVALID for "%"', v_err;
    exception when others then
      if sqlerrm <> 'EVENT_CODE_INVALID' then raise; end if;
    end;
  end loop;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"full_name": "Asha"}');
    raise exception 'expected EVENT_CODE_INVALID without a code';
  exception when others then
    if sqlerrm <> 'EVENT_CODE_INVALID' then raise; end if;
  end;
  if (select seats_used from public.event_codes where id = v_code) <> 0 then raise exception 'refused sign-ups took seats'; end if;

  -- Case and spaces do not matter; the plain code is not kept; the guest has a name and no phone.
  insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": " launch 2026", "full_name": "  Asha Rao "}') returning id into v_guest;
  if (select raw_user_meta_data from auth.users where id = v_guest) <> '{"full_name": "  Asha Rao "}'::jsonb then
    raise exception 'the event code must leave the sign-up data: %', (select raw_user_meta_data from auth.users where id = v_guest);
  end if;
  select * into v_profile from public.profiles where id = v_guest;
  if v_profile.full_name <> 'Asha Rao' or v_profile.phone is not null or v_profile.role <> 'customer' then
    raise exception 'guest profile wrong: % %', v_profile.full_name, v_profile.phone;
  end if;
  if (select event_code_id from public.event_signups where user_id = v_guest) <> v_code or (select seats_used from public.event_codes where id = v_code) <> 1 then
    raise exception 'the sign-up must be recorded and take a seat';
  end if;
  insert into auth.users (phone, is_anonymous, raw_user_meta_data) values ('', true, '{"event_code": "LAUNCH2026", "full_name": "Ravi"}') returning id into v_second;
  if (select phone from public.profiles where id = v_second) is not null then raise exception 'an empty phone is none'; end if;

  -- Full, and the state says so.
  if public.event_sign_up_state() <> 'full' then raise exception 'full expected'; end if;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "LAUNCH2026"}');
    raise exception 'expected EVENT_FULL';
  exception when others then
    if sqlerrm <> 'EVENT_FULL' then raise; end if;
  end;

  -- Outside the time window: closed (a wrong code still says only that the code is wrong).
  update public.event_codes set seats = 100, starts_at = now() + interval '1 day' where id = v_code;
  if public.event_sign_up_state() <> 'closed' then raise exception 'closed before the start'; end if;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "LAUNCH2026"}');
    raise exception 'expected EVENT_CLOSED';
  exception when others then
    if sqlerrm <> 'EVENT_CLOSED' then raise; end if;
  end;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "NOPE"}');
    raise exception 'expected EVENT_CODE_INVALID';
  exception when others then
    if sqlerrm <> 'EVENT_CODE_INVALID' then raise; end if;
  end;
  update public.event_codes set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = v_code;
  begin
    insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "LAUNCH2026"}');
    raise exception 'expected EVENT_CLOSED after the end';
  exception when others then
    if sqlerrm <> 'EVENT_CLOSED' then raise; end if;
  end;
  update public.event_codes set active = false, closed_at = now() where id = v_code;
  if public.event_sign_up_state() <> 'closed' then raise exception 'closed code: closed'; end if;

  -- A phone number verified later (a phone change) keeps the account and becomes the profile's.
  update auth.users set phone = '919999900152' where id = v_guest;
  if (select phone from public.profiles where id = v_guest) is not null then raise exception 'an unconfirmed phone must not count'; end if;
  update auth.users set phone_confirmed_at = now() where id = v_guest;
  if (select phone from public.profiles where id = v_guest) <> '919999900152' then raise exception 'confirmed phone not on the profile'; end if;
  raise notice 'event sign-up OK';
end $$;

-- 3. The ordering switch
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_admin uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_owner_addr uuid;
  v_product uuid;
  v jsonb;
  v_who uuid;
begin
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.quantity - i.reserved > 2 order by p.name limit 1);
  if not (public.ordering_settings_get()->>'customer_ordering_open')::boolean then raise exception 'ordering starts open'; end if;
  if not (select bool_and(is_open) from public.serving_locations(12.975, 77.60)) then raise exception 'stores online while open'; end if;

  -- Only the owner changes it.
  update public.profiles set role = 'admin' where id = v_admin;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.ordering_settings_set(false);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v := public.ordering_settings_set(false);
  if (v->>'customer_ordering_open')::boolean or (select updated_by from public.ordering_settings) <> v_owner then
    raise exception 'closing wrong: %', v;
  end if;

  -- Closed: offline in every store list, for customers, people not signed in and admins; online for the owner.
  foreach v_who in array array[v_user, null, v_admin] loop
    perform set_config('request.jwt.claim.sub', coalesce(v_who::text, ''), true);
    if (select count(*) from public.serving_locations(12.975, 77.60) where not is_open) <> 2
       or (select is_open from public.serving_store(12.975, 77.60))
       or (select is_open from public.find_serving_store(12.975, 77.60))
       or (select count(*) from public.b2b_retailers(12.975, 77.60)) = 0
       or exists (select 1 from public.b2b_retailers(12.975, 77.60) where is_open)
       or public.ordering_open() then
      raise exception 'stores must show offline to %', coalesce(v_who::text, 'someone not signed in');
    end if;
  end loop;
  -- (Store lists keep every store: people browse as before.)
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if not (select bool_and(is_open) from public.serving_locations(12.975, 77.60)) or not (select bool_and(is_open) from public.b2b_retailers(12.975, 77.60))
     or not public.ordering_open() then
    raise exception 'the owner sees stores online';
  end if;

  -- Nobody but the owner orders.
  begin
    perform public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
    raise exception 'expected ORDERING_PAUSED (place_order)';
  exception when others then
    if sqlerrm <> 'ORDERING_PAUSED' then raise; end if;
  end;
  begin
    perform public.b2b_place_order(v_user, v_shop, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
    raise exception 'expected ORDERING_PAUSED (b2b_place_order)';
  exception when others then
    if sqlerrm <> 'ORDERING_PAUSED' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.create_photo_request(v_store, v_addr, array[v_user::text || '/list.jpg'], null, 'cod', null);
    raise exception 'expected ORDERING_PAUSED (create_photo_request)';
  exception when others then
    if sqlerrm <> 'ORDERING_PAUSED' then raise; end if;
  end;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
    values (v_owner, '1 Owner Street', 'Bengaluru', 'KA', '560001', 12.9750, 77.6000) returning id into v_owner_addr;
  v := public.place_order(v_owner, v_store, v_owner_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
  if v->>'order_id' is null then raise exception 'the owner orders while closed: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_who := public.create_photo_request(v_store, v_owner_addr, array[v_owner::text || '/list.jpg'], null, 'cod', null);
  if v_who is null then raise exception 'the owner sends a photo list while closed'; end if;

  -- Open again: everyone orders as before.
  perform public.ordering_settings_set(true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if not (select bool_and(is_open) from public.serving_locations(12.975, 77.60)) then raise exception 'stores back online'; end if;
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
  if v->>'order_id' is null then raise exception 'ordering open again: %', v; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'ordering switch OK';
end $$;

-- 4. App versions
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_admin uuid := (select id from public.profiles where phone = '919999900098');
  v public.app_status;
  v_bad text[];
begin
  if (select count(*) from public.app_status where min_version is null and latest_version is null) <> 2 then raise exception 'customer and delivery, no check yet'; end if;
  execute 'set local role anon';
  if (select count(*) from public.app_status) <> 2 then raise exception 'anyone reads the app versions'; end if;
  begin
    update public.app_status set min_version = '9.9.9';
    raise exception 'expected permission denied (app_status)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.app_status_set('customer', '1.0.0', '1.1.0', 'https://example.com/ration.apk', null);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  foreach v_bad slice 1 in array array[
    array['rider', '1.0', '1.0', 'https://x.example', 'BAD_REQUEST'],
    array['customer', '1.0.0.1', '', 'https://x.example', 'BAD_VERSION'],
    array['customer', 'v1', '', 'https://x.example', 'BAD_VERSION'],
    array['customer', '1.10', '1.9', 'https://x.example', 'MIN_ABOVE_LATEST'],
    array['customer', '1.0', '', 'http://x.example', 'BAD_URL'],
    array['customer', '1.0', '', '', 'URL_REQUIRED']
  ] loop
    begin
      perform public.app_status_set(v_bad[1], v_bad[2], v_bad[3], v_bad[4], null);
      raise exception 'expected %', v_bad[5];
    exception when others then
      if sqlerrm <> v_bad[5] then raise exception 'expected %, got %', v_bad[5], sqlerrm; end if;
    end;
  end loop;
  v := public.app_status_set('delivery', ' 1.2 ', '1.10.0', 'https://ration.example/download', '  New maps. ');
  if v.min_version <> '1.2' or v.latest_version <> '1.10.0' or v.message <> 'New maps.' then raise exception 'set wrong: %', v; end if;
  v := public.app_status_set('delivery', '', '', '', '');
  if v.min_version is not null or v.update_url is not null or v.message is not null then raise exception 'empty clears: %', v; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'app versions OK';
end $$;

rollback;
