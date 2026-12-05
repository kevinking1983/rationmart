-- 0184 (review rv-customer, 5 Dec 2026 evening): a website sign-up that joins again in the app is told when a
-- store opens near the app's spot.
--
-- 0175 (waitlist build, point 132) tells only household sign-ups made in the app with a spot on the map, and the
-- website now tells its visitors "To be told when we open near you, join the list in the RationMart app". But a
-- number already on the list for that area (from the website, or from the app before 0175 asked for a spot) was
-- answered "already" by the app and left as it was: source 'web', no spot. The app said "You're already on the list",
-- and no store opening would ever tell that person. Now an app join of the same number and area, while it still
-- waits, moves that sign-up to the app (its source and the spot just chosen; the notification token as 0175).
-- The person ticked the app's own consent ("Send me one message when RationMart opens in my area") to get here.
-- A fixed rule, not AI.
--
-- Replaced (latest definition 0175): public.waitlist_join_open (same 14 arguments; only the "already" branch changes).

-- As 0175, with the app taking over a waiting sign-up of the same number and area (rv-customer).
create or replace function public.waitlist_join_open(p_name text, p_phone text, p_area text, p_lat double precision, p_lng double precision,
                                          p_pincode text, p_source text, p_device text, p_network text, p_consent boolean,
                                          p_business boolean default false, p_business_name text default null, p_business_type text default null,
                                          p_push_token text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_area text := regexp_replace(btrim(coalesce(p_area, '')), '\s+', ' ', 'g');
  v_pin text := nullif(regexp_replace(coalesce(p_pincode, ''), '\D', '', 'g'), '');
  v_device text := nullif(btrim(coalesce(p_device, '')), '');
  v_network text := nullif(btrim(coalesce(p_network, '')), '');
  v_business boolean := coalesce(p_business, false);
  v_bname text := case when coalesce(p_business, false) then nullif(left(regexp_replace(btrim(coalesce(p_business_name, '')), '\s+', ' ', 'g'), 120), '') end;
  v_btype text := case when coalesce(p_business, false) then nullif(btrim(coalesce(p_business_type, '')), '') end;
  -- waitlist build (0175): only an app sign-up of the household list is told by app notification.
  v_token text := case when p_source = 'app' and not coalesce(p_business, false) then nullif(btrim(coalesce(p_push_token, '')), '') end;
  v_phone text;
  v_hash text;
  v_settings public.waitlist_settings;
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
begin
  if p_source is null or p_source not in ('web', 'app') or v_device is null or char_length(v_device) not between 8 and 128
     or (v_network is not null and char_length(v_network) not between 8 and 128) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_name = '' then
    raise exception 'NAME_REQUIRED' using errcode = 'P0001';
  end if;
  -- 10 digits, or with 91 or 0 in front; the first of the 10 from 6 to 9 (real Indian mobiles).
  if length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  if v_digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  v_phone := '91' || v_digits;
  if v_area = '' or char_length(v_area) > 60 then
    raise exception 'AREA_REQUIRED' using errcode = 'P0001';
  end if;
  if v_bname is not null and char_length(v_bname) < 2 then
    v_bname := null;
  end if;
  if v_btype is not null and v_btype not in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other') then
    v_btype := null;
  end if;
  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    v_lat := null;
    v_lng := null;
  end if;
  -- waitlist build (0175, point 132): the place decides who is told, so the app asks for it (as it picks
  -- an address). The website stays minimal: its spot is optional (its sign-ups are never messaged).
  if p_source = 'app' and v_lat is null then
    raise exception 'SPOT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_token is not null and char_length(v_token) not between 10 and 300 then
    v_token := null;
  end if;
  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    v_pin := null;
  end if;
  -- A chosen place already served needs no list: by a store (the household list, never while Opening soon is
  -- on), or by a wholesale shop (the business list).
  if v_lat is not null and not v_business and ((public.find_serving_location('dark_store', v_lat, v_lng)).id is not null
                                               or (public.find_serving_location('godown', v_lat, v_lng)).id is not null) then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;
  if v_lat is not null and v_business and public.b2b_delivers_here(v_lat, v_lng) then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;

  -- One at a time per phone or computer and per address, so two quick tries cannot both slip under.
  perform pg_advisory_xact_lock(hashtextextended('open_waitlist:device:' || v_device, 0));
  if v_network is not null then
    perform pg_advisory_xact_lock(hashtextextended('open_waitlist:network:' || v_network, 0));
  end if;
  select * into v_settings from public.waitlist_settings where id;
  v_hash := core.phone_one_way(v_phone);
  -- A number tried before today from here does not count twice.
  if (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.device = v_device and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_device_day, 4)
     or (v_network is not null and (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.network = v_network and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_network_day, 20)) then
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'limited');
    -- Raised after the insert would undo it; the refusal is answered instead (the function says DAILY_LIMIT).
    return jsonb_build_object('status', 'limited');
  end if;

  if exists (select 1 from public.open_waitlist w where w.phone = v_phone and w.area_key = core.open_waitlist_area_key(v_area) and w.for_business = v_business) then
    -- waitlist build (0175): joined again with notifications now allowed: the newer token, while still waiting.
    if v_token is not null then
      update public.open_waitlist w set push_token = v_token
       where w.phone = v_phone and w.area_key = core.open_waitlist_area_key(v_area) and w.for_business = v_business and w.open_message is null;
    end if;
    -- rv-customer (0184): the same number and area joined in the app while still waiting (first on the website,
    -- whose form says to join in the app to be told, or in the app before a spot was asked): the sign-up
    -- becomes the app's, at the spot just chosen, so the store that opens there tells it. Without this it
    -- stayed a website sign-up without a spot, and the app's "You're already on the list" was never kept.
    if p_source = 'app' and not v_business then
      update public.open_waitlist w set source = 'app', lat = v_lat, lng = v_lng, pincode = coalesce(v_pin, w.pincode)
       where w.phone = v_phone and w.area_key = core.open_waitlist_area_key(v_area) and not w.for_business and w.open_message is null;
    end if;
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'already');
    return jsonb_build_object('status', 'already');
  end if;
  insert into public.open_waitlist (name, phone, area, lat, lng, pincode, source, for_business, business_name, business_type, push_token)
  values (v_name, v_phone, v_area, v_lat, v_lng, v_pin, p_source, v_business, v_bname, v_btype, v_token);
  insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'joined');
  return jsonb_build_object('status', 'joined');
end;
$$;

revoke execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text, text) to service_role;
