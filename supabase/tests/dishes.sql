-- Runs after the other tests (dishes build, 0119). Recipes from what customers buy, Cook tonight,
-- a week of meals and the festival planner: fixed rules on the customer's own purchases (not AI).
-- A customer whose orders cover sambar's staples sees sambar with the right have and need (fresh
-- items only within their keeping days), quantities scale with people and round to whole packs,
-- what is at home is not ticked, the festival plan and the upcoming festival within its days, and
-- another customer's purchases never show. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (phone) select '919999900181' where not exists (select 1 from auth.users where phone = '919999900181');
insert into auth.users (phone) select '919999900182' where not exists (select 1 from auth.users where phone = '919999900182');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_a uuid := (select id from public.profiles where phone = '919999900181');
  v_b uuid := (select id from public.profiles where phone = '919999900182');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_tpl jsonb := (select to_jsonb(o) from public.orders o where o.store_id = (select id from public.stores where code = 'RC01') order by o.created_at limit 1);
  v_sambar uuid := (select id from public.dishes where slug = 'sambar');
  v_rasam uuid := (select id from public.dishes where slug = 'rasam');
  v_fest uuid;
  v jsonb;
  v_line jsonb;
  v_n integer;
  v_err text;
  v_oid uuid;
  r record;
begin
  if v_admin is null or v_a is null or v_b is null or v_store is null or v_tpl is null or v_sambar is null then
    raise exception 'test data missing (run after the seeds and smoke.sql)';
  end if;
  update public.dish_settings set recent_days = 45, max_to_add = 3, min_have = 2, festival_days = 21 where id;
  delete from public.customer_preferences where user_id in (v_a, v_b);
  -- Everything the tests buy is in stock at RC01.
  update public.inventory i set quantity = 50, reserved = 0, listed = true
    from public.products p
   where i.product_id = p.id and i.store_id = v_store
     and p.name in ('Toor Dal', 'Dabur Hommade Tamarind Paste', 'Aachi Sambar Powder', 'Onion', 'Tomato', 'Hybrid Tomato', 'Organic Tomato',
                    'Drumstick', 'Curry Leaves', 'Organic Curry Leaves', 'Jaggery (Loose)', 'MTR Rasam Powder', 'Garlic');

  -- (Products without a photo are never offered, 0108; the catalogue seed has none for some.)
  update public.products set images = array['https://example.com/dishes-test.jpg']
   where name in ('Curry Leaves', 'Organic Curry Leaves', 'Dabur Hommade Tamarind Paste', 'Drumstick', 'Tomato', 'Jaggery (Loose)')
     and not core.has_photo(images);

  -- Orders as they are after delivery (the order's own rules are not what is tested here).
  set local session_replication_role = replica;
  for r in
    select * from (values
      -- A: sambar's staples recently, toor dal often; onions 5 days ago (keep 20 days), tomatoes 10 days ago (keep 5).
      ('a', 'Toor Dal', 1, 5), ('a', 'Toor Dal', 1, 25), ('a', 'Toor Dal', 1, 60),
      ('a', 'Dabur Hommade Tamarind Paste', 1, 5), ('a', 'Aachi Sambar Powder', 1, 5), ('a', 'Onion', 1, 5), ('a', 'Tomato', 1, 10),
      -- A, a business order: never counts.
      ('a-b2b', 'Drumstick', 2, 1),
      -- B: the fresh things A lacks, yesterday. A must never see them.
      ('b', 'Drumstick', 2, 1), ('b', 'Tomato', 1, 1), ('b', 'Curry Leaves', 1, 1)
    ) as x(who, product, qty, days_ago)
  loop
    v_oid := gen_random_uuid();
    insert into public.orders
    select (jsonb_populate_record(null::public.orders, v_tpl || jsonb_build_object(
              'id', v_oid, 'order_number', 'DSH' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
              'user_id', case when r.who = 'b' then v_b else v_a end, 'status', 'delivered',
              'channel', case when r.who = 'a-b2b' then 'b2b' else 'ten_min' end,
              'created_at', now() - make_interval(days => r.days_ago), 'delivered_at', now() - make_interval(days => r.days_ago)))).*;
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount)
    select v_oid, p.id, p.name, p.unit_label, r.qty, p.price, p.mrp, p.price * r.qty, p.price * r.qty, 0
      from public.products p where p.name = r.product and p.owner_store_id is null limit 1;
  end loop;
  set local session_replication_role = origin;

  -- 1. You're close to these dishes (customer A).
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v := public.dishes_close_to(v_store, 6);
  v_line := (select e from jsonb_array_elements(v) e where e->>'slug' = 'sambar');
  if v_line is null then raise exception 'sambar not offered: %', v; end if;
  if v_line->'have' <> '["Toor dal", "Tamarind", "Sambar powder", "Onions"]'::jsonb then
    raise exception 'sambar have wrong: %', v_line->'have';
  end if;
  if (select jsonb_agg(e->'label') from jsonb_array_elements(v_line->'need') e) <> '["Drumsticks", "Tomatoes", "Curry leaves"]'::jsonb then
    raise exception 'sambar need wrong (tomatoes are past their keeping days; the business order does not count): %', v_line->'need';
  end if;
  if (v_line->>'items_to_add')::int <> 3 or (v_line->>'total')::bigint <> (select sum((e->>'line_total')::bigint) from jsonb_array_elements(v_line->'need') e) then
    raise exception 'sambar total wrong: %', v_line;
  end if;
  if exists (select 1 from jsonb_array_elements(v_line->'need') e where e->>'product_id' is null or (e->>'quantity')::int < 1) then
    raise exception 'a need line without a product in stock: %', v_line->'need';
  end if;
  if (select (e->>'quantity')::int from jsonb_array_elements(v_line->'need') e where e->>'label' = 'Drumsticks') <> 1 then
    raise exception '4 people need 200 g drumsticks: one 250 g pack';
  end if;
  if v_line->>'why' <> 'You often buy toor dal' then raise exception 'why: %', v_line->>'why'; end if;
  if exists (select 1 from jsonb_array_elements(v) e where (e->>'items_to_add')::int > 3 or (e->>'items_to_add')::int < 1) then
    raise exception 'a dish needing more than 3 items (or none) shown: %', v;
  end if;
  -- Fewest items to add first.
  if exists (select 1 from jsonb_array_elements(v) with ordinality a(e, i) join jsonb_array_elements(v) with ordinality b(e, i) on b.i = a.i + 1
              where (a.e->>'items_to_add')::int > (b.e->>'items_to_add')::int) then
    raise exception 'not ordered by items to add: %', v;
  end if;
  -- The setting: at most 2 to add hides sambar.
  update public.dish_settings set max_to_add = 2 where id;
  if exists (select 1 from jsonb_array_elements(public.dishes_close_to(v_store, 6)) e where e->>'slug' = 'sambar') then
    raise exception 'max_to_add 2 still shows sambar (3 to add)';
  end if;
  update public.dish_settings set max_to_add = 3 where id;
  -- Personal suggestions off: no row.
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_a, false);
  if public.dishes_close_to(v_store, 6) <> '[]'::jsonb then raise exception 'personal suggestions off still shows dishes'; end if;
  if exists (select 1 from jsonb_array_elements(public.cook_tonight(v_sambar, 4, v_store)->'lines') e where (e->>'have')::boolean) then
    raise exception 'personal suggestions off still says "already have"';
  end if;
  delete from public.customer_preferences where user_id = v_a;

  -- 2. Cook tonight: pantry-aware, quantities scale with people.
  v := public.cook_tonight(v_sambar, 4, v_store);
  v_line := (select e from jsonb_array_elements(v->'lines') e where e->>'label' = 'Toor dal');
  if not (v_line->>'have')::boolean or (v_line->>'suggested')::boolean or v_line->>'amount' <> '160 g' then
    raise exception 'toor dal for 4: %', v_line;
  end if;
  v_line := (select e from jsonb_array_elements(v->'lines') e where e->>'label' = 'Tomatoes');
  if (v_line->>'have')::boolean or not (v_line->>'suggested')::boolean or v_line->'product' = 'null'::jsonb then
    raise exception 'tomatoes for 4 (bought 10 days ago: not at home): %', v_line;
  end if;
  if exists (select 1 from jsonb_array_elements(v->'lines') e where ((e->>'optional')::boolean or (e->>'basic')::boolean) and (e->>'suggested')::boolean) then
    raise exception 'garnish or a kitchen basic ticked: %', v->'lines';
  end if;
  if (v->>'total')::bigint <> (select sum((e->>'line_total')::bigint) from jsonb_array_elements(v->'lines') e where (e->>'suggested')::boolean) then
    raise exception 'cook tonight total: %', v;
  end if;
  v := public.cook_tonight(v_sambar, 8, v_store);
  if (select e->>'amount' from jsonb_array_elements(v->'lines') e where e->>'label' = 'Toor dal') <> '320 g'
     or (select (e->>'quantity')::int from jsonb_array_elements(v->'lines') e where e->>'label' = 'Drumsticks') <> 2 then
    raise exception 'sambar for 8 (320 g dal, 400 g drumsticks: two 250 g packs): %', v->'lines';
  end if;
  v := public.cook_tonight(v_sambar, 2, v_store);
  if (select e->>'amount' from jsonb_array_elements(v->'lines') e where e->>'label' = 'Toor dal') <> '80 g'
     or (select (e->>'quantity')::int from jsonb_array_elements(v->'lines') e where e->>'label' = 'Drumsticks') <> 1 then
    raise exception 'sambar for 2: %', v->'lines';
  end if;
  begin
    perform public.cook_tonight(gen_random_uuid(), 4, v_store);
    raise exception 'an unknown dish answered';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise; end if;
  end;

  -- 3. A week of meals: sambar twice and rasam once for 4, the same product added up into one line.
  v := public.plan_meals(array[v_sambar, v_sambar, v_rasam], 4, v_store);
  if (select count(*) from jsonb_array_elements(v->'lines') e where e->'for' ? 'Tomatoes') <> 1 then
    raise exception 'tomatoes not one line: %', v->'lines';
  end if;
  if (select jsonb_array_length(e->'dishes') from jsonb_array_elements(v->'lines') e where e->'for' ? 'Tomatoes') <> 2 then
    raise exception 'tomatoes line should name sambar and rasam: %', v->'lines';
  end if;
  if (select (e->>'quantity')::int from jsonb_array_elements(v->'lines') e where e->'for' ? 'Drumsticks') <> 2 then
    raise exception 'two sambars for 4 need 400 g drumsticks: two packs';
  end if;
  if not (v->'have') ? 'Toor dal' or exists (select 1 from jsonb_array_elements(v->'lines') e where e->'for' ? 'Toor dal') then
    raise exception 'toor dal is at home: %', v;
  end if;

  -- 4. Another customer's purchases never show: B has bought nothing of sambar's staples.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  if exists (select 1 from jsonb_array_elements(public.dishes_close_to(v_store, 6)) e where e->>'slug' = 'sambar') then
    raise exception 'B sees sambar from A''s purchases';
  end if;
  v := public.cook_tonight(v_sambar, 4, v_store);
  if (select (e->>'have')::boolean from jsonb_array_elements(v->'lines') e where e->>'label' = 'Toor dal')
     or not (select (e->>'have')::boolean from jsonb_array_elements(v->'lines') e where e->>'label' = 'Drumsticks') then
    raise exception 'B''s pantry wrong (B bought drumsticks, never toor dal): %', v->'lines';
  end if;

  -- 5. Festivals: only a test festival is switched on; today + 10 is upcoming, today + 25 is not.
  update public.festivals set active = false;
  insert into public.festivals (slug, name, short_line, region, sort_order) values ('test-fest', 'Test festival', 'A test', 'Hyderabad', 0)
  returning id into v_fest;
  insert into public.festival_dates (festival_id, day) values (v_fest, core.ist_today() + 10), (v_fest, (core.ist_today() - interval '1 year')::date);
  insert into public.festival_items (festival_id, sort_order, label, words, category_slug, quantity, unit, optional) values
    (v_fest, 1, 'Jaggery', array['jaggery'], null, 1000, 'g', false),
    (v_fest, 2, 'Sesame seeds', array['sesame seeds'], null, 250, 'g', false),
    (v_fest, 3, 'Drumsticks', array['drumstick'], 'vegetables-fruits', 500, 'g', true);
  -- A bought jaggery 3 days before last year's festival.
  set local session_replication_role = replica;
  insert into public.orders
  select (jsonb_populate_record(null::public.orders, v_tpl || jsonb_build_object(
            'id', gen_random_uuid(), 'order_number', 'DSHF' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10), 'user_id', v_a,
            'status', 'delivered', 'channel', 'two_day',
            'created_at', core.ist_day_start((core.ist_today() - interval '1 year')::date - 3) + interval '10 hours'))).*;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount)
  select (select o.id from public.orders o where o.user_id = v_a and o.order_number like 'DSHF%'), p.id, p.name, p.unit_label, 3, p.price, p.mrp, p.price * 3, p.price * 3, 0
    from public.products p where p.name = 'Jaggery (Loose)';
  set local session_replication_role = origin;

  perform set_config('request.jwt.claim.sub', v_a::text, true);
  v := public.upcoming_festival(v_store);
  if v is null or v->>'slug' <> 'test-fest' or v->>'title' <> 'Test festival is coming up' or (v->>'day')::date <> core.ist_today() + 10 then
    raise exception 'upcoming festival: %', v;
  end if;
  if jsonb_array_length(v->'preview') <> 1 or v->'preview'->0->>'label' <> 'Jaggery' then
    raise exception 'preview: only jaggery is ticked and in stock: %', v->'preview';
  end if;
  v := public.festival_plan(v_fest, 8, v_store);
  v_line := (select e from jsonb_array_elements(v->'lines') e where e->>'label' = 'Jaggery');
  if v_line->>'amount' <> '2 kg' or v_line->'product' = 'null'::jsonb then raise exception 'jaggery for 8: %', v_line; end if;
  if (select (e->>'suggested')::boolean from jsonb_array_elements(v->'lines') e where e->>'label' = 'Drumsticks') then
    raise exception 'an optional festival item ticked';
  end if;
  if not (v->'unavailable') ? 'Sesame seeds' then raise exception 'sesame (not stocked) should be unavailable: %', v; end if;
  if (public.festival_plan(v_fest, 4, v_store)->'lines'->0->>'amount') <> '1 kg' then raise exception 'jaggery for 4'; end if;
  if v->'last_time' is null or not exists (select 1 from jsonb_array_elements(v->'last_time'->'items') e where e->>'name' = 'Jaggery (Loose)' and (e->>'quantity')::int = 3) then
    raise exception 'last year''s festival list: %', v->'last_time';
  end if;
  if (select count(*) from jsonb_array_elements(public.festivals_coming(6)) e) <> 1 then raise exception 'festivals coming: %', public.festivals_coming(6); end if;
  -- B never sees A's festival buying.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  if public.festival_plan(v_fest, 4, v_store)->'last_time' <> 'null'::jsonb then raise exception 'B sees A''s festival buying'; end if;
  update public.festival_dates set day = core.ist_today() + 25 where festival_id = v_fest and day = core.ist_today() + 10;
  if public.upcoming_festival(v_store) is not null then raise exception 'a festival 25 days away is not upcoming (21 days)'; end if;
  update public.dish_settings set festival_days = 30 where id;
  if public.upcoming_festival(v_store)->>'slug' <> 'test-fest' then raise exception 'festival_days 30 should show it'; end if;

  -- 6. Visitors: the recipe book and Cook tonight work (no pantry); the dishes row needs a login.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  if jsonb_array_length(public.dishes_list(null)) < 40 then raise exception 'recipe book for visitors'; end if;
  if exists (select 1 from jsonb_array_elements(public.cook_tonight(v_sambar, 4, v_store)->'lines') e where (e->>'have')::boolean) then
    raise exception 'a visitor has a pantry';
  end if;
  begin
    perform public.dishes_close_to(v_store, 6);
    raise exception 'visitors reached the dishes row';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- 7. The Console: admins edit; customers are refused.
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  begin
    perform public.admin_dishes();
    raise exception 'a customer read the recipe book admin';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_dish_save(jsonb_build_object('slug', 'test-dish', 'name', 'Test dish', 'cuisine', 'Everyday', 'meals', jsonb_build_array('lunch'),
         'ingredients', jsonb_build_array(jsonb_build_object('label', 'Toor dal', 'words', jsonb_build_array(' Toor Dal ', ''), 'category_slug', 'atta-rice-dal',
                                                             'per_person', 40, 'unit', 'g'))));
  if v->'ingredients'->0->'words' <> '["toor dal"]'::jsonb or v->>'updated_by' <> v_admin::text then raise exception 'dish save: %', v; end if;
  begin
    perform public.admin_dish_save(jsonb_build_object('slug', 'sambar', 'name', 'Copy', 'cuisine', 'Everyday', 'meals', jsonb_build_array('lunch'),
         'ingredients', jsonb_build_array(jsonb_build_object('label', 'Dal', 'words', jsonb_build_array('dal'), 'per_person', 40, 'unit', 'g'))));
    raise exception 'a second sambar saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'SLUG_TAKEN' then raise; end if;
  end;
  begin
    perform public.admin_dish_save(jsonb_build_object('id', v->>'id', 'slug', 'test-dish', 'name', 'Test dish', 'cuisine', 'Everyday', 'meals', jsonb_build_array('lunch'),
         'ingredients', jsonb_build_array(jsonb_build_object('label', 'Dal', 'words', jsonb_build_array('dal'), 'per_person', 40, 'unit', 'cups'))));
    raise exception 'a unit that is not g, ml, piece or bunch saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  if v->>'reviewed_by' <> v_admin::text then raise exception 'saving a dish is the admin''s review'; end if;
  if exists (select 1 from public.dishes where slug = 'sambar' and reviewed_at is not null) then raise exception 'a seeded dish counts as reviewed'; end if;
  perform public.admin_dish_reviewed(v_sambar);
  if (select reviewed_by from public.dishes where id = v_sambar) is distinct from v_admin then raise exception 'Reviewed not recorded under the admin'; end if;
  perform public.admin_dish_set_active((v->>'id')::uuid, false);
  if exists (select 1 from jsonb_array_elements(public.dishes_list(null)) e where e->>'slug' = 'test-dish') then raise exception 'switched-off dish listed'; end if;
  v := public.admin_dish_matches(array['tomato'], 'vegetables-fruits', array['cherry'], v_store);
  if (v->>'count')::int < 1 or exists (select 1 from jsonb_array_elements(v->'products') e where e->>'name' ilike '%cherry%') then
    raise exception 'matches preview: %', v;
  end if;
  perform public.admin_dish_settings_set(30, 2, 2, 14);
  if (select recent_days from public.dish_settings) <> 30 or not exists (select 1 from public.admin_settings_log where setting = 'dishes' and admin_id = v_admin) then
    raise exception 'settings not saved or not in the settings log';
  end if;
  v := public.admin_festival_save(jsonb_build_object('slug', 'test-fest-2', 'name', 'Another test', 'dates', jsonb_build_array(jsonb_build_object('day', '2030-01-01')),
         'items', jsonb_build_array(jsonb_build_object('label', 'Jaggery', 'words', jsonb_build_array('jaggery'), 'quantity', 500, 'unit', 'g')),
         'dish_ids', jsonb_build_array(v_sambar)));
  if jsonb_array_length(v->'dates') <> 1 or v->'dish_ids' <> jsonb_build_array(v_sambar) then raise exception 'festival save: %', v; end if;
  begin
    perform public.admin_festival_save(jsonb_build_object('id', v->>'id', 'slug', 'test-fest-2', 'name', 'Another test',
         'dates', jsonb_build_array(jsonb_build_object('day', '2030-01-01'), jsonb_build_object('day', '2030-02-01'))));
    raise exception 'two dates in one year saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'ONE_DATE_A_YEAR' then raise; end if;
  end;
  raise notice 'dishes: ok';
end $$;
rollback;

-- The seeded recipe book and festivals as loaded (outside the rolled-back block above).
do $$
begin
  if (select count(*) from public.dishes where active) < 40 then raise exception 'recipe book has fewer than 40 dishes'; end if;
  if exists (select 1 from public.dishes d where not exists (select 1 from public.dish_ingredients i where i.dish_id = d.id and not i.optional and not i.basic)) then
    raise exception 'a dish without main ingredients';
  end if;
  if (select count(distinct f.slug) from public.festivals f join public.festival_dates fd on fd.festival_id = f.id) < 10 then
    raise exception 'festivals without dates';
  end if;
  if exists (select 1 from public.festival_dates where extract(year from day) not in (2026, 2027)) then raise exception 'a seeded date outside 2026-2027'; end if;
end $$;
