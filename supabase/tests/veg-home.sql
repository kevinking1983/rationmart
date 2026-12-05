-- Runs after smoke.sql (veg build, 0180; next-level review point 136): "My home is vegetarian". Rolled back.
--   A. The choice: saved with the customer's other choices (off, bottom, hide; nothing else), shown in
--      What RationMart remembers, back to off with "Forget all my preferences".
--   B. The rule: marked non-veg, or no mark on a shelf with food, is non-veg; no mark on a shelf without
--      food (Settings) is shown as usual; the order kept, non-veg moved after the rest or left out.
--   C. Categories: a page of a category (store and default list): non-veg at the bottom, or hidden and counted;
--      the brands counted the same way.
--   D. Search (store with the caller's rights, and the default list): the same; a visitor as before.
--   E. Home: the customer's package carries the choice and the shelves with only non-veg; their own rows
--      (kitchen basics, top-up) follow it.
--   F. Suggestions: the cart, after adding, the monthly plan, the other suggestion rows run.
--   G. The smart monthly list.
--   H. Reminders: a household's items in the window, veg first or only veg.
--   I. Not at a B2B shop.
--   J. Console > Settings > Vegetarian home: admins only, known shelves only, logged.
\set ON_ERROR_STOP on
begin;

create function pg_temp.vh_order(p_user uuid, p_store uuid, p_at timestamptz, p_items uuid[])
returns uuid language plpgsql as $$
declare
  v_id uuid;
  x uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, total, created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', 'delivered', 'cod', 1000, 0, 1000, p_at, p_at + interval '9 minutes', 'ten_min')
  returning id into v_id;
  foreach x in array p_items loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v_id, x, 'Item', '1 pc', 1, 1000, 1000, 1000);
  end loop;
  return v_id;
end;
$$;

-- Every non-veg id after every other id (and at least one of each).
create function pg_temp.vh_last(p_ids uuid[], p_nonveg uuid[]) returns boolean language sql as $$
  select exists (select 1 from unnest(p_ids) x where x = any (p_nonveg))
     and exists (select 1 from unnest(p_ids) x where not (x = any (p_nonveg)))
     and (select max(n) from unnest(p_ids) with ordinality u(x, n) where not (x = any (p_nonveg)))
       < (select min(n) from unnest(p_ids) with ordinality u(x, n) where x = any (p_nonveg));
$$;

create function pg_temp.vh_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  c_off uuid;
  c_bottom uuid;
  c_hide uuid;
  v_store uuid;
  v_shop uuid;
  v_food uuid;
  v_meat uuid;
  v_home uuid;
  v_dal uuid; v_paneer uuid; v_chicken uuid; v_mutton uuid; v_pickle uuid; v_soap uuid;
  v_all uuid[];
  v_nonveg uuid[];
  v_r jsonb;
  v_ids uuid[];
  v_pkg jsonb;
  v_topic uuid;
  v_user uuid;
  v_mode text;
  v_err text;
  v_n integer;
begin
  if v_admin is null then
    raise exception 'test admin missing (run after smoke.sql)';
  end if;
  insert into auth.users (phone) select x from unnest(array['919999918001', '919999918002', '919999918003']) x
   where not exists (select 1 from auth.users where phone = x);
  c_off := (select id from public.profiles where phone = '919999918001');
  c_bottom := (select id from public.profiles where phone = '919999918002');
  c_hide := (select id from public.profiles where phone = '919999918003');
  update public.profiles set role = 'customer' where id in (c_off, c_bottom, c_hide);
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.vh_as(null);

  -- The store, its shelves (food, only non-veg, and one without food under Household Essentials) and items.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at, price_area)
  values ('Veg Home Test', 'VEGH1', '1 Leaf Street', -12.5, 130.8, 3000, '00:00', '00:00', 'hyderabad') returning id into v_store;
  insert into public.categories (parent_id, name, slug) values ((select id from public.categories where slug = 'grocery-kitchen'), 'Vegtest Pantry', 'vegtest-pantry') returning id into v_food;
  insert into public.categories (parent_id, name, slug) values ((select id from public.categories where slug = 'grocery-kitchen'), 'Vegtest Meat', 'vegtest-meat') returning id into v_meat;
  insert into public.categories (parent_id, name, slug) values ((select id from public.categories where slug = 'household-essentials'), 'Vegtest Soaps', 'vegtest-soaps') returning id into v_home;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_food, 'Vegtest Toor Dal', 'vegtest-dal', '1 kg', 20000, 18000, true, array['https://img.test/vh1.jpg']) returning id into v_dal;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_food, 'Vegtest Paneer', 'vegtest-paneer', '200 g', 9000, 8500, true, array['https://img.test/vh2.jpg']) returning id into v_paneer;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_meat, 'Vegtest Chicken Curry Cut', 'vegtest-chicken', '500 g', 25000, 24000, false, array['https://img.test/vh3.jpg']) returning id into v_chicken;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_meat, 'Vegtest Mutton', 'vegtest-mutton', '500 g', 45000, 44000, false, array['https://img.test/vh4.jpg']) returning id into v_mutton;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_food, 'Vegtest Mixed Pickle', 'vegtest-pickle', '300 g', 15000, 14000, null, array['https://img.test/vh5.jpg']) returning id into v_pickle;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_home, 'Vegtest Bathing Soap', 'vegtest-soap', '4 x 100 g', 20000, 19000, null, array['https://img.test/vh6.jpg']) returning id into v_soap;
  v_all := array[v_dal, v_paneer, v_chicken, v_mutton, v_pickle, v_soap];
  v_nonveg := array[v_chicken, v_mutton, v_pickle];
  insert into public.product_categories (product_id, category_id) select id, category_id from public.products where id = any (v_all) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity, listed) select v_store, x, 30, true from unnest(v_all) x;
  -- Each customer bought everything three times, a month apart (their usual items, due now).
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform pg_temp.vh_order(v_user, v_store, now() - interval '90 days', v_all);
    perform pg_temp.vh_order(v_user, v_store, now() - interval '60 days', v_all);
    perform pg_temp.vh_order(v_user, v_store, now() - interval '30 days', v_all);
  end loop;

  -- ============================================================ A. The choice
  if core.veg_mode(c_off) <> 'off' then raise exception 'A1: no choice is off'; end if;
  insert into public.customer_preferences (user_id) values (c_off);
  if (select veg_home from public.customer_preferences where user_id = c_off) <> 'off' then raise exception 'A2: the default is off'; end if;
  insert into public.customer_preferences (user_id, veg_home) values (c_bottom, 'bottom'), (c_hide, 'hide');
  begin
    update public.customer_preferences set veg_home = 'vegan' where user_id = c_off;
    raise exception 'A3: another value was saved';
  exception when check_violation then null;
  end;
  if core.veg_mode(c_bottom) <> 'bottom' or core.veg_mode(c_hide) <> 'hide' or core.veg_mode(null) <> 'off' then
    raise exception 'A4: the modes';
  end if;
  perform pg_temp.vh_as(c_hide);
  if public.customer_memory()->'preferences'->>'veg_home' is distinct from 'hide' then raise exception 'A5: What RationMart remembers shows it'; end if;
  perform public.customer_forget_preferences();
  if core.veg_mode(c_hide) <> 'off' then raise exception 'A6: "Forget all my preferences" sets it back to off'; end if;
  insert into public.customer_preferences (user_id, veg_home) values (c_hide, 'hide') on conflict (user_id) do update set veg_home = 'hide';
  perform pg_temp.vh_as(null);

  -- ============================================================ B. The rule
  if not core.veg_not(false, v_meat, core.veg_no_food()) or not core.veg_not(null, v_food, core.veg_no_food())
     or core.veg_not(true, v_meat, core.veg_no_food()) or core.veg_not(null, v_home, core.veg_no_food())
     or not core.veg_not(false, v_home, core.veg_no_food()) or not core.veg_not(null, null, core.veg_no_food()) then
    raise exception 'B1: marked non-veg and unmarked food are non-veg; unmarked non-food is not';
  end if;
  if core.veg_ids('off', v_all) <> v_all then raise exception 'B2: off keeps the list'; end if;
  if core.veg_ids('bottom', v_all) <> array[v_dal, v_paneer, v_soap, v_chicken, v_mutton, v_pickle] then
    raise exception 'B3: bottom: %', core.veg_ids('bottom', v_all);
  end if;
  if core.veg_ids('hide', v_all) <> array[v_dal, v_paneer, v_soap] then raise exception 'B4: hide: %', core.veg_ids('hide', v_all); end if;
  v_r := core.veg_items('hide', jsonb_build_array(jsonb_build_object('id', v_chicken), jsonb_build_object('product_id', v_dal), jsonb_build_object('id', 'not-a-uuid')));
  if v_r <> jsonb_build_array(jsonb_build_object('product_id', v_dal)) then raise exception 'B5: cards: %', v_r; end if;
  -- An unmarked item on a shelf the team takes off the list counts as non-veg.
  update public.veg_home_settings set no_food_slugs = array['beauty-personal-care'];
  if core.veg_ids('hide', v_all) <> array[v_dal, v_paneer] then raise exception 'B6: the list decides'; end if;
  update public.veg_home_settings set no_food_slugs = default;

  -- ============================================================ C. Categories
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform pg_temp.vh_as(v_user);
    v_r := public.browse_products(v_store, null, 'shelf', null, null, 0, 40);
    v_ids := array(select x::uuid from jsonb_array_elements_text(v_r->'ids') x);
    v_mode := core.veg_mode(v_user);
    if v_mode = 'off' and (cardinality(v_ids) <> 6 or (v_r->>'veg_hidden')::int <> 0) then raise exception 'C1: off: %', v_r; end if;
    if v_mode = 'bottom' and (cardinality(v_ids) <> 6 or not pg_temp.vh_last(v_ids, v_nonveg) or (v_r->>'total')::int <> 6) then raise exception 'C2: bottom: %', v_r; end if;
    if v_mode = 'hide' and (array(select unnest(v_ids) order by 1) <> array(select unnest(array[v_dal, v_paneer, v_soap]) order by 1)
                            or (v_r->>'veg_hidden')::int <> 3 or (v_r->>'total')::int <> 3) then
      raise exception 'C3: hide: %', v_r;
    end if;
    -- Price sort and a shelf: still at the bottom / hidden.
    v_r := public.browse_products(v_store, array[v_food, v_meat], 'price_desc', null, null, 0, 40);
    v_ids := array(select x::uuid from jsonb_array_elements_text(v_r->'ids') x);
    if v_mode = 'bottom' and not pg_temp.vh_last(v_ids, v_nonveg) then raise exception 'C4: bottom with price sort: %', v_r; end if;
    if v_mode = 'hide' and v_ids && v_nonveg then raise exception 'C5: hide on shelves: %', v_r; end if;
    if v_mode = 'off' and v_ids[1] <> v_mutton then raise exception 'C6: off keeps the price sort: %', v_r; end if;
  end loop;
  -- Before a location (the default list).
  delete from public.default_list_items where section = 'dark_store';
  insert into public.default_list_items (section, slot, product_id, listed) select 'dark_store', 'active', x, true from unnest(v_all) x;
  perform pg_temp.vh_as(c_bottom);
  v_r := public.default_list_browse('dark_store', null, 'shelf', null, null, 0, 40);
  if not pg_temp.vh_last(array(select x::uuid from jsonb_array_elements_text(v_r->'ids') x), v_nonveg) then raise exception 'C7: default list bottom: %', v_r; end if;
  perform pg_temp.vh_as(c_hide);
  v_r := public.default_list_browse('dark_store', null, 'shelf', null, null, 0, 40);
  if array(select x::uuid from jsonb_array_elements_text(v_r->'ids') x) && v_nonveg or (v_r->>'veg_hidden')::int <> 3 then
    raise exception 'C8: default list hide: %', v_r;
  end if;

  -- ============================================================ D. Search
  perform pg_temp.vh_as(c_bottom);
  v_ids := array(select id from public.default_list_search('dark_store', 'vegtest', 40));
  if not pg_temp.vh_last(v_ids, v_nonveg) then raise exception 'D1: default list search bottom: %', v_ids; end if;
  perform pg_temp.vh_as(c_hide);
  v_ids := array(select id from public.default_list_search('dark_store', 'vegtest', 40));
  if v_ids && v_nonveg or not v_ids @> array[v_dal, v_paneer, v_soap] then raise exception 'D2: default list search hide: %', v_ids; end if;
  -- The store's search runs with the caller's rights, as the apps call it.
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    execute 'set local role authenticated';
    v_ids := array(select s.id from public.search_products(v_store, 'vegtest', 40) s);
    execute 'reset role';
    v_mode := core.veg_mode(v_user);
    if v_mode = 'off' and cardinality(v_ids) <> 6 then raise exception 'D3: off: %', v_ids; end if;
    if v_mode = 'bottom' and (cardinality(v_ids) <> 6 or not pg_temp.vh_last(v_ids, v_nonveg)) then raise exception 'D4: bottom: %', v_ids; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or cardinality(v_ids) <> 3) then raise exception 'D5: hide: %', v_ids; end if;
  end loop;
  -- "chicken" for a hidden home finds nothing; a visitor finds everything as before.
  perform set_config('request.jwt.claims', json_build_object('sub', c_hide, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if exists (select 1 from public.search_products(v_store, 'vegtest chicken', 40) s where s.id = v_chicken) then raise exception 'D6: hidden chicken found'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  if (select count(*) from public.search_products(v_store, 'vegtest', 40)) <> 6 then raise exception 'D7: a visitor sees every result'; end if;
  if (select mode from public.veg_home_for(v_store)) <> 'off' then raise exception 'D8: a visitor has no choice'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  -- ============================================================ E. Home
  update public.home_row_settings set row_min_items = 1;
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform pg_temp.vh_as(v_user);
    v_mode := core.veg_mode(v_user);
    v_pkg := public.home_personal(v_store::text, null);
    if v_mode = 'off' and v_pkg->'veg' <> 'null'::jsonb then raise exception 'E1: off carries no choice: %', v_pkg->'veg'; end if;
    if v_mode <> 'off' and (v_pkg->'veg'->>'mode' <> v_mode or not (v_pkg->'veg'->'no_food') ? 'household-essentials'
                            or not (v_pkg->'veg'->'shelves') ? 'vegtest-meat' or (v_pkg->'veg'->'shelves') ? 'vegtest-pantry'
                            or (v_pkg->'veg'->'shelves') ? 'vegtest-soaps' or (v_pkg->'veg'->'shelves') ? 'grocery-kitchen') then
      raise exception 'E2: the choice for the store''s rows and tiles: %', v_pkg->'veg';
    end if;
    -- Kitchen basics (their regulars) and the top-up.
    v_ids := array(select (x->>'id')::uuid from jsonb_array_elements((select p->'items' from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'kitchen')) x);
    if v_mode = 'off' and not v_ids @> v_all then raise exception 'E3: off kitchen basics: %', v_ids; end if;
    if v_mode = 'bottom' and (not v_ids @> v_all or not pg_temp.vh_last(v_ids, v_nonveg)) then raise exception 'E4: bottom kitchen basics: %', v_ids; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or not v_ids @> array[v_dal, v_paneer, v_soap]) then raise exception 'E5: hide kitchen basics: %', v_ids; end if;
    v_ids := array(select (x->>'id')::uuid from jsonb_array_elements(public.top_up_suggestions(v_store, 12)) x);
    if v_mode = 'bottom' and not pg_temp.vh_last(v_ids, v_nonveg) then raise exception 'E6: bottom top-up: %', v_ids; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or cardinality(v_ids) = 0) then raise exception 'E7: hide top-up: %', v_ids; end if;
    -- The rows that need the nightly pairs or the recipe book still answer.
    perform public.because_you_bought(v_store);
    perform public.people_also_bought(v_store, v_dal, 6);
    perform public.dishes_close_to(v_store, 6);
  end loop;
  -- A new choice: a new package version at once.
  perform pg_temp.vh_as(c_bottom);
  v_pkg := public.home_personal(v_store::text, null);
  update public.customer_preferences set veg_home = 'hide' where user_id = c_bottom;
  if (public.home_personal(v_store::text, v_pkg->>'version'))->>'unchanged' = 'true' then raise exception 'E8: the package did not follow the new choice'; end if;
  update public.customer_preferences set veg_home = 'bottom' where user_id = c_bottom;

  -- ============================================================ F. Suggestions
  insert into public.product_links (product_id, related_id, kind) values (v_dal, v_chicken, 'complement'), (v_dal, v_paneer, 'complement');
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform pg_temp.vh_as(v_user);
    v_mode := core.veg_mode(v_user);
    v_ids := array(select s.product_id from public.basket_suggestions(v_store, array[v_soap], 20) s);
    if v_mode = 'off' and not v_ids @> array[v_chicken, v_dal] then raise exception 'F1: off cart: %', v_ids; end if;
    if v_mode = 'bottom' and not pg_temp.vh_last(v_ids, v_nonveg) then raise exception 'F2: bottom cart: %', v_ids; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or not v_ids @> array[v_dal, v_paneer]) then raise exception 'F3: hide cart: %', v_ids; end if;
    v_ids := array(select s.product_id from public.assistant_related(v_store, array[v_dal], 10) s);
    if v_mode = 'off' and not v_ids @> array[v_chicken, v_paneer] then raise exception 'F4: off after adding: %', v_ids; end if;
    if v_mode = 'bottom' and not pg_temp.vh_last(v_ids, v_nonveg) then raise exception 'F5: bottom after adding: %', v_ids; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or not v_ids @> array[v_paneer]) then raise exception 'F6: hide after adding: %', v_ids; end if;
    -- The monthly plan's suggestions (their monthly buys): never a hidden one.
    v_r := public.ration_plan_suggest(v_store, null, 2, null, null);
    v_ids := array(select (x->>'product_id')::uuid from jsonb_array_elements(v_r->'items') x);
    if v_mode = 'hide' and (v_ids && v_nonveg or not v_ids @> array[v_dal]) then raise exception 'F7: hide plan: %', v_r; end if;
    if v_mode = 'off' and not v_ids @> array[v_chicken] then raise exception 'F8: off plan: %', v_r; end if;
  end loop;

  -- ============================================================ G. The smart monthly list
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    perform pg_temp.vh_as(v_user);
    v_mode := core.veg_mode(v_user);
    v_r := public.monthly_list_smart(v_store, 'ten_min');
    v_ids := array(select (x->>'product_id')::uuid from jsonb_array_elements(v_r->'lines') x);
    if v_mode = 'off' and not v_ids @> v_all then raise exception 'G1: off: %', v_r; end if;
    if v_mode = 'bottom' and (not v_ids @> v_all or not pg_temp.vh_last(v_ids, v_nonveg)) then raise exception 'G2: bottom: %', v_r; end if;
    if v_mode = 'hide' and (v_ids && v_nonveg or not v_ids @> array[v_dal, v_paneer, v_soap]) then raise exception 'G3: hide: %', v_r; end if;
  end loop;
  -- A budget reaches non-veg last: room for the veg items only.
  insert into public.ration_plans (user_id, section, monthly_budget, people, items) values (c_bottom, 'ten_min', 18000 + 8500 + 19000, 2, '[]'::jsonb);
  perform pg_temp.vh_as(c_bottom);
  v_r := public.monthly_list_smart(v_store, 'ten_min');
  v_ids := array(select (x->>'product_id')::uuid from jsonb_array_elements(v_r->'lines') x);
  if array(select unnest(v_ids) order by 1) <> array(select unnest(array[v_dal, v_paneer, v_soap]) order by 1)
     or (select count(*) from jsonb_array_elements(v_r->'over_budget')) <> 3 then
    raise exception 'G4: the budget goes to veg first: %', v_r;
  end if;
  perform pg_temp.vh_as(null);

  -- ============================================================ H. Reminders
  update public.notify_settings set is_on = true, store_hours_only = false, group_items = true, skip_offers_off = false, min_gap_hours = 1;
  update public.notify_topics set status = 'paused';
  insert into public.notify_topics (key, name, occasion, date_from, date_to, mentions, opens, status, audience, sort_order)
  values ('vegtest_any_day', 'Vegtest any day', 'dates', '01-01', '12-31', '{}', 'search', 'on', 'household', 1) returning id into v_topic;
  insert into public.notify_phrases (topic_id, body, source) values (v_topic, 'The shelves are stocked for the week.', 'admin');
  delete from public.notify_sends where user_id in (c_off, c_bottom, c_hide);
  insert into public.push_tokens (user_id, token, platform)
  select x, 'ExponentPushToken[vegtest-' || left(x::text, 8) || ']', 'android' from unnest(array[c_off, c_bottom, c_hide]) x;
  -- Chicken due sooner than dal for each of them; both windows open.
  insert into public.notify_habits (user_id, item_key, product_id, buys, status, usual_gap_days, last_bought_at, last_amount, due_at, window_opens_at, stops_at)
  select x, 'p:' || v.pid, v.pid, 3, 'open', 30, now() - interval '30 days', 1, now() + v.due, now() - interval '1 day', now() + interval '10 days'
    from unnest(array[c_off, c_bottom, c_hide]) x
   cross join (values (v_chicken, interval '1 hour'), (v_dal, interval '2 days')) v(pid, due);
  perform core.notify_plan(now());
  foreach v_user in array array[c_off, c_bottom, c_hide] loop
    v_mode := core.veg_mode(v_user);
    v_ids := (select product_ids from public.notify_sends where user_id = v_user and topic_id = v_topic);
    if v_mode = 'off' and v_ids is distinct from array[v_chicken, v_dal] then raise exception 'H1: off: %', v_ids; end if;
    if v_mode = 'bottom' and v_ids is distinct from array[v_dal, v_chicken] then raise exception 'H2: bottom: %', v_ids; end if;
    if v_mode = 'hide' and v_ids is distinct from array[v_dal] then raise exception 'H3: hide: %', v_ids; end if;
    if v_mode = 'hide' and (select opens->'ready' from public.notify_sends where user_id = v_user and topic_id = v_topic) ? v_chicken::text then
      raise exception 'H4: a hidden item opens under "Ready for you"';
    end if;
  end loop;

  -- ============================================================ I. Not at a B2B shop
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind) values ('Veg Home Shop', 'VEGB1', 'B', -12.6, 130.9, 3000, 'retailer') returning id into v_shop;
  if core.veg_mode(c_hide, v_shop) <> 'off' or core.veg_mode(c_hide, v_store) <> 'hide' then raise exception 'I1: a B2B shop buys for a business'; end if;
  perform pg_temp.vh_as(c_hide);
  if (select mode from public.veg_home_for(v_shop)) <> 'off' then raise exception 'I2: search at a B2B shop'; end if;

  -- ============================================================ J. Console
  perform pg_temp.vh_as(c_off);
  begin
    perform public.admin_veg_home_settings();
    raise exception 'J1: a customer read the settings';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform pg_temp.vh_as(v_admin);
  v_r := public.admin_veg_home_settings();
  if jsonb_array_length(v_r->'no_food') <> 5 or (v_r->>'no_mark')::int < 2 or (v_r->'customers'->>'hide')::int < 1
     or (v_r->>'no_mark_food')::int < 1 then
    raise exception 'J2: the card: %', v_r;
  end if;
  begin
    perform public.admin_set_veg_home_settings(array['no-such-shelf']);
    raise exception 'J3: an unknown shelf was saved';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_n := (select count(*) from public.admin_settings_log where setting = 'veg_home');
  v_r := public.admin_set_veg_home_settings(array['household-essentials', 'vegtest-soaps', ' ']);
  if jsonb_array_length(v_r->'no_food') <> 2 or (select count(*) from public.admin_settings_log where setting = 'veg_home') <> v_n + 1
     or (select admin_id from public.admin_settings_log where setting = 'veg_home' order by id desc limit 1) is distinct from v_admin then
    raise exception 'J4: saved and logged: %', v_r;
  end if;
  perform pg_temp.vh_as(null);
end $$;
rollback;
