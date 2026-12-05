-- Runs after the other tests. Review rv-customer (0184): a number on the waitlist from the website (or from the app
-- before 0175 asked for a spot) that joins again in the app is told when a store opens near the app's spot.
-- Before 0184 the app answered "already" and the sign-up stayed a website one without a spot: never told.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_web uuid;
  v_biz uuid;
  v_store uuid;
begin
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  delete from public.open_waitlist_sends;
  update public.opening_soon_settings set is_on = false, planned_areas = '{}';
  update public.ordering_settings set customer_ordering_open = true;
  update public.waitlist_settings set per_device_day = 50, per_network_day = 1000;

  -- Chitra joins on the website (no spot), then, as the website asks, in the app with her spot and notifications.
  perform public.waitlist_join_open('Chitra', '9876522003', 'Rv Hilltop', null, null, null, 'web', 'browser-rvc-0003', null, true);
  if public.waitlist_join_open('Chitra', '9876522003', 'Rv Hilltop', 60.001, 20.001, '500081', 'app', 'install-rvc-0003', null, true,
                               false, null, null, 'ExponentPushToken[chitra-rvc]')->>'status' <> 'already' then
    raise exception 'the second join is not "already"';
  end if;
  select id into v_web from public.open_waitlist where phone = '919876522003';
  if (select count(*) from public.open_waitlist where phone = '919876522003') <> 1 then
    raise exception 'one sign-up per number and area';
  end if;
  if (select (source, lat, lng, pincode, push_token) is distinct from ('app'::text, 60.001::double precision, 20.001::double precision, '500081'::text, 'ExponentPushToken[chitra-rvc]'::text)
        from public.open_waitlist where id = v_web) then
    raise exception 'the app join did not take over the website sign-up: %', (select row_to_json(w) from public.open_waitlist w where id = v_web);
  end if;
  -- Joining once more on the website changes nothing back.
  perform public.waitlist_join_open('Chitra', '9876522003', 'Rv Hilltop', null, null, null, 'web', 'browser-rvc-0003', null, true);
  if (select source from public.open_waitlist where id = v_web) <> 'app' or (select lat from public.open_waitlist where id = v_web) is null then
    raise exception 'a website join made the sign-up a website one again';
  end if;

  -- The business list is not touched by a household app join (and its own app join keeps it on the business list).
  perform public.waitlist_join_open('Esha', '9876522005', 'Rv Hilltop', null, null, null, 'web', 'browser-rvc-0005', null, true, true, 'Esha Tiffins', 'tiffin');
  select id into v_biz from public.open_waitlist where phone = '919876522005';
  perform public.waitlist_join_open('Esha', '9876522005', 'Rv Hilltop', 60.0, 20.0, null, 'app', 'install-rvc-0005', null, true, true, 'Esha Tiffins', 'tiffin');
  if (select source from public.open_waitlist where id = v_biz) <> 'web' then
    raise exception 'a business sign-up was changed by the household rule';
  end if;

  -- The store opens there: Chitra is told (app notification due), Esha (business list) is not.
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Rv Hilltop store', 'RVC184', 'H', 60.0, 20.0, 3000) returning id into v_store;
  if (select open_store_id from public.open_waitlist where id = v_web) is distinct from v_store then
    raise exception 'the store that opened near her spot did not tell her';
  end if;
  if (select open_message from public.open_waitlist where id = v_biz) is not null then
    raise exception 'the business list was told by location';
  end if;
  if not exists (select 1 from jsonb_array_elements(core.open_waitlist_push_due(50)) x where (x->>'id')::uuid = v_web and x->>'token' = 'ExponentPushToken[chitra-rvc]') then
    raise exception 'her app notification is not due';
  end if;

  -- A sign-up already told is left alone by a later app join.
  perform public.waitlist_join_open('Chitra', '9876522003', 'Rv Hilltop', 61.0, 21.0, null, 'app', 'install-rvc-0003', null, true);
  if (select lat from public.open_waitlist where id = v_web) <> 60.001 then
    raise exception 'a told sign-up was moved';
  end if;
  raise notice 'rv-customer: ok';
end $$;
rollback;
