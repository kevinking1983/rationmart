-- Runs after smoke.sql. A first monthly list in one minute (0149, build "firstlist"). Rolled back.
--   A. The per-person table's starting values (the board's 14 items for 4 people, the rice or wheat split, the egg
--      and non-veg lines) and the amount per answer.
--   B. A small store of our own: the list per answer (people, rice / wheat / both, veg / egg / non-veg), the
--      budget optional, the words about the food only, older apps (no answers) as before.
--   C. Saving keeps the answers; the budget may be empty; nonsense refused; nothing without a login.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid;
  v_cat uuid;
  v_rice uuid;
  v_atta10 uuid;
  v_atta5 uuid;
  v_dal uuid;
  v_eggs uuid;
  v_masala uuid;
  v_chicken uuid;
  v jsonb;
  st public.ration_staples;
  k text;
begin
  if v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- A. The starting values ------------------------------------------------------------------------
  select * into st from public.ration_staples where label = 'Rice' and grain = 'rice';
  if not found or (core.staple_per_person(st, 'rice'), core.staple_per_person(st, 'wheat'), core.staple_per_person(st, 'both'), core.staple_per_person(st, null))
                  is distinct from (5000::numeric, 2500::numeric, 2500::numeric, 5000::numeric) then
    raise exception 'A: rice amounts wrong: %', to_jsonb(st);
  end if;
  select * into st from public.ration_staples where label = 'Atta' and grain = 'wheat';
  -- Wheat mostly: atta 20 kg for 4 (2 x 10 kg) and rice 10 kg; rice mostly: atta 5 kg; both: 10 kg each.
  if not found or (core.staple_per_person(st, 'wheat') * 4, core.staple_per_person(st, 'rice') * 4, core.staple_per_person(st, 'both') * 4, core.staple_per_person(st, null))
                  is distinct from (20000::numeric, 5000::numeric, 10000::numeric, 3000::numeric) then
    raise exception 'A: atta amounts wrong: %', to_jsonb(st);
  end if;
  if (select per_person_month * 4 from public.ration_staples where label = 'Eggs' and food = 'egg' and base = 'pc') <> 30 then
    raise exception 'A: Egg does not add 30 eggs for 4';
  end if;
  if not exists (select 1 from public.ration_staples where label = 'Meat masala' and food = 'non_veg' and active) then
    raise exception 'A: no meat masala line for non-veg';
  end if;
  if exists (select 1 from public.ration_staples where food <> 'all' and label not in ('Eggs', 'Meat masala')) then
    raise exception 'A: only eggs and meat masala depend on the food at home (no meat in a monthly list)';
  end if;
  -- 14 lines for every home, then ghee last (a Rs 4,500 budget leaves it out on the board).
  if (select count(*) from public.ration_staples where active and food = 'all') <> 15
     or (select label from public.ration_staples where active order by priority desc limit 1) <> 'Ghee' then
    raise exception 'A: starting lines wrong: %', (select jsonb_agg(label order by priority) from public.ration_staples where active);
  end if;
  if not core.staple_for_food('egg', 'non_veg') or core.staple_for_food('egg', 'veg') or core.staple_for_food('egg', null)
     or core.staple_for_food('non_veg', 'egg') or not core.staple_for_food('non_veg', 'non_veg') or not core.staple_for_food('all', null) then
    raise exception 'A: food lines wrong';
  end if;

  -- B. Our own store and lines -------------------------------------------------------------------
  update public.ration_staples set active = false;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('First list', 'FLST1', 'A', -33.9, 18.4, 3000) returning id into v_store;
  foreach k in array array['fl-rice', 'fl-atta', 'fl-dal', 'fl-eggs', 'fl-masala', 'fl-meat'] loop
    insert into public.categories (name, slug) values (k, k);
  end loop;
  insert into public.ration_staples (label, category_slug, name_like, per_person_month, base, priority, grain, grain_mostly, grain_half, grain_other, food) values
    ('Rice', 'fl-rice', null, 5000, 'g', 10, 'rice', 5000, 2500, 2500, 'all'),
    ('Atta', 'fl-atta', null, 3000, 'g', 20, 'wheat', 5000, 2500, 1250, 'all'),
    ('Dal', 'fl-dal', 'toor', 750, 'g', 30, null, null, null, null, 'all'),
    ('Eggs', 'fl-eggs', null, 7.5, 'pc', 77, null, null, null, null, 'egg'),
    ('Meat masala', 'fl-masala', 'chicken masala', 25, 'g', 78, null, null, null, null, 'non_veg');
  -- Products: [slug, category, name, unit, price].
  for k in select x from unnest(array[
      'fl-rice|FL Sona Masoori Rice|10 kg|50000', 'fl-atta|FL Atta Big|10 kg|45000', 'fl-atta|FL Atta Small|5 kg|26000',
      'fl-dal|FL Toor Dal|1 kg|15000', 'fl-dal|FL Moong Dal|1 kg|9000', 'fl-eggs|FL Eggs|30 pcs|20000',
      'fl-masala|FL Chicken Masala|100 g|6000', 'fl-meat|FL Chicken Curry Cut|1 kg|25000']) x loop
    select id into v_cat from public.categories where slug = split_part(k, '|', 1);
    insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
    values (v_cat, split_part(k, '|', 2), lower(replace(split_part(k, '|', 2), ' ', '-')), split_part(k, '|', 3),
            split_part(k, '|', 4)::bigint, split_part(k, '|', 4)::bigint, array['https://img.test/' || md5(k) || '.jpg']);
    insert into public.inventory (store_id, product_id, quantity, listed)
    values (v_store, (select id from public.products where slug = lower(replace(split_part(k, '|', 2), ' ', '-'))), 500, true);
  end loop;
  v_rice := (select id from public.products where slug = 'fl-sona-masoori-rice');
  v_atta10 := (select id from public.products where slug = 'fl-atta-big');
  v_atta5 := (select id from public.products where slug = 'fl-atta-small');
  v_dal := (select id from public.products where slug = 'fl-toor-dal');
  v_eggs := (select id from public.products where slug = 'fl-eggs');
  v_masala := (select id from public.products where slug = 'fl-chicken-masala');
  v_chicken := (select id from public.products where slug = 'fl-chicken-curry-cut');

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  create temp table fl_qty (answer text, product uuid, qty integer) on commit drop;

  -- 4 people, each answer, no budget.
  for k in select unnest(array['rice|veg', 'wheat|veg', 'both|veg', 'rice|egg', 'rice|non_veg']) loop
    v := public.ration_plan_suggest(v_store, null, 4, split_part(k, '|', 1), split_part(k, '|', 2));
    if jsonb_array_length(v->'left_out') <> 0 or v->'budget' <> 'null'::jsonb then raise exception 'B: % left something out: %', k, v; end if;
    insert into fl_qty select k, (x->>'product_id')::uuid, (x->>'quantity')::int from jsonb_array_elements(v->'items') x;
    if exists (select 1 from jsonb_array_elements(v->'items') x where x->>'reason' !~ '^[A-Za-z ]+ for 4 people$') then
      raise exception 'B: reasons must be about the food only ("Rice for 4 people"): %', v;
    end if;
    if (v->>'total')::bigint <> (select sum((x->>'price')::bigint * (x->>'quantity')::int) from jsonb_array_elements(v->'items') x) then
      raise exception 'B: total wrong: %', v;
    end if;
  end loop;
  -- Rice mostly: rice 20 kg (2 x 10 kg), atta 5 kg (the 10 kg pack is the better value), toor dal 3 kg.
  if (select jsonb_object_agg(product, qty) from fl_qty where answer = 'rice|veg')
     <> jsonb_build_object(v_rice, 2, v_atta10, 1, v_dal, 3) then
    raise exception 'B: rice mostly wrong: %', (select jsonb_object_agg(product, qty) from fl_qty where answer = 'rice|veg');
  end if;
  -- Wheat mostly: atta 2 x 10 kg and rice 10 kg.
  if (select jsonb_object_agg(product, qty) from fl_qty where answer = 'wheat|veg')
     <> jsonb_build_object(v_rice, 1, v_atta10, 2, v_dal, 3) then
    raise exception 'B: wheat mostly wrong';
  end if;
  -- Both: atta 10 kg and rice 10 kg.
  if (select jsonb_object_agg(product, qty) from fl_qty where answer = 'both|veg')
     <> jsonb_build_object(v_rice, 1, v_atta10, 1, v_dal, 3) then
    raise exception 'B: half and half wrong';
  end if;
  -- Egg adds 30 eggs; non-veg adds eggs and meat masala, never meat.
  if (select jsonb_object_agg(product, qty) from fl_qty where answer = 'rice|egg')
     <> jsonb_build_object(v_rice, 2, v_atta10, 1, v_dal, 3, v_eggs, 1) then
    raise exception 'B: egg wrong';
  end if;
  if (select jsonb_object_agg(product, qty) from fl_qty where answer = 'rice|non_veg')
     <> jsonb_build_object(v_rice, 2, v_atta10, 1, v_dal, 3, v_eggs, 1, v_masala, 1) then
    raise exception 'B: non-veg wrong';
  end if;
  if exists (select 1 from fl_qty where product in (v_chicken, v_atta5)) then raise exception 'B: meat or a second atta in a list'; end if;

  -- People: 1 (rice 5 kg -> one 10 kg pack), 6+ asks the number up to 20 (100 kg of rice -> 10 packs); 25 is held to 20.
  v := public.ration_plan_suggest(v_store, null, 1, 'rice', 'veg');
  if (select (x->>'quantity')::int from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = v_rice) <> 1
     or not exists (select 1 from jsonb_array_elements(v->'items') x where x->>'reason' = 'Rice for 1 person') then
    raise exception 'B: one person wrong: %', v;
  end if;
  v := public.ration_plan_suggest(v_store, null, 20, 'rice', 'veg');
  if (select (x->>'quantity')::int from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = v_rice) <> 10 then raise exception 'B: 20 people wrong: %', v; end if;
  v := public.ration_plan_suggest(v_store, null, 25, 'rice', 'veg');
  if (select (x->>'quantity')::int from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = v_rice) <> 10 then raise exception 'B: more than 20 not held'; end if;

  -- A budget: the list stays within it, in the table's order; what does not fit is named.
  v := public.ration_plan_suggest(v_store, 120000, 4, 'rice', 'non_veg');
  if (v->>'total')::bigint > 120000 or (v->>'budget')::bigint <> 120000
     or not exists (select 1 from jsonb_array_elements(v->'left_out') x where x->>'why' = 'Over the budget') then
    raise exception 'B: budget not kept: %', v;
  end if;

  -- An older app (no answers, a budget as before): the usual amounts, no eggs or masala.
  v := public.ration_plan_suggest(v_store, 500000, 4);
  if (select jsonb_object_agg(x->>'product_id', (x->>'quantity')::int) from jsonb_array_elements(v->'items') x)
     <> jsonb_build_object(v_rice, 2, v_atta10, 2, v_dal, 3) then
    raise exception 'B: older app wrong: %', v;
  end if;
  -- Unknown answers count as no answer.
  v := public.ration_plan_suggest(v_store, null, 4, 'millet', 'vegan');
  if jsonb_array_length(v->'items') <> 3 then raise exception 'B: unknown answers not ignored: %', v; end if;

  -- C. Saving --------------------------------------------------------------------------------------
  perform public.ration_plan_save('two_day', null, 4, jsonb_build_array(jsonb_build_object('product_id', v_rice, 'quantity', 2)), 'wheat', 'egg');
  if (select (monthly_budget, people, grain, food) from public.ration_plans where user_id = v_user and section = 'two_day')
     is distinct from (null::bigint, 4, 'wheat'::text, 'egg'::text) then
    raise exception 'C: answers not saved';
  end if;
  -- An older app saves as before; its answers are then unknown.
  perform public.ration_plan_save('two_day', 450000, 3, '[]');
  if (select (monthly_budget, grain) from public.ration_plans where user_id = v_user and section = 'two_day') is distinct from (450000::bigint, null::text) then
    raise exception 'C: older save wrong';
  end if;
  foreach k in array array['0|rice|veg', '-5|rice|veg', '|beans|veg', '|rice|fish'] loop
    begin
      perform public.ration_plan_save('two_day', nullif(split_part(k, '|', 1), '')::bigint, 4, '[]', split_part(k, '|', 2), split_part(k, '|', 3));
      raise exception 'expected BAD_REQUEST for %', k;
    exception when others then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;

  -- Nothing without a login.
  if has_function_privilege('anon', 'public.ration_plan_suggest(uuid, bigint, integer, text, text)', 'execute')
     or has_function_privilege('anon', 'public.ration_plan_save(text, bigint, integer, jsonb, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.ration_plan_suggest(uuid, bigint, integer, text, text)', 'execute') then
    raise exception 'C: grants wrong';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.ration_plan_suggest(v_store, null, 4, 'rice', 'veg');
    raise exception 'expected UNAUTHENTICATED';
  exception when others then
    if sqlerrm <> 'UNAUTHENTICATED' then raise; end if;
  end;
  raise notice 'firstlist: ok';
end;
$$;
rollback;
