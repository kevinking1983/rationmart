-- Runs after smoke.sql (reviewer rv-home, 0159). Rolled back.
--   A. Switching "Suggestions from my orders" drops the day's Home arrangement at once (it was kept to
--      the next India day); another preference does not.
--   B. The store's package is due when the India day has turned or a banner started or ended since
--      it was built, not only at the timed backstop.
--   C. A screen timing carries no session id that would join it to the visit's searches and views.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_pkg public.home_store_packages;
  v_mid timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  v_b timestamptz;
  v_banner uuid;
  v_sess text;
begin
  if v_user is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);

  -- ============================================================ A. The customer's choice
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_user, true)
  on conflict (user_id) do update set personal_suggestions = true;
  perform public.home_personal('list:dark_store');
  if not exists (select 1 from public.home_personal_packages where user_id = v_user and source = 'list:dark_store') then
    raise exception 'A1: the day''s arrangement is made at the first open';
  end if;
  update public.customer_preferences set same_brand_only = not same_brand_only where user_id = v_user;
  if not exists (select 1 from public.home_personal_packages where user_id = v_user) then
    raise exception 'A2: another preference keeps the arrangement';
  end if;
  update public.customer_preferences set personal_suggestions = false where user_id = v_user;
  if exists (select 1 from public.home_personal_packages where user_id = v_user) then
    raise exception 'A3: switching personal suggestions off drops the arrangement made from their history';
  end if;
  perform public.home_personal('list:dark_store');
  update public.customer_preferences set personal_suggestions = true where user_id = v_user;
  if exists (select 1 from public.home_personal_packages where user_id = v_user) then
    raise exception 'A4: switching it back on makes a new one too';
  end if;
  -- A first choice saved (no row before) counts as a change.
  perform public.home_personal('list:dark_store');
  delete from public.customer_preferences where user_id = v_user;
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_user, false);
  if exists (select 1 from public.home_personal_packages where user_id = v_user) then
    raise exception 'A5: a first saved choice drops the arrangement';
  end if;

  -- ============================================================ B. When the store's package is due
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.home_store('list:dark_store');
  update public.home_row_settings set package_backstop_minutes = 1440;
  -- Built today (after midnight India time), clean: not due.
  v_b := greatest(now() - interval '10 minutes', v_mid + interval '1 second');
  update public.home_store_packages set built_at = v_b, dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if core.home_store_due(v_pkg) then
    raise exception 'B1: a clean package built today, inside the backstop, is not due';
  end if;
  -- Built yesterday (India time), inside the backstop: due.
  update public.home_store_packages set built_at = v_mid - interval '1 minute' where source = 'list:dark_store' returning * into v_pkg;
  if not core.home_store_due(v_pkg) then
    raise exception 'B2: a package from yesterday (India time) is due';
  end if;
  -- A banner that ended since the build: due. One that ended before the build: not.
  insert into public.banners (title, image_url, starts_at, ends_at)
  values ('rv-home ended', 'https://img.test/rvh1.jpg', v_b - interval '1 day', v_b + (now() - v_b) / 2) returning id into v_banner;
  update public.home_store_packages set built_at = v_b, dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if not core.home_store_due(v_pkg) then
    raise exception 'B3: a banner that ended since the build makes the package due';
  end if;
  update public.banners set ends_at = v_b - interval '1 second' where id = v_banner;
  update public.home_store_packages set dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if core.home_store_due(v_pkg) then
    raise exception 'B4: a banner that ended before the build does not';
  end if;
  -- A banner that started since the build: due; one that starts later: not yet.
  update public.banners set starts_at = v_b + (now() - v_b) / 2, ends_at = null where id = v_banner;
  update public.home_store_packages set dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if not core.home_store_due(v_pkg) then
    raise exception 'B5: a banner that started since the build makes the package due';
  end if;
  update public.banners set starts_at = now() + interval '1 hour' where id = v_banner;
  update public.home_store_packages set dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if core.home_store_due(v_pkg) then
    raise exception 'B6: a banner that starts later is not due yet';
  end if;
  -- A switched-off banner never makes it due.
  update public.banners set is_active = false, starts_at = v_b + (now() - v_b) / 2 where id = v_banner;
  update public.home_store_packages set dirty_at = null where source = 'list:dark_store' returning * into v_pkg;
  if core.home_store_due(v_pkg) then
    raise exception 'B7: a switched-off banner does not make the package due';
  end if;

  -- ============================================================ C. Timings without the session
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_sess := 'rvhome-' || md5(random()::text);
  perform public.log_events(v_sess, 'app', '[{"event": "screen_timing", "payload": {"screen": "home", "ms": 1200, "v": "1.2.3"}},
                                             {"event": "search", "query": "rice"}]'::jsonb);
  if exists (select 1 from public.analytics_events where session_id = v_sess and event = 'screen_timing') then
    raise exception 'C1: a timing is not kept under the visit''s session';
  end if;
  if not exists (select 1 from public.analytics_events where session_id = v_sess and event = 'search' and user_id = v_user) then
    raise exception 'C2: the visit''s other events are kept as before';
  end if;
  if not exists (select 1 from public.analytics_events where event = 'screen_timing' and user_id is null and session_id = 'screen_timing'
                    and payload = '{"screen": "home", "ms": 1200, "v": "1.2.3"}'::jsonb and created_at = now()) then
    raise exception 'C3: the timing is kept, with only its screen, milliseconds and version';
  end if;
end $$;

rollback;
