-- Runs after the other tests (0079). The shelf guide: the register (Off), the ranking on known picks
-- (a frequent item in easy, a rare one far, chilled and frozen in the fridge list, heavy marked
-- "keep low", sizes of one product as one item, bought together, the forecast), a new store
-- starting from the Hyderabad stores' average, the approval (admins only; staff never read the
-- reasons; staff see only accepted lists), Done ticks by the person, this week's changes, the
-- weekly job, and that nothing else changes. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- An order placed p_days_ago days ago with one line per product (quantity 1, or 3 for the first).
create function pg_temp.sg_order(p_store uuid, p_user uuid, p_days_ago numeric, p_products uuid[], p_status text default 'delivered')
returns uuid language plpgsql as $$
declare
  v uuid;
  i integer;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
  values (p_user, p_store, jsonb_build_object('pincode', '500001', 'city', 'Test'), p_status::public.order_status, 'cod', 10000, 10000,
          now() - make_interval(secs => p_days_ago * 86400), case when p_status = 'delivered' then now() - make_interval(secs => p_days_ago * 86400) + interval '20 minutes' end)
  returning id into v;
  for i in 1 .. cardinality(p_products) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v, p_products[i], 'Shelf test item', '1 kg', case when i = 1 then 3 else 1 end, 5000, 5000, 5000);
  end loop;
  return v;
end;
$$;

-- What moves money, stock, orders, prices or people.
create function pg_temp.sg_state() returns text language sql stable as $$
  select md5(concat_ws('|',
    (select sum(quantity) || '/' || sum(reserved) || '/' || count(*) filter (where listed) || '/' || count(bin) from public.inventory),
    (select count(*) from public.stock_movements), (select sum(price) || '/' || sum(mrp) from public.products),
    (select md5(string_agg(id || status::text || coalesce(rider_id::text, '') || total, ',' order by id)) from public.orders),
    (select count(*) from public.purchase_orders), (select string_agg(id || role::text, ',' order by id) from public.profiles),
    (select sum(wallet_balance) from public.profiles)));
$$;

-- 1. The register and the helpers
do $$
begin
  if (select mode from public.ai_features where key = 'shelf_guide') <> 'off' or (select route from public.ai_features where key = 'shelf_guide') <> '{local}' then
    raise exception 'shelf_guide must start off';
  end if;
  if (select weeks || '/' || easy_share || '/' || middle_share || '/' || min_orders || '/' || average_place || '/' || heavy_grams from public.shelf_guide_settings)
     <> '4/0.500/0.300/100/Hyderabad/5000' then
    raise exception 'settings defaults wrong';
  end if;
  if public.shelf_weight_grams('5 kg', null, null) <> 5000 or public.shelf_weight_grams('4 x 200 ml', null, null) <> 800
     or public.shelf_weight_grams('x', 2000, 'g') <> 2000 or public.shelf_weight_grams('6 pcs', null, null) is not null then
    raise exception 'pack weight wrong';
  end if;
  if public.shelf_cold_guess('Toned Milk', 'dairy-bread-eggs-milk') <> 'chilled' or public.shelf_cold_guess('Vanilla Tub', 'ice-creams-more-tubs') <> 'frozen'
     or public.shelf_cold_guess('Frozen Peas', 'vegetables-fruits-frozen-veg') <> 'frozen' or public.shelf_cold_guess('Rose Syrup', 'ice-creams-more-syrups') is not null
     or public.shelf_cold_guess('Toor Dal', 'atta-rice-dal-dal') is not null or public.shelf_cold_guess('Rava Idli Mix', 'instant-food-idli-dosa-batter') is not null then
    raise exception 'cold guess wrong';
  end if;
  -- Sunday 23:00 India time is still the week that started on Monday the 9th; Monday 00:30 starts the next.
  if public.shelf_week_start('2026-11-15 23:00+05:30') <> '2026-11-09' or public.shelf_week_start('2026-11-16 00:30+05:30') <> '2026-11-16' then
    raise exception 'week start wrong';
  end if;
  raise notice 'register and helpers OK';
end $$;

-- 2. Ranking, approval, staff lists, Done ticks, this week's changes, the job
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_staff uuid;
  v_other uuid;
  v_store uuid;
  v_far_store uuid := (select id from public.stores where code = 'RC01');
  c_dal uuid := (select id from public.categories where slug = 'atta-rice-dal-dal');
  c_milk uuid := (select id from public.categories where slug = 'dairy-bread-eggs-milk');
  c_ice uuid := (select id from public.categories where slug = 'ice-creams-more-tubs');
  pA uuid; pH uuid; pB uuid; pP uuid; pC uuid; pN uuid; pM uuid; pI uuid; pS1 uuid; pS5 uuid;
  v_group uuid;
  g1 uuid; g2 uuid; g3 uuid; g4 uuid;
  i integer;
  v jsonb;
  r record;
  v_before text;
  v_n integer;
  v_list text;
begin
  insert into auth.users (phone) values ('919999907901'), ('919999907902');
  v_staff := (select id from public.profiles where phone = '919999907901');
  v_other := (select id from public.profiles where phone = '919999907902');
  update public.profiles set role = 'store_staff', full_name = 'Shelf Staff' where id = v_staff;
  update public.profiles set role = 'store_staff' where id = v_other;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, lat, lng, kind) values ('Shelf Test', 'SHG1', 'Test road, Bengaluru', 12.97, 77.6, 'dark_store') returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff'), (v_far_store, v_other, 'staff');
  delete from public.inventory where store_id = v_store;   -- only this test's items are listed here

  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Often Dal', 'sg-often-dal', '1 kg', 6000, 5000) returning id into pA;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Heavy Rice', 'sg-heavy-rice', '10 kg', 60000, 50000) returning id into pH;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Rising Poha', 'sg-rising-poha', '500 g', 6000, 5000) returning id into pB;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Pair Pickle', 'sg-pair-pickle', '200 g', 6000, 5000) returning id into pP;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Rare Jam', 'sg-rare-jam', '200 g', 6000, 5000) returning id into pC;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Never Sold', 'sg-never-sold', '100 g', 6000, 5000) returning id into pN;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_milk, 'SG Milk', 'sg-milk', '500 ml', 3000, 2800) returning id into pM;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_ice, 'SG Kesar Tub', 'sg-kesar-tub', '1 L', 30000, 25000) returning id into pI;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Sugar 1 kg', 'sg-sugar-1kg', '1 kg', 6000, 5000) returning id into pS1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Sugar 5 kg', 'sg-sugar-5kg', '5 kg', 30000, 25000) returning id into pS5;
  -- Two sizes of one product (live group): one item on the shelf.
  insert into public.product_groups (name, kind, status) values ('SG Sugar', 'branded', 'ok') returning id into v_group;
  update public.products set group_id = v_group, size_amount = 1000, size_unit = 'g', size_sort = 1 where id = pS1;
  update public.products set group_id = v_group, size_amount = 5000, size_unit = 'g', size_sort = 2 where id = pS5;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_store, x, 50, true from unnest(array[pA, pH, pB, pP, pC, pN, pM, pI, pS1, pS5]) x;

  -- 4 weeks of picks: A in 30 orders, H in 20, sugar in 12 (8 of 1 kg, 4 of 5 kg), B in 8, P in 4
  -- (always with A), C in 1, milk in 15, ice cream in 3. Not counted: cancelled orders and older ones.
  for i in 1 .. 30 loop
    perform pg_temp.sg_order(v_store, v_user, i * 0.9, case when i <= 4 then array[pA, pP] else array[pA] end);
  end loop;
  for i in 1 .. 20 loop perform pg_temp.sg_order(v_store, v_user, i * 1.1, array[pH] || case when i <= 15 then array[pM] else '{}'::uuid[] end); end loop;
  for i in 1 .. 8 loop perform pg_temp.sg_order(v_store, v_user, i * 2, array[pS1]); end loop;
  for i in 1 .. 4 loop perform pg_temp.sg_order(v_store, v_user, i * 3, array[pS5]); end loop;
  for i in 1 .. 8 loop perform pg_temp.sg_order(v_store, v_user, i * 2.5, array[pB] || case when i <= 3 then array[pI] else '{}'::uuid[] end); end loop;
  perform pg_temp.sg_order(v_store, v_user, 5, array[pC]);
  for i in 1 .. 10 loop perform pg_temp.sg_order(v_store, v_user, 2, array[pC], 'cancelled'); end loop;
  for i in 1 .. 20 loop perform pg_temp.sg_order(v_store, v_user, 35, array[pC]); end loop;
  -- The forecast says B (6 units a week lately: 3 a line) will sell 18 next week: a peak, scored
  -- double (the most it counts), which takes it from far to the middle.
  insert into public.demand_forecasts (store_id, product_id, as_of, level, dow_index, forecast, next_7, next_14, history_days, observed_days,
                                       censored_days, adjusted_days, wanted_while_out, units_history)
  values (v_store, pB, current_date, 0.86, array_fill(1::numeric, array[7]), array_fill(2.57::numeric, array[14]), 18, 36, 56, 56, 0, 0, 0, 24);

  v_before := pg_temp.sg_state();

  -- Off: nothing to see, nothing made, the job does nothing.
  if not (public.admin_shelf_guide(v_store)->>'off')::boolean then raise exception 'guide should be off'; end if;
  begin
    perform public.admin_shelf_make(v_store);
    raise exception 'made a guide while off';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  if public.run_shelf_guide_weekly() <> 0 or exists (select 1 from public.shelf_guides) then raise exception 'the weekly job ran while off'; end if;

  perform public.admin_update_ai_feature('shelf_guide', '{"mode": "on"}');
  perform public.admin_shelf_settings_update('{"min_orders": 10}');
  begin
    perform public.admin_shelf_settings_update('{"easy_share": 0.9, "middle_share": 0.5}');
    raise exception 'shares over 100%% accepted';
  exception when others then
    if sqlerrm <> 'INVALID_SETTING' then raise; end if;
  end;

  -- The ranking.
  for r in select * from public.shelf_guide_core(v_store) loop
    v_list := case r.item_key when pA then 'easy' when pH then 'easy' when pB then 'middle' when v_group then 'middle' when pP then 'middle'
                              when pC then 'far' when pN then 'far' when pM then 'fridge' when pI then 'fridge' end;
    if v_list is null or r.list <> v_list then raise exception '% landed in %, expected %: %', r.name, r.list, v_list, r.reasons; end if;
  end loop;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = pA;
  if (r.reasons->>'picks')::int <> 30 or r.rank <> 1 or r.reasons->>'basis' <> 'own' or r.reasons->'bought_with'->0->>'name' <> 'SG Pair Pickle'
     or (r.reasons->'bought_with'->0->>'orders')::int <> 4 or r.heavy then
    raise exception 'A reasons wrong: %', r.reasons;
  end if;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = pH;
  if not r.heavy or not (r.reasons->>'heavy')::boolean or (r.reasons->>'weight_g')::int <> 10000 or r.rank <> 2 then raise exception 'heavy rice wrong: % %', r.heavy, r.reasons; end if;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = v_group;
  if r.name <> 'SG Sugar' or r.sizes <> array['1 kg', '5 kg'] or r.product_ids <> array[pS1, pS5] or (r.reasons->>'picks')::int <> 12 or not r.heavy
     or jsonb_array_length(r.reasons->'by_size') <> 2 or (r.reasons->'by_size'->1->>'picks')::int <> 4 then
    raise exception 'sizes not one item: % %', r.sizes, r.reasons;
  end if;
  if exists (select 1 from public.shelf_guide_core(v_store) c where c.item_key in (pS1, pS5)) then raise exception 'a size listed on its own'; end if;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = pB;
  if not (r.reasons->>'peak')::boolean or (r.reasons->>'forecast_change')::numeric <> 1 or (r.reasons->>'forecast_next_7')::numeric <> 18
     or r.reasons->>'list_by_picks' <> 'middle' then
    raise exception 'forecast not used: %', r.reasons;
  end if;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = pP;
  if r.reasons->>'list_by_picks' <> 'far' or r.reasons->'together'->>'name' <> 'SG Often Dal' or (r.reasons->'together'->>'orders')::int <> 4 then
    raise exception 'bought-together move wrong: %', r.reasons;
  end if;
  select * into r from public.shelf_guide_core(v_store) c where c.item_key = pC;
  if (r.reasons->>'picks')::int <> 1 then raise exception 'cancelled or old orders counted: %', r.reasons; end if;
  if (select c.cold from public.shelf_guide_core(v_store) c where c.item_key = pM) <> 'chilled'
     or (select c.cold from public.shelf_guide_core(v_store) c where c.item_key = pI) <> 'frozen'
     or (select (c.reasons->>'rank')::int from public.shelf_guide_core(v_store) c where c.item_key = pM) <> 1 then
    raise exception 'fridge list wrong';
  end if;
  raise notice 'ranking OK';

  -- Make this week's guide now: stored as a recommendation waiting for an admin.
  g1 := public.admin_shelf_make(v_store);
  select * into r from public.ai_recommendations where id = (select recommendation_id from public.shelf_guides where id = g1);
  if r.feature <> 'shelf_guide' or r.status <> 'pending' or r.requested_by <> v_admin or r.subject_id <> g1::text or r.service_version <> 'shelf_rank_v1'
     or r.output->'items'->>(pA::text) <> 'easy' or (r.output->'lists'->>'fridge')::int <> 2 or r.input_summary->>'basis' <> 'own' then
    raise exception 'recommendation wrong: %', to_jsonb(r);
  end if;
  v := public.admin_shelf_guide(v_store);
  if v->'guide'->>'id' <> g1::text or v->'guide'->>'status' <> 'pending' or jsonb_array_length(v->'items') <> 9 or v->'items'->0->'reasons'->>'picks' is null then
    raise exception 'admin view wrong: %', v - 'items';
  end if;

  -- Store staff: no reasons, nothing until an admin accepts.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.staff_shelf_lists(v_store);
  if v->'guide' <> 'null'::jsonb or jsonb_array_length(v->'lists') <> 0 then raise exception 'staff saw a guide nobody accepted: %', v; end if;
  begin
    perform public.admin_shelf_guide(v_store);
    raise exception 'staff read the reasons';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_shelf_decide(g1, 'accept');
    raise exception 'staff accepted a guide';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_shelf_set_list(g1, pC, 'easy');
    raise exception 'staff changed a guide';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'set local role authenticated';
  if exists (select 1 from public.shelf_guide_items) or exists (select 1 from public.shelf_guides) or exists (select 1 from public.ai_recommendations where feature = 'shelf_guide')
     or exists (select 1 from public.shelf_guide_settings) then
    raise exception 'staff can read the guide''s tables';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.staff_shelf_lists(v_store);
    raise exception 'staff of another store read the lists';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- The admin accepts all.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.admin_shelf_decide(g1, 'accept') <> 'accepted' then raise exception 'accept all should be Accepted'; end if;
  select * into r from public.ai_recommendations where id = (select recommendation_id from public.shelf_guides where id = g1);
  if r.status <> 'accepted' or r.decided_by <> v_admin or r.applied->>'shelf_guide_id' <> g1::text then raise exception 'decision not recorded: %', to_jsonb(r); end if;
  if exists (select 1 from public.shelf_guide_items where guide_id = g1 and final is distinct from suggested) then raise exception 'accepted lists differ'; end if;
  begin
    perform public.admin_shelf_decide(g1, 'reject');
    raise exception 'decided twice';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- Staff now see the three lists and the fridge: names and sizes only.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.staff_shelf_lists(v_store);
  if v->'guide'->>'id' <> g1::text or not (v->'guide'->>'first')::boolean or jsonb_array_length(v->'lists') <> 4
     or (select string_agg(l->>'list', ',') from jsonb_array_elements(v->'lists') l) <> 'easy,middle,far,fridge'
     or (select string_agg(it->>'name', ',' order by it->>'name') from jsonb_array_elements(v->'lists'->0->'items') it) <> 'SG Heavy Rice,SG Often Dal'
     or not exists (select 1 from jsonb_array_elements(v->'lists'->0->'items') it where it->>'name' = 'SG Heavy Rice' and (it->>'heavy')::boolean)
     or not exists (select 1 from jsonb_array_elements(v->'lists'->3->'items') it where it->>'name' = 'SG Kesar Tub' and it->>'cold' = 'frozen') then
    raise exception 'staff lists wrong: %', v;
  end if;
  if v::text ~ '"(reasons|score|rank|picks|bought_with|forecast[a-z_0-9]*|per_week|weight_g)"' then raise exception 'staff saw reasons or numbers: %', v; end if;
  if exists (select 1 from jsonb_array_elements(v->'lists') l, jsonb_array_elements(l->'items') it where it->>'change' is not null) then
    raise exception 'the first guide has no changes to show';
  end if;
  -- Done for a whole list, by the person; a tick per item is for changes only.
  perform public.staff_shelf_done(g1, 'easy');
  if (select done_by from public.shelf_guide_done where guide_id = g1 and list = 'easy' and item_key is null) <> v_staff then raise exception 'list tick not recorded'; end if;
  if not (public.staff_shelf_lists(v_store)->'lists'->0->>'done')::boolean or public.staff_shelf_lists(v_store)->'lists'->0->>'done_by' <> 'Shelf Staff' then
    raise exception 'list tick not shown';
  end if;
  begin
    perform public.staff_shelf_done(g1, 'easy', pA);
    raise exception 'ticked an item that did not change';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.staff_shelf_done(g1, 'middle');
    raise exception 'staff of another store ticked';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if pg_temp.sg_state() <> v_before then raise exception 'making or accepting the guide changed stock, orders, prices or people'; end if;
  raise notice 'first guide, approval and staff lists OK';

  -- Next week's picture: the jam sells now (40 orders), milk goes on a shelf (admin's word), and the
  -- admin moves the never-sold item to the middle before accepting (Edited).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  for i in 1 .. 40 loop perform pg_temp.sg_order(v_store, v_user, 0.5, array[pC]); end loop;
  v_before := pg_temp.sg_state();
  perform public.admin_shelf_set_cold(pM, 'none');
  begin
    perform public.admin_shelf_set_cold(pM, 'warm');
    raise exception 'bad cold accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  g2 := public.admin_shelf_make(v_store);
  perform public.admin_shelf_set_list(g2, pN, 'middle');
  perform public.admin_shelf_set_list(g2, pA, (select suggested from public.shelf_guide_items where guide_id = g2 and item_key = pA));   -- the same: no change
  v := public.admin_shelf_guide(v_store);
  if v->>'compared_with' <> g1::text or (select it->>'previous' from jsonb_array_elements(v->'items') it where it->>'key' = pC::text) <> 'far' then
    raise exception 'admin should see the change against the accepted guide: %', v - 'items';
  end if;
  if public.admin_shelf_decide(g2, 'accept', 'Never-sold item near the till') <> 'edited' then raise exception 'a change should make it Edited'; end if;
  if (select status from public.ai_recommendations where id = (select recommendation_id from public.shelf_guides where id = g2)) <> 'edited'
     or (select previous_guide_id from public.shelf_guides where id = g2) <> g1
     or (select final from public.shelf_guide_items where guide_id = g2 and item_key = pN) <> 'middle'
     or (select final from public.shelf_guide_items where guide_id = g2 and item_key = pC) <> 'easy'
     or (select final from public.shelf_guide_items where guide_id = g2 and item_key = pA) <> 'easy' then
    raise exception 'edited guide wrong';
  end if;

  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.staff_shelf_lists(v_store);
  if v->'guide'->>'id' <> g2::text or (v->'guide'->>'first')::boolean then raise exception 'staff should see the new guide: %', v->'guide'; end if;
  select it into r from jsonb_array_elements(v->'lists'->0->'items') it where it->>'name' = 'SG Rare Jam';
  if r.it->>'change' <> 'moved' or r.it->>'from' <> 'far' then raise exception 'jam move not highlighted: %', r.it; end if;
  if v->'lists'->0->'items'->0->>'name' <> 'SG Rare Jam' then raise exception 'changes should come first: %', v->'lists'->0; end if;
  if (select it->>'from' from jsonb_array_elements(v->'lists') l, jsonb_array_elements(l->'items') it where it->>'name' = 'SG Milk') <> 'fridge'
     or (select it->>'from' from jsonb_array_elements(v->'lists'->1->'items') it where it->>'name' = 'SG Never Sold') <> 'far'
     or (select it->>'change' from jsonb_array_elements(v->'lists'->0->'items') it where it->>'name' = 'SG Often Dal') is not null
     or (v->'lists'->0->>'changes')::int < 1 then
    raise exception 'changes wrong: %', v;
  end if;
  if (v->'lists'->0->>'done')::boolean then raise exception 'last week''s tick carried over'; end if;
  perform public.staff_shelf_done(g2, 'easy', pC);
  if (select done_by from public.shelf_guide_done where guide_id = g2 and item_key = pC) <> v_staff
     or not (select (it->>'done')::boolean from jsonb_array_elements(public.staff_shelf_lists(v_store)->'lists'->0->'items') it where it->>'name' = 'SG Rare Jam') then
    raise exception 'change tick not recorded';
  end if;
  perform public.staff_shelf_done(g2, 'easy', pC, false);
  if exists (select 1 from public.shelf_guide_done where guide_id = g2 and item_key = pC) then raise exception 'untick did not work'; end if;
  begin
    perform public.staff_shelf_done(g1, 'far');
    raise exception 'ticked an old guide';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  raise notice 'week-over-week changes and Done ticks OK';

  -- A newer guide replaces one still waiting; a rejected guide leaves staff on the accepted one.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  g3 := public.admin_shelf_make(v_store);
  g4 := public.admin_shelf_make(v_store);
  if (select status from public.shelf_guides where id = g3) <> 'replaced'
     or (select status from public.ai_recommendations where id = (select recommendation_id from public.shelf_guides where id = g3)) <> 'rejected' then
    raise exception 'waiting guide not replaced';
  end if;
  v_list := public.admin_shelf_decide(g4, 'reject', 'Not this week');
  if v_list <> 'rejected' or (select status from public.ai_recommendations where id = (select recommendation_id from public.shelf_guides where id = g4)) <> 'rejected' then
    raise exception 'reject wrong';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if public.staff_shelf_lists(v_store)->'guide'->>'id' <> g2::text then raise exception 'reject changed what staff see'; end if;

  -- The weekly job (no person): every other dark store gets a guide waiting for an admin, once.
  perform set_config('request.jwt.claim.sub', '', true);
  v_n := public.run_shelf_guide_weekly();
  if v_n < 1 or (select count(*) from public.shelf_guides where store_id = v_store) <> 4
     or not exists (select 1 from public.shelf_guides g join public.ai_recommendations a on a.id = g.recommendation_id
                     where g.store_id = v_far_store and g.made_by is null and a.requested_by is null and a.status = 'pending' and g.status = 'pending') then
    raise exception 'weekly job wrong (%)', v_n;
  end if;
  if public.run_shelf_guide_weekly() <> 0 then raise exception 'the weekly job made a second guide'; end if;
  if exists (select 1 from public.shelf_guides where status in ('accepted', 'edited') and decided_by is null) then raise exception 'something accepted without a person'; end if;

  if pg_temp.sg_state() <> v_before then raise exception 'the shelf guide changed stock, orders, prices or people'; end if;
  raise notice 'replacing, rejecting, the weekly job and nothing else changed OK';
end $$;

-- 3. A new store starts from the Hyderabad stores' average
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  c_dal uuid := (select id from public.categories where slug = 'atta-rice-dal-dal');
  h1 uuid; h2 uuid; v_new uuid; v_far uuid;
  pX uuid; pY uuid; pZ uuid;
  i integer;
  r record;
  g uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.stores (name, code, address, lat, lng, kind) values ('Shelf Hyd 1', 'SHH1', 'Madhapur, Hyderabad', 17.44, 78.39, 'dark_store') returning id into h1;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Shelf Hyd 2', 'SHH2', 'Kondapur, HYDERABAD', 17.46, 78.36, 'dark_store') returning id into h2;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Shelf New', 'SHN1', 'Gachibowli, Hyderabad', 17.44, 78.35, 'dark_store') returning id into v_new;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Shelf Far Away', 'SHF1', 'Anna Nagar, Chennai', 13.08, 80.21, 'dark_store') returning id into v_far;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Hyd Favourite', 'sg-hyd-favourite', '1 kg', 6000, 5000) returning id into pX;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Hyd Sometimes', 'sg-hyd-sometimes', '1 kg', 6000, 5000) returning id into pY;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (c_dal, 'SG Only New', 'sg-only-new', '1 kg', 6000, 5000) returning id into pZ;
  delete from public.inventory where store_id in (h1, h2, v_new, v_far);
  insert into public.inventory (store_id, product_id, quantity, listed)
  select s, p, 20, true from unnest(array[h1, h2, v_new, v_far]) s, unnest(array[pX, pY, pZ]) p;

  -- Both Hyderabad stores sell X often and Y now and then; the Chennai store sells only Y (it has
  -- enough orders but is not in Hyderabad). The new store has 2 orders, both of Z.
  for i in 1 .. 12 loop
    perform pg_temp.sg_order(h1, v_user, i, array[pX]);
    perform pg_temp.sg_order(h2, v_user, i, array[pX] || case when i <= 3 then array[pY] else '{}'::uuid[] end);
    perform pg_temp.sg_order(v_far, v_user, i, array[pY]);
  end loop;
  for i in 1 .. 3 loop perform pg_temp.sg_order(h1, v_user, i + 0.5, array[pY]); end loop;
  for i in 1 .. 2 loop perform pg_temp.sg_order(v_new, v_user, i, array[pZ]); end loop;

  select * into r from public.shelf_guide_basis(v_new, now());
  if r.basis <> 'average' or r.orders <> 2 or not (h1 = any(r.average_from) and h2 = any(r.average_from)) or v_far = any(r.average_from) then
    raise exception 'new store basis wrong: %', to_jsonb(r);
  end if;
  select * into r from public.shelf_guide_core(v_new) c where c.item_key = pX;
  -- 24 picks over 2 stores and 4 weeks: 12 per store, 3 a week.
  if r.list <> 'easy' or r.reasons->>'basis' <> 'average' or (r.reasons->>'picks')::numeric <> 12 or (r.reasons->>'per_week')::numeric <> 3 then
    raise exception 'average not used for X: % %', r.list, r.reasons;
  end if;
  if (select c.list from public.shelf_guide_core(v_new) c where c.item_key = pZ) <> 'far' then raise exception 'the new store''s own few orders should not count'; end if;
  -- A Hyderabad store with enough orders uses its own picks.
  if (public.shelf_guide_basis(h1, now())).basis <> 'own' then raise exception 'an established store should use its own picks'; end if;
  -- A place with no store that has enough orders: the new store's own picks.
  perform public.admin_shelf_settings_update('{"average_place": "Vizag"}');
  if (public.shelf_guide_basis(v_new, now())).basis <> 'own' or (select c.list from public.shelf_guide_core(v_new) c where c.item_key = pZ) <> 'easy' then
    raise exception 'no average to start from: own picks expected';
  end if;
  perform public.admin_shelf_settings_update('{"average_place": "Hyderabad"}');
  g := public.admin_shelf_make(v_new);
  if (select basis from public.shelf_guides where id = g) <> 'average' or (select cardinality(average_from) from public.shelf_guides where id = g) <> 2
     or (public.admin_shelf_guide(v_new)->'guide'->'average_from'->0->>'code') <> 'SHH1' then
    raise exception 'stored guide does not say it started from the average';
  end if;
  begin
    perform public.admin_shelf_make((select id from public.stores where kind = 'godown' order by code limit 1));
    raise exception 'made a guide for a godown';
  exception when others then
    if sqlerrm <> 'NOT_A_DARK_STORE' then raise; end if;
  end;
  raise notice 'Hyderabad average for a new store OK';
end $$;

-- 4. Grants: nothing without a login; the method and the job for no app role; the AI role nothing
do $$
declare
  v_fn text;
  v_role text;
begin
  foreach v_fn in array array['public.shelf_guide_core(uuid, timestamptz)', 'public.shelf_guide_make(uuid, timestamptz)', 'public.shelf_guide_basis(uuid, timestamptz)',
                              'public.run_shelf_guide_weekly()', 'public.schedule_shelf_guide_job()', 'public.shelf_guide_json(uuid)'] loop
    foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
      if has_function_privilege(v_role, v_fn, 'execute') then raise exception '% must not run %', v_role, v_fn; end if;
    end loop;
  end loop;
  foreach v_fn in array array['public.admin_shelf_guide(uuid, uuid)', 'public.admin_shelf_make(uuid)', 'public.admin_shelf_set_list(uuid, uuid, text)',
                              'public.admin_shelf_decide(uuid, text, text)', 'public.admin_shelf_set_cold(uuid, text)', 'public.admin_shelf_settings_update(jsonb)',
                              'public.staff_shelf_lists(uuid)', 'public.staff_shelf_done(uuid, text, uuid, boolean)'] loop
    if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('ai_service', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'grants wrong for %', v_fn;
    end if;
  end loop;
  raise notice 'grants OK';
end $$;

rollback;
