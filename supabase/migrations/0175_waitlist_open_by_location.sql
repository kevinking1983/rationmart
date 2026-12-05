-- 0175 (build "waitlist", 5 Dec 2026): review point 132, "We're now open" sent by location when a store
-- opens. In the owner's words (docs/TODO.md): a map spot is required for every app sign-up; when a store is
-- switched open, every waitlist sign-up inside its radius or drawn area gets "We're now open" once,
-- automatically: an app notification and an SMS. Website-only sign-ups get nothing (the website stays
-- minimal, no SMS cost). Area names no longer decide who is told. A fixed rule, not AI; every send logged.
--
-- 1. Joining (waitlist_join_open): an app sign-up needs its spot on the map (SPOT_REQUIRED). The app may
--    send its notification token with it (only when the person allowed notifications); it is kept with the
--    sign-up for this one message and deleted with it. The website's form stays as it is (spot optional).
-- 2. The rule (core.waitlist_tell_open): a store is open to customers when it is a dark store or godown,
--    not the demo store, switched open, Opening soon is off and customer ordering is open. Whenever that
--    becomes true, or an open store's place, radius or drawn area changes, every household sign-up made in
--    the app that waits, has a spot, and lies inside the store's area (location_serves, as
--    find_serving_location) is marked told for that store, once (the mark is the "never twice"). Triggers
--    on stores, opening_soon_settings and ordering_settings call it; nothing else does.
--    - The app notification goes from the timed job (every minute, ration-waitlist-sms) through
--      notify-order (WAITLIST_PUSH), once: claimed as "sending" before it goes, so it is never sent twice.
--      A sign-up without a token is logged "not sent".
--    - The SMS ("We're now open", Console > Settings > SMS messages) goes the way 0166/0170 send it, once
--      per number. If, when the store opens, its DLT template ID or the sender ID is missing, the SMS part
--      of those sign-ups is skipped and logged (it is not sent later).
-- 3. The household list is no longer queued by area name (admin_open_waitlist_queue refuses it:
--    BY_LOCATION). The business list ("Business delivery is open") is queued by hand as before.
-- 4. Every send is logged (open_waitlist_sends: which sign-ups, which store, app or SMS, what happened,
--    the number's last 4 digits only); the Console's Area waitlist shows it.
--
-- New: open_waitlist_sends; open_waitlist columns open_store_id, push_token, push_state, sms_skipped;
-- core.waitlist_store_open, core.waitlist_tell_open, core.open_waitlist_push_due,
-- public.open_waitlist_push_sent; trigger functions core.stores_waitlist_tell and core.opening_soon_waitlist_tell
-- (also for the ordering switch) and their triggers stores_waitlist_tell, opening_soon_waitlist_tell, ordering_waitlist_tell.
-- Replaced (latest definitions): waitlist_join_open (0151; dropped and made again with p_push_token),
-- admin_open_waitlist (0151), admin_open_waitlist_queue (0151), core.open_waitlist_sms_due (0170),
-- open_waitlist_sms_sent (0170), run_open_waitlist_sms (0166), purge_open_waitlist (0139).
-- Altered: open_waitlist (four columns), open_waitlist_log (the action check: 'told').

-- ---------------------------------------------------------------------------------------------
-- 1. The sign-ups and the send log
-- ---------------------------------------------------------------------------------------------
alter table public.open_waitlist
  -- The store whose opening told this sign-up (set once, by the rule).
  add column open_store_id uuid references public.stores (id) on delete set null,
  -- The app's notification token, given at joining when the person allowed notifications.
  add column push_token text check (push_token is null or char_length(push_token) between 10 and 300),
  -- The app notification: sending (claimed), sent, not_reached (the phone did not take it), no_app (no token).
  add column push_state text check (push_state in ('sending', 'sent', 'not_reached', 'no_app')),
  -- The SMS part was skipped: no DLT template ID or sender ID when the store opened.
  add column sms_skipped boolean not null default false;
comment on column public.open_waitlist.push_token is 'waitlist build (0175): the app''s notification token for the one "We''re now open" message; deleted with the sign-up.';

alter table public.open_waitlist_log drop constraint open_waitlist_log_action_check;
alter table public.open_waitlist_log add constraint open_waitlist_log_action_check check (action in ('queued', 'removed', 'deleted', 'told'));

-- Every "We're now open" send and skip: one row per SMS (the sign-ups it covered) or per app notification.
create table public.open_waitlist_sends (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  signup_ids uuid[] not null,
  store_id uuid references public.stores (id) on delete set null,
  list text not null check (list in ('household', 'business')),
  channel text not null check (channel in ('app', 'sms')),
  result text not null check (char_length(result) between 1 and 300),
  phone_end text check (phone_end is null or phone_end ~ '^[0-9]{4}$')
);
create index open_waitlist_sends_at_idx on public.open_waitlist_sends (at desc);
alter table public.open_waitlist_sends enable row level security;  -- no policies: the functions below
revoke all on table public.open_waitlist_sends from public, anon, authenticated;
grant select on table public.open_waitlist_sends to service_role;
comment on table public.open_waitlist_sends is 'waitlist build (0175): every "We''re now open" app notification and SMS, sent, failed or skipped (numbers kept as their last 4 digits).';

-- ---------------------------------------------------------------------------------------------
-- 2. Joining: a spot for every app sign-up, and the app's notification token
-- ---------------------------------------------------------------------------------------------
-- As 0151, with p_push_token and SPOT_REQUIRED (an app sign-up without its place on the map).
drop function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text);
create function public.waitlist_join_open(p_name text, p_phone text, p_area text, p_lat double precision, p_lng double precision,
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

-- ---------------------------------------------------------------------------------------------
-- 3. The rule: a store open to customers tells the sign-ups inside its area, once
-- ---------------------------------------------------------------------------------------------
-- Open to customers: a dark store or godown, not the demo store, switched open (closed only by its hours
-- still counts: it has opened), Opening soon off, customer ordering open.
create or replace function core.waitlist_store_open(s public.stores)
returns boolean language sql stable security definer set search_path = public as $$
  select s.id is not null and s.kind in ('dark_store', 'godown') and not s.is_demo and s.is_open
     and not coalesce((select o.is_on from public.opening_soon_settings o where o.id), false)
     and coalesce((select x.customer_ordering_open from public.ordering_settings x where x.id), true);
$$;

-- Marks every waiting household app sign-up with a spot inside the store's area (one store, or every
-- store with p_store_id null) told for that store, once, and logs it. The app notification then goes from
-- the timed job; the SMS too, or it is skipped now (and logged) when its text is not ready. Answers how
-- many sign-ups were told.
create or replace function core.waitlist_tell_open(p_store_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.stores;
  v_ready boolean := (select sender_id from public.sms_settings where id) is not null
                     and (select dlt_template_id from public.sms_messages where kind = 'waitlist_open') is not null;
  v_who uuid := (select p.id from public.profiles p where p.id = auth.uid());
  v_n integer;
  v_total integer := 0;
begin
  for s in select * from public.stores st where (p_store_id is null or st.id = p_store_id) and st.kind in ('dark_store', 'godown') order by st.created_at, st.id loop
    continue when not core.waitlist_store_open(s);
    with told as (
      -- (Rows another store's opening claims at the same moment are skipped: the update waits and finds
      -- them told already.)
      update public.open_waitlist w
         set open_message = 'queued', open_queued_at = now(), open_queued_by = null, open_store_id = s.id,
             push_state = case when w.push_token is null then 'no_app' end,
             sms_skipped = not v_ready
       where w.open_message is null and not w.for_business and w.source = 'app' and w.lat is not null and w.lng is not null
         and public.location_serves(s, w.lat, w.lng)
      returning w.id, w.phone, w.push_state, w.sms_skipped
    ), logged as (
      insert into public.open_waitlist_sends (signup_ids, store_id, list, channel, result, phone_end)
      select array[t.id], s.id, 'household', 'app', 'not sent: joined without notifications allowed in the app', right(t.phone, 4) from told t where t.push_state = 'no_app'
      union all
      select array[t.id], s.id, 'household', 'sms', 'skipped: no DLT template ID or sender ID yet (Console > Settings > SMS messages)', right(t.phone, 4) from told t where t.sms_skipped
      returning 1
    )
    select count(*) into v_n from told;
    if v_n > 0 then
      insert into public.open_waitlist_log (admin_id, action, area, count) values (v_who, 'told', s.name, v_n);
      v_total := v_total + v_n;
    end if;
  end loop;
  -- Nothing left to send (no token, SMS skipped): done now.
  update public.open_waitlist set open_message = 'sent', open_sent_at = now()
   where open_message = 'queued' and open_store_id is not null and sms_skipped and push_state is not null;
  return v_total;
end;
$$;

-- The store's switch, kind, demo mark, place, radius or drawn area changed (or a store was added): an open
-- store tells its area (sign-ups told already are not told again).
create or replace function core.stores_waitlist_tell()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.waitlist_tell_open(new.id);
  return null;
end;
$$;
create trigger stores_waitlist_tell after insert or update of is_open, kind, is_demo, lat, lng, location, service_radius_m, service_area on public.stores
  for each row when (new.is_open and not new.is_demo and new.kind in ('dark_store', 'godown')) execute function core.stores_waitlist_tell();

-- Opening soon switched off, or customer ordering opened: every open store tells its area.
create or replace function core.opening_soon_waitlist_tell()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform core.waitlist_tell_open(null);
  return null;
end;
$$;
create trigger opening_soon_waitlist_tell after update of is_on on public.opening_soon_settings
  for each row when (old.is_on and not new.is_on) execute function core.opening_soon_waitlist_tell();
create trigger ordering_waitlist_tell after update of customer_ordering_open on public.ordering_settings
  for each row when (not old.customer_ordering_open and new.customer_ordering_open) execute function core.opening_soon_waitlist_tell();

revoke execute on function core.waitlist_store_open(public.stores), core.waitlist_tell_open(uuid), core.stores_waitlist_tell(),
  core.opening_soon_waitlist_tell() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Sending: the app notification (once), the SMS (0166/0170), every result logged
-- ---------------------------------------------------------------------------------------------
-- The next app notifications to send: [{id, token}], each claimed "sending" first, so it goes once.
create or replace function core.open_waitlist_push_due(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_batch jsonb;
begin
  with due as (
    select w.id from public.open_waitlist w
     where w.open_store_id is not null and w.push_state is null and w.push_token is not null and not w.for_business
     order by w.open_queued_at, w.id
     limit greatest(1, least(coalesce(p_limit, 50), 100))
     for update skip locked
  ), claimed as (
    update public.open_waitlist w set push_state = 'sending' from due where w.id = due.id
    returning w.id, w.push_token
  )
  select jsonb_agg(jsonb_build_object('id', c.id, 'token', c.push_token) order by c.id) into v_batch from claimed c;
  return v_batch;
end;
$$;
revoke execute on function core.open_waitlist_push_due(integer) from public, anon, authenticated, service_role;

-- notify-order (service key): what each app notification did. [{id, result}] with result "sent" or why
-- not. Logged; a sign-up whose SMS was skipped is done then. Answers how many reached a phone.
create or replace function public.open_waitlist_push_sent(p_results jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_id uuid;
  v_result text;
  w public.open_waitlist;
  v_n integer := 0;
begin
  for r in select x from jsonb_array_elements(case when jsonb_typeof(p_results) = 'array' then p_results else '[]'::jsonb end) x loop
    continue when coalesce(r->>'id', '') !~ '^[0-9a-f-]{36}$';
    v_id := (r->>'id')::uuid;
    v_result := left(coalesce(nullif(btrim(r->>'result'), ''), 'failed: no answer'), 300);
    update public.open_waitlist set push_state = case when v_result = 'sent' then 'sent' else 'not_reached' end
     where id = v_id and push_state = 'sending'
    returning * into w;
    continue when w.id is null;
    insert into public.open_waitlist_sends (signup_ids, store_id, list, channel, result, phone_end)
    values (array[w.id], w.open_store_id, 'household', 'app', v_result, right(w.phone, 4));
    if v_result = 'sent' then
      v_n := v_n + 1;
    end if;
    if w.sms_skipped and w.open_message = 'queued' then
      update public.open_waitlist set open_message = 'sent', open_sent_at = now() where id = w.id;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.open_waitlist_push_sent(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.open_waitlist_push_sent(jsonb) to service_role;

-- As 0170, leaving out sign-ups whose SMS was skipped (waitlist build, 0175).
create or replace function core.open_waitlist_sms_due(p_kind text, p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_batch jsonb;
begin
  if p_kind not in ('waitlist_open', 'business_open')
     or (select sender_id from public.sms_settings where id) is null
     or (select dlt_template_id from public.sms_messages where kind = p_kind) is null then
    return null;
  end if;
  with phones as (
    -- The numbers with a sign-up due (its tries and its wait as 0166), oldest queue first.
    select w.phone from public.open_waitlist w
     where w.open_message = 'queued' and w.for_business = (p_kind = 'business_open') and not w.sms_skipped
       and w.open_tries < 3 and (w.open_tried_at is null or w.open_tried_at < now() - interval '30 minutes')
     group by w.phone
     order by min(w.open_queued_at), w.phone
     limit greatest(1, least(coalesce(p_limit, 25), 100))
  ), due as (
    -- rvcust (finding 2): every queued sign-up of those numbers for this kind, whichever batch it would
    -- have fallen in, so the number gets one SMS.
    select w.id from public.open_waitlist w join phones p on p.phone = w.phone
     where w.open_message = 'queued' and w.for_business = (p_kind = 'business_open') and not w.sms_skipped
     for update of w skip locked
  ), tried as (
    -- (A sign-up past its three tries can now ride along with a newer one: capped at the column's 10.)
    update public.open_waitlist w set open_tries = least(w.open_tries + 1, 10), open_tried_at = now()
      from due where w.id = due.id
    returning w.id, w.phone
  )
  select jsonb_agg(jsonb_build_object('ids', g.ids, 'phone', g.phone, 'kind', p_kind)) into v_batch
    from (select t.phone, jsonb_agg(t.id order by t.id) as ids from tried t group by t.phone) g;
  return v_batch;
end;
$$;
revoke execute on function core.open_waitlist_sms_due(text, integer) from public, anon, authenticated, service_role;

-- As 0170, with every result logged (waitlist build, 0175: one row per SMS, with the sign-ups it covered).
create or replace function public.open_waitlist_sms_sent(p_results jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_ids uuid[];
  v_n integer := 0;
  v_k integer;
  v_first public.open_waitlist;
begin
  for r in select x from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) x loop
    v_ids := array(select (i #>> '{}')::uuid from jsonb_array_elements(case when jsonb_typeof(r->'ids') = 'array' then r->'ids' else '[]'::jsonb end) i);
    continue when cardinality(v_ids) = 0;
    -- waitlist build (0175): the log, before the sign-ups change (a sent one may be purged tonight).
    select * into v_first from public.open_waitlist where id = any (v_ids) order by open_queued_at limit 1;
    if v_first.id is not null then
      insert into public.open_waitlist_sends (signup_ids, store_id, list, channel, result, phone_end)
      values (v_ids, v_first.open_store_id, case when v_first.for_business then 'business' else 'household' end, 'sms',
              left(coalesce(nullif(btrim(r->>'result'), ''), 'failed: no answer'), 300), right(v_first.phone, 4));
    end if;
    if r->>'result' = 'sent' then
      -- rvcust (finding 2): the sign-ups sent for, and every other queued one of the same number and
      -- list kind (one queued since the batch was picked would otherwise get a second SMS).
      update public.open_waitlist w set open_message = 'sent', open_sent_at = now()
       where w.open_message = 'queued'
         and (w.id = any (v_ids)
              or (w.phone, w.for_business) in (select s.phone, s.for_business from public.open_waitlist s where s.id = any (v_ids)));
      get diagnostics v_k = row_count;
      v_n := v_n + v_k;
    elsif coalesce(r->>'result', '') like 'not ready%' then
      update public.open_waitlist set open_tries = greatest(open_tries - 1, 0)
       where id = any (v_ids) and open_message = 'queued';
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.open_waitlist_sms_sent(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.open_waitlist_sms_sent(jsonb) to service_role;

-- As 0166, with the app notifications first (waitlist build, 0175): one batch a minute, posted to
-- notify-order (type WAITLIST_PUSH). Nothing is claimed where notify-order cannot be reached. Answers how
-- many notifications and numbers were posted.
create or replace function public.run_open_waitlist_sms()
returns integer language plpgsql security definer set search_path = public as $$
declare
  k text;
  v_batch jsonb;
  v_n integer := 0;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return 0;
  end if;
  -- (A separate statement: the vault is named only where it exists.)
  if (select count(*) from vault.decrypted_secrets where name in ('ration_functions_url', 'ration_service_role_key')) < 2 then
    return 0;
  end if;
  v_batch := core.open_waitlist_push_due(50);
  if v_batch is not null then
    perform core.notify_post(jsonb_build_object('type', 'WAITLIST_PUSH', 'sends', v_batch));
    v_n := v_n + jsonb_array_length(v_batch);
  end if;
  foreach k in array array['waitlist_open', 'business_open'] loop
    v_batch := core.open_waitlist_sms_due(k, 25);
    if v_batch is not null then
      perform core.notify_post(jsonb_build_object('type', 'WAITLIST_SMS', 'sends', v_batch));
      v_n := v_n + jsonb_array_length(v_batch);
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.run_open_waitlist_sms() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. The Console (Main > Area waitlist; Console 1, so Console 2 has it too)
-- ---------------------------------------------------------------------------------------------
-- As 0151, with each sign-up's spot, its app notification and SMS state and the store that told it, whether
-- the "We're now open" SMS text is ready, and the last sends.
create or replace function public.admin_open_waitlist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'per_device_day', (select per_device_day from public.waitlist_settings where id),
    'per_network_day', (select per_network_day from public.waitlist_settings where id),
    'months', (select area_waitlist_months from public.catalog_settings),
    'sms_ready', (select sender_id from public.sms_settings where id) is not null
                 and (select dlt_template_id from public.sms_messages where kind = 'waitlist_open') is not null,
    'areas', coalesce((
      select jsonb_agg(jsonb_build_object('area', a.area, 'business', a.business, 'total', a.total, 'waiting', a.waiting, 'queued', a.queued, 'sent', a.sent,
                                          'planned', a.planned, 'last_at', a.last_at, 'no_spot', a.no_spot, 'website', a.website) order by a.total desc, lower(a.area), a.business)
        from (
          select coalesce(min(w.area), min(p.area)) as area,
                 coalesce(w.for_business, false) as business,
                 count(w.id) as total,
                 count(w.id) filter (where w.open_message is null) as waiting,
                 count(w.id) filter (where w.open_message = 'queued') as queued,
                 count(w.id) filter (where w.open_message = 'sent') as sent,
                 bool_or(p.area is not null) as planned,
                 max(w.created_at) as last_at,
                 count(w.id) filter (where w.lat is null) as no_spot,
                 count(w.id) filter (where w.source = 'web') as website
            from public.open_waitlist w
            full join (select distinct on (core.open_waitlist_area_key(x)) x as area, core.open_waitlist_area_key(x) as area_key
                         from public.opening_soon_settings s, unnest(s.planned_areas) x where s.id) p on p.area_key = w.area_key and not w.for_business
           group by coalesce(w.area_key, p.area_key), coalesce(w.for_business, false)) a), '[]'::jsonb),
    'signups', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'phone', w.phone, 'area', w.area, 'pincode', w.pincode, 'lat', w.lat, 'lng', w.lng,
                                          'source', w.source, 'created_at', w.created_at, 'open_message', w.open_message,
                                          'open_queued_at', w.open_queued_at, 'open_sent_at', w.open_sent_at,
                                          'business', w.for_business, 'business_name', w.business_name, 'business_type', w.business_type,
                                          'app_token', w.push_token is not null, 'push_state', w.push_state, 'sms_skipped', w.sms_skipped,
                                          'store_name', (select st.name from public.stores st where st.id = w.open_store_id)) order by w.created_at desc)
        from public.open_waitlist w), '[]'::jsonb),
    'today', jsonb_build_object(
      'joined', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'joined'),
      'already', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'already'),
      'limited', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'limited')),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'area', l.area, 'phone_end', l.phone_end, 'count', l.count,
                                          'admin_name', (select p.full_name from public.profiles p where p.id = l.admin_id)) order by l.at desc)
        from (select * from public.open_waitlist_log order by at desc limit 20) l), '[]'::jsonb),
    'sends', coalesce((
      select jsonb_agg(jsonb_build_object('at', x.at, 'list', x.list, 'channel', x.channel, 'result', x.result, 'phone_end', x.phone_end,
                                          'signups', cardinality(x.signup_ids),
                                          'store_name', (select st.name from public.stores st where st.id = x.store_id)) order by x.at desc, x.id desc)
        from (select * from public.open_waitlist_sends order by at desc, id desc limit 100) x), '[]'::jsonb));
end;
$$;

-- As 0151, for the business list only: the household list is told by location when a store opens
-- (BY_LOCATION). Answers how many were queued.
create or replace function public.admin_open_waitlist_queue(p_area text, p_business boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_key text := core.open_waitlist_area_key(p_area);
  n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_key = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- waitlist build (0175, point 132): area names no longer decide who is told.
  if not coalesce(p_business, false) then
    raise exception 'BY_LOCATION' using errcode = 'P0001';
  end if;
  update public.open_waitlist set open_message = 'queued', open_queued_at = now(), open_queued_by = auth.uid()
   where area_key = v_key and open_message is null and for_business;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.open_waitlist_log (admin_id, action, area, count)
    values (auth.uid(), 'queued', (select min(area) from public.open_waitlist where area_key = v_key) || ' (Business)', n);
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Deleting: as 0139, and the send log after the area waitlist's months
-- ---------------------------------------------------------------------------------------------
create or replace function public.purge_open_waitlist()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from public.open_waitlist_tries where at < now() - interval '2 days';
  delete from public.open_waitlist
   where open_message = 'sent'
      or created_at < now() - make_interval(months => (select area_waitlist_months from public.catalog_settings));
  get diagnostics n = row_count;
  delete from public.open_waitlist_sends where at < now() - make_interval(months => (select area_waitlist_months from public.catalog_settings));
  return n;
end;
$$;
revoke execute on function public.purge_open_waitlist() from public, anon, authenticated;
