-- Runs after smoke.sql. S-C1 (0062): someone with only the app key and no login reaches nothing but
-- the catalogue, the help pages, the app's own checks and the helpers the row rules need. Every other
-- function that runs with its owner's rights is refused before it starts; the role checks treat an
-- unknown caller as a customer; a customer is refused staff and admin work by the function itself.
-- When a new function must be open without a login, review it and add it to v_expected below.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_expected text[] := array[
    'ai_feature_modes_for_me', 'app_download_link', 'assistant_related', 'available', 'available_slots', 'b2b_access', 'basket_suggestions',
    'browse_products', 'can_see_person', 'can_see_store', 'can_work_store', 'company_details', 'current_role', 'customer_banners', 'default_list_browse',
    'default_list_categories', 'default_list_prices', 'default_list_search', 'default_list_similar', 'is_location_staff',
    -- login build (0132): event_sign_up_state is gone with the event code.
    -- opensoon build (0116): opening soon for the policy pages and the apps, and who a store serves (a reviewer login or not).
    'find_serving_location', 'is_reviewer', 'opening_soon',
    -- dishes build (0119): the recipe book, Cook tonight, a week of meals and the festival planner (catalogue and stock; no pantry without a login).
    'cook_tonight', 'dishes_list', 'festival_plan', 'festivals_coming', 'plan_meals', 'upcoming_festival',
    -- m-shop build (0124): "Make it into" on the product page (the recipe book's dishes that use a product; catalogue only).
    'dishes_with_product',
    'is_store_member', 'local_names',
    'log_events', 'match_shopping_list', 'order_photo_access', 'ordering_open', 'ordering_settings_get',
    'product_details', 'product_freshness', 'product_reviews_public', 'rider_serves_store', 'section_status', 'store_busy_states', 'store_categories', 'store_open_states',
    -- The Wallet switch (0114, wallet build): whether the website, the apps and the legal pages show the wallet.
    'wallet_is_on',
    -- livemap build (0140): a shared order's link opens on the website without a login (that order's map only).
    'share_track',
    -- pricing build (0141): the stores' fees and minimums (public prices; the van-nearby slots only for the caller's own address).
    'pricing_fee_rules',
    -- home build (0148): the store's Home package (its public shelves, prices and words; nothing personal).
    'home_store',
    -- speed build (0152): the category lists with their tag ("nothing changed" answers; the same lists as store_categories).
    'categories_if_changed',
    -- b2border build (0151): "No business delivery here yet" before the login and GSTIN gate (only whether any
    -- wholesale shop delivers to a point; the shops stay behind the gate).
    'b2b_delivers_here',
    -- money build (0161): the referral reward's amount (a setting the website and apps show; nothing personal).
    'referral_reward',
    -- veg build (0180): the caller's own Vegetarian home choice for search (a visitor's is always off; the shelves without food are a public setting).
    'veg_home_for',
    -- reports build (0192, point 157): the location check (open before, now with its owner's rights so a check that
    -- finds no store can note its rough 500 m cell; nothing personal).
    'serving_locations', 'serving_store'];
  v_open text[];
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  r record;
  v_args text;
  v_refused integer := 0;
  v_role text;
begin
  if v_customer is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- 1. The functions open without a login are the reviewed ones.
  select array_agg(p.proname::text order by p.proname) into v_open
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
     and has_function_privilege('anon', p.oid, 'execute');
  -- (order_photo_access is open only where the photo store's rules use it: the real stack.)
  if exists (select 1 from unnest(v_open) o where not (o = any(v_expected))) then
    raise exception 'functions open without a login that nobody reviewed: % (review each, then add it to this test)',
      (select array_agg(o) from unnest(v_open) o where not (o = any(v_expected)));
  end if;
  if exists (select 1 from unnest(v_expected) e where e <> 'order_photo_access' and not (e = any(v_open))) then
    raise exception 'catalogue or helper functions closed to visitors: %', (select array_agg(e) from unnest(v_expected) e where e <> 'order_photo_access' and not (e = any(v_open)));
  end if;

  -- 2. Every other one is refused before it runs, for someone with only the app key.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  for r in
    select p.oid::regprocedure as sig, p.proname, p.proargtypes
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
       and p.prorettype <> 'trigger'::regtype and not (p.proname = any(v_expected))
  loop
    select coalesce(string_agg(format('null::%s', format_type(t, null)), ', '), '') into v_args from unnest(r.proargtypes) t;
    execute 'set local role anon';
    begin
      execute format('select public.%I(%s)', r.proname, v_args);
      execute 'reset role';
      raise exception 'callable without a login: %', r.sig;
    exception when insufficient_privilege then
      v_refused := v_refused + 1;
    end;
    execute 'reset role';
  end loop;
  if v_refused < 100 then
    raise exception 'only % functions were refused without a login; expected the admin, staff, partner and rider ones', v_refused;
  end if;

  -- 3. The role checks: no login or a login with no profile is a customer; the database itself and
  --    the service key are trusted as before.
  if public.current_role() is distinct from 'customer' or public.is_staff() or public.is_admin() then
    raise exception 'no login: role %, staff %, admin %', public.current_role(), public.is_staff(), public.is_admin();
  end if;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  if public.current_role() is distinct from 'customer' then
    raise exception 'a login without a profile: role %', public.current_role();
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if public.current_role() is not null then
    raise exception 'the database itself (no login, no app key) changed: role %', public.current_role();
  end if;

  -- 4. A logged-in customer may call staff functions, and each one says no itself.
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  execute 'set local role authenticated';
  begin
    perform public.admin_settings_get();
    raise exception 'a customer read the admin settings';
  exception when others then
    get stacked diagnostics v_role = message_text;
    if v_role <> 'FORBIDDEN' then
      raise exception 'admin_settings_get for a customer: %', v_role;
    end if;
  end;
  begin
    perform public.rider_update_location(17.4, 78.4, null);
    raise exception 'a customer sent a rider location';
  exception when others then
    get stacked diagnostics v_role = message_text;
    if v_role <> 'FORBIDDEN' then
      raise exception 'rider_update_location for a customer: %', v_role;
    end if;
  end;
  execute 'reset role';

  -- 5. Before login the catalogue still works.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  perform public.store_categories(null);
  perform public.company_details();
  perform public.ordering_settings_get();
  execute 'reset role';

  -- waitlist build (0139): the waitlist without a login is joined through the waitlist-join function
  -- (no login; the human check on the website, the daily limits), which calls waitlist_join_open with
  -- the service key. The database function itself stays closed to visitors and to logged-in people.
  -- (b2border build, 0151: it takes the Business tag too; waitlist build, 0175: and the app's notification token.)
  if has_function_privilege('anon', 'public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text, text)', 'execute')
     or not has_function_privilege('service_role', 'public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text, text)', 'execute') then
    raise exception 'waitlist_join_open must be callable by the service key only';
  end if;
  raise notice 'no-login: % functions refused without a login; % open, each reviewed', v_refused, cardinality(v_expected);
end $$;
rollback;
